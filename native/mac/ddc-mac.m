// ddc-mac.m - Universal macOS (Apple Silicon & Intel) DDC/CI helper CLI
// Commands:
//   ddc-mac list
//   ddc-mac get <index> <vcpHex>
//   ddc-mac set <index> <vcpHex> <valueHex> [retries] [delayMs]

#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <IOKit/IOKitLib.h>
#import <IOKit/i2c/IOI2CInterface.h>
#import <IOKit/graphics/IOGraphicsLib.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <dlfcn.h>
#include <math.h>

#if defined(__arm64__) || defined(__aarch64__)
typedef CFTypeRef IOAVServiceRef;
extern IOAVServiceRef IOAVServiceCreateWithService(CFAllocatorRef allocator, io_service_t service);
extern IOReturn IOAVServiceReadI2C(IOAVServiceRef service, uint32_t chipAddress, uint32_t offset, void *outputBuffer, uint32_t outputBufferSize);
extern IOReturn IOAVServiceWriteI2C(IOAVServiceRef service, uint32_t chipAddress, uint32_t offset, void *inputBuffer, uint32_t inputBufferSize);
#endif

static uint32_t parseHexOrDec(const char *raw) {
    if (!raw) return 0;
    if (strncmp(raw, "0x", 2) == 0 || strncmp(raw, "0X", 2) == 0) {
        return (uint32_t)strtoul(raw + 2, NULL, 16);
    }
    return (uint32_t)strtoul(raw, NULL, 0);
}

typedef int (*DisplayServicesGetBrightnessFn)(uint32_t display, float *brightness);
typedef int (*DisplayServicesSetBrightnessFn)(uint32_t display, float brightness);

static void *displayServicesSymbol(const char *name) {
    static void *framework = NULL;
    static BOOL attempted = NO;
    if (!attempted) {
        attempted = YES;
        framework = dlopen(
            "/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices",
            RTLD_LAZY
        );
    }
    return framework ? dlsym(framework, name) : NULL;
}

static int handleBuiltinBrightnessList(void) {
    DisplayServicesGetBrightnessFn getBrightness =
        (DisplayServicesGetBrightnessFn)displayServicesSymbol("DisplayServicesGetBrightness");
    if (!getBrightness) {
        printf("[]\n");
        return 0;
    }

    CGDirectDisplayID displays[16];
    uint32_t count = 0;
    if (CGGetOnlineDisplayList(16, displays, &count) != kCGErrorSuccess) {
        printf("[]\n");
        return 0;
    }

    NSMutableArray<NSString *> *results = [NSMutableArray array];
    for (uint32_t i = 0; i < count; i++) {
        if (!CGDisplayIsBuiltin(displays[i])) continue;
        float value = 0;
        if (getBrightness(displays[i], &value) != 0) continue;
        int percent = (int)lroundf(fminf(1.0f, fmaxf(0.0f, value)) * 100.0f);
        [results addObject:[NSString stringWithFormat:
            @"{\"id\":\"mac-panel:%u\",\"name\":\"Built-in Display\",\"current\":%d,\"max\":100}",
            displays[i], percent]];
    }
    printf("[%s]\n", [[results componentsJoinedByString:@","] UTF8String]);
    return 0;
}

static int handleBuiltinBrightnessSet(const char *rawDisplayId, const char *rawPercent) {
    const char *prefix = "mac-panel:";
    if (strncmp(rawDisplayId, prefix, strlen(prefix)) != 0) {
        printf("{\"ok\":false,\"error\":\"Invalid display identifier\"}\n");
        return 1;
    }
    char *end = NULL;
    uint32_t display = (uint32_t)strtoul(rawDisplayId + strlen(prefix), &end, 10);
    int percent = atoi(rawPercent);
    if (!end || *end != '\0' || percent < 0 || percent > 100 || !CGDisplayIsBuiltin(display)) {
        printf("{\"ok\":false,\"error\":\"Invalid built-in display or brightness value\"}\n");
        return 1;
    }

    DisplayServicesSetBrightnessFn setBrightness =
        (DisplayServicesSetBrightnessFn)displayServicesSymbol("DisplayServicesSetBrightness");
    if (!setBrightness) {
        printf("{\"ok\":false,\"error\":\"Built-in display brightness API is unavailable\"}\n");
        return 1;
    }
    if (setBrightness(display, (float)percent / 100.0f) == 0) {
        printf("{\"ok\":true,\"name\":\"Built-in Display\"}\n");
        return 0;
    }
    printf("{\"ok\":false,\"error\":\"macOS rejected the built-in display brightness change\"}\n");
    return 1;
}

static NSString *jsonEscape(NSString *str) {
    if (!str) return @"";
    NSMutableString *out = [NSMutableString stringWithCapacity:str.length];
    for (NSUInteger i = 0; i < str.length; i++) {
        unichar c = [str characterAtIndex:i];
        switch (c) {
            case '\\': [out appendString:@"\\\\"]; break;
            case '"': [out appendString:@"\\\""]; break;
            case '\n': [out appendString:@"\\n"]; break;
            case '\r': [out appendString:@"\\r"]; break;
            case '\t': [out appendString:@"\\t"]; break;
            default:
                if (c < 32) {
                    [out appendFormat:@"\\u%04x", c];
                } else {
                    [out appendFormat:@"%C", c];
                }
                break;
        }
    }
    return out;
}

typedef struct {
    int index;
    CGDirectDisplayID displayId;
    BOOL isPrimary;
#if defined(__arm64__) || defined(__aarch64__)
    IOAVServiceRef avService;
#endif
    io_service_t framebufferService;
    char name[256];
    char idStr[128];
} MacMonitor;

#if defined(__arm64__) || defined(__aarch64__)
static NSArray<NSValue *> *discoverArm64Services(void) {
    NSMutableArray<NSValue *> *services = [NSMutableArray array];
    CFMutableDictionaryRef matching = IOServiceMatching("DCPAVServiceProxy");
    if (!matching) return services;

    io_iterator_t iter = IO_OBJECT_NULL;
    if (IOServiceGetMatchingServices(kIOMainPortDefault, matching, &iter) != KERN_SUCCESS) {
        return services;
    }

    io_service_t svc;
    while ((svc = IOIteratorNext(iter)) != IO_OBJECT_NULL) {
        CFTypeRef location = IORegistryEntryCreateCFProperty(svc, CFSTR("Location"), kCFAllocatorDefault, 0);
        BOOL isExternal = YES;
        if (location && CFGetTypeID(location) == CFStringGetTypeID()) {
            if (CFStringCompare((CFStringRef)location, CFSTR("Embedded"), 0) == kCFCompareEqualTo) {
                isExternal = NO;
            }
        }
        if (location) CFRelease(location);

        if (isExternal) {
            IOAVServiceRef av = IOAVServiceCreateWithService(kCFAllocatorDefault, svc);
            if (av) {
                [services addObject:[NSValue valueWithPointer:av]];
            }
        }
        IOObjectRelease(svc);
    }
    IOObjectRelease(iter);
    return services;
}

static BOOL arm64DdcWrite(IOAVServiceRef av, uint8_t vcp, uint16_t value) {
    uint8_t packet[6];
    packet[0] = 0x51;
    packet[1] = 0x84;
    packet[2] = 0x03;
    packet[3] = vcp;
    packet[4] = (uint8_t)((value >> 8) & 0xFF);
    packet[5] = (uint8_t)(value & 0xFF);

    uint8_t checksum = 0x6E ^ 0x51;
    for (int i = 1; i < 6; i++) checksum ^= packet[i];

    uint8_t payload[7];
    memcpy(payload, packet, 6);
    payload[6] = checksum;

    // IOAVServiceWriteI2C expects data starting after offset 0x51 when chipAddress=0x37, offset=0x51
    IOReturn kr = IOAVServiceWriteI2C(av, 0x37, 0x51, payload + 1, 6);
    return kr == kIOReturnSuccess;
}

static BOOL arm64DdcGet(IOAVServiceRef av, uint8_t vcp, uint32_t *currentOut, uint32_t *maxOut) {
    uint8_t cmd[4];
    cmd[0] = 0x82;
    cmd[1] = 0x01;
    cmd[2] = vcp;
    cmd[3] = 0x6E ^ 0x51 ^ cmd[0] ^ cmd[1] ^ cmd[2];

    if (IOAVServiceWriteI2C(av, 0x37, 0x51, cmd, sizeof(cmd)) != kIOReturnSuccess) {
        return NO;
    }
    usleep(45000);

    uint8_t reply[12] = {0};
    if (IOAVServiceReadI2C(av, 0x37, 0x51, reply, sizeof(reply)) != kIOReturnSuccess) {
        return NO;
    }

    if (reply[2] != 0x02 || reply[4] != vcp) {
        return NO;
    }
    uint32_t maxVal = ((uint32_t)reply[6] << 8) | reply[7];
    uint32_t curVal = ((uint32_t)reply[8] << 8) | reply[9];
    if (currentOut) *currentOut = curVal;
    if (maxOut) *maxOut = maxVal;
    return YES;
}
#endif

#if defined(__x86_64__)
static BOOL intelDdcWrite(io_service_t fb, uint8_t vcp, uint16_t value) {
    IOItemCount busCount = 0;
    if (IOFBGetI2CInterfaceCount(fb, &busCount) != kIOReturnSuccess || busCount == 0) {
        return NO;
    }
    for (IOOptionBits bus = 0; bus < busCount; bus++) {
        io_service_t iface = IO_OBJECT_NULL;
        if (IOFBCopyI2CInterfaceForBus(fb, bus, &iface) != kIOReturnSuccess || iface == IO_OBJECT_NULL) {
            continue;
        }
        IOI2CConnectRef connect = NULL;
        if (IOI2CInterfaceOpen(iface, kNilOptions, &connect) == kIOReturnSuccess && connect) {
            uint8_t data[7];
            data[0] = 0x51;
            data[1] = 0x84;
            data[2] = 0x03;
            data[3] = vcp;
            data[4] = (uint8_t)((value >> 8) & 0xFF);
            data[5] = (uint8_t)(value & 0xFF);
            uint8_t chk = 0x6E;
            for (int i = 0; i < 6; i++) chk ^= data[i];
            data[6] = chk;

            IOI2CRequest req;
            bzero(&req, sizeof(req));
            req.commFlags = 0;
            req.sendAddress = 0x6E;
            req.sendTransactionType = kIOI2CSimpleTransactionType;
            req.sendBuffer = (vm_address_t)data;
            req.sendBytes = sizeof(data);
            req.replyTransactionType = kIOI2CNoTransactionType;

            IOReturn kr = IOI2CSendRequest(connect, kNilOptions, &req);
            IOI2CInterfaceClose(connect, kNilOptions);
            IOObjectRelease(iface);
            if (kr == kIOReturnSuccess && req.result == kIOReturnSuccess) {
                return YES;
            }
        } else {
            IOObjectRelease(iface);
        }
    }
    return NO;
}

static BOOL intelDdcGet(io_service_t fb, uint8_t vcp, uint32_t *currentOut, uint32_t *maxOut) {
    IOItemCount busCount = 0;
    if (IOFBGetI2CInterfaceCount(fb, &busCount) != kIOReturnSuccess || busCount == 0) {
        return NO;
    }
    for (IOOptionBits bus = 0; bus < busCount; bus++) {
        io_service_t iface = IO_OBJECT_NULL;
        if (IOFBCopyI2CInterfaceForBus(fb, bus, &iface) != kIOReturnSuccess || iface == IO_OBJECT_NULL) {
            continue;
        }
        IOI2CConnectRef connect = NULL;
        if (IOI2CInterfaceOpen(iface, kNilOptions, &connect) == kIOReturnSuccess && connect) {
            uint8_t sendBuf[5];
            sendBuf[0] = 0x51;
            sendBuf[1] = 0x82;
            sendBuf[2] = 0x01;
            sendBuf[3] = vcp;
            sendBuf[4] = 0x6E ^ sendBuf[0] ^ sendBuf[1] ^ sendBuf[2] ^ sendBuf[3];

            uint8_t replyBuf[12] = {0};
            IOI2CRequest req;
            bzero(&req, sizeof(req));
            req.commFlags = 0;
            req.sendAddress = 0x6E;
            req.sendTransactionType = kIOI2CSimpleTransactionType;
            req.sendBuffer = (vm_address_t)sendBuf;
            req.sendBytes = sizeof(sendBuf);
            req.replyAddress = 0x6F;
            req.replyTransactionType = kIOI2CDDCciReplyTransactionType;
            req.replyBuffer = (vm_address_t)replyBuf;
            req.replyBytes = sizeof(replyBuf);
            req.minReplyDelay = 45000000;

            IOReturn kr = IOI2CSendRequest(connect, kNilOptions, &req);
            IOI2CInterfaceClose(connect, kNilOptions);
            IOObjectRelease(iface);
            if (kr == kIOReturnSuccess && req.result == kIOReturnSuccess && replyBuf[2] == 0x02 && replyBuf[4] == vcp) {
                if (maxOut) *maxOut = ((uint32_t)replyBuf[6] << 8) | replyBuf[7];
                if (currentOut) *currentOut = ((uint32_t)replyBuf[8] << 8) | replyBuf[9];
                return YES;
            }
        } else {
            IOObjectRelease(iface);
        }
    }
    return NO;
}
#endif

static NSString *nonEmptyTrimmed(NSString *str) {
    NSString *trimmed = [str stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    return trimmed.length > 0 ? trimmed : nil;
}

static NSString *resolveDisplayName(CGDirectDisplayID displayId) {
    if (@available(macOS 10.15, *)) {
        for (NSScreen *screen in [NSScreen screens]) {
            NSNumber *screenNumber = screen.deviceDescription[@"NSScreenNumber"];
            if (screenNumber && [screenNumber unsignedIntValue] == displayId) {
                NSString *localized = nonEmptyTrimmed(screen.localizedName);
                if (localized) {
                    return localized;
                }
            }
        }
    }
#if defined(__x86_64__)
    io_service_t fb = CGDisplayIOServicePort(displayId);
    if (fb != IO_OBJECT_NULL) {
        NSDictionary *info = (__bridge_transfer NSDictionary *)IODisplayCreateInfoDictionary(fb, kIODisplayOnlyPreferredName);
        NSDictionary *names = info[@kDisplayProductName];
        if ([names isKindOfClass:[NSDictionary class]] && names.count > 0) {
            return nonEmptyTrimmed([names.allValues.firstObject description]);
        }
    }
#endif
    return nil;
}

// Copies str into buf without splitting a multi-byte UTF-8 sequence.
static void copyUtf8Truncated(char *buf, size_t bufSize, NSString *str) {
    NSUInteger end = str.length;
    while (end > 0 && [[str substringToIndex:end] lengthOfBytesUsingEncoding:NSUTF8StringEncoding] >= bufSize) {
        end = [str rangeOfComposedCharacterSequenceAtIndex:end - 1].location;
    }
    snprintf(buf, bufSize, "%s", [[str substringToIndex:end] UTF8String]);
}

static int enumerateMonitors(MacMonitor *outMonitors, int maxCount, BOOL resolveNames) {
    CGDirectDisplayID displays[16];
    uint32_t displayCount = 0;
    if (CGGetOnlineDisplayList(16, displays, &displayCount) != kCGErrorSuccess) {
        return 0;
    }

#if defined(__arm64__) || defined(__aarch64__)
    NSArray<NSValue *> *armServices = discoverArm64Services();
    NSUInteger armCursor = 0;
#endif

    CGDirectDisplayID mainId = CGMainDisplayID();
    int count = 0;

    for (uint32_t i = 0; i < displayCount && count < maxCount; i++) {
        CGDirectDisplayID did = displays[i];
        if (CGDisplayIsBuiltin(did)) {
            continue;
        }
        MacMonitor m;
        memset(&m, 0, sizeof(m));
        m.index = count;
        m.displayId = did;
        m.isPrimary = (did == mainId);
        snprintf(m.idStr, sizeof(m.idStr), "mac-%u", (unsigned int)did);
        NSString *resolvedName = resolveNames ? resolveDisplayName(did) : nil;
        if (resolvedName) {
            copyUtf8Truncated(m.name, sizeof(m.name), resolvedName);
        } else {
            snprintf(m.name, sizeof(m.name), "External Display %d", count + 1);
        }

#if defined(__arm64__) || defined(__aarch64__)
        if (armCursor < armServices.count) {
            m.avService = (IOAVServiceRef)[armServices[armCursor++] pointerValue];
        }
#endif
        outMonitors[count++] = m;
    }
    return count;
}

static BOOL getVcpValue(MacMonitor *m, uint8_t vcp, uint32_t *cur, uint32_t *maxVal) {
#if defined(__arm64__) || defined(__aarch64__)
    if (m->avService) {
        return arm64DdcGet(m->avService, vcp, cur, maxVal);
    }
#endif
#if defined(__x86_64__)
    io_service_t fb = CGDisplayIOServicePort(m->displayId);
    if (fb != IO_OBJECT_NULL) {
        return intelDdcGet(fb, vcp, cur, maxVal);
    }
#endif
    (void)m;
    (void)vcp;
    (void)cur;
    (void)maxVal;
    return NO;
}

static BOOL setVcpValue(MacMonitor *m, uint8_t vcp, uint16_t val) {
#if defined(__arm64__) || defined(__aarch64__)
    if (m->avService) {
        return arm64DdcWrite(m->avService, vcp, val);
    }
#endif
#if defined(__x86_64__)
    io_service_t fb = CGDisplayIOServicePort(m->displayId);
    if (fb != IO_OBJECT_NULL) {
        return intelDdcWrite(fb, vcp, val);
    }
#endif
    (void)m;
    (void)vcp;
    (void)val;
    return NO;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc < 2) {
            fprintf(stderr, "Usage: ddc-mac <list|get|set>\n");
            return 1;
        }

        if (strcmp(argv[1], "brightness-list") == 0) {
            return handleBuiltinBrightnessList();
        }
        if (strcmp(argv[1], "brightness-set") == 0) {
            if (argc < 4) {
                printf("{\"ok\":false,\"error\":\"Usage: brightness-set <displayId> <percent>\"}\n");
                return 1;
            }
            return handleBuiltinBrightnessSet(argv[2], argv[3]);
        }

        MacMonitor monitors[16];
        const char *cmd = argv[1];
        // Only `list` reports names; skip the NSScreen lookup on get/set hot paths.
        int count = enumerateMonitors(monitors, 16, strcmp(cmd, "list") == 0);

        if (strcmp(cmd, "list") == 0) {
            NSMutableString *json = [NSMutableString stringWithString:@"["];
            for (int i = 0; i < count; i++) {
                if (i > 0) [json appendString:@","];
                uint32_t cur = 0, maxVal = 0;
                BOOL gotCur = getVcpValue(&monitors[i], 0x60, &cur, &maxVal);
                NSString *name = [NSString stringWithUTF8String:monitors[i].name];
                NSString *idStr = [NSString stringWithUTF8String:monitors[i].idStr];
                [json appendFormat:
                    @"{\"index\":%d,\"id\":\"%@\",\"name\":\"%@\",\"deviceName\":\"CGDisplay-%u\",\"isPrimary\":%@,\"ddcSupported\":%@,\"currentInput\":%@,\"capabilities\":\"\",\"supportedInputs\":[]}",
                    monitors[i].index,
                    jsonEscape(idStr),
                    jsonEscape(name),
                    (unsigned int)monitors[i].displayId,
                    monitors[i].isPrimary ? @"true" : @"false",
                    gotCur ? @"true" : @"false",
                    gotCur ? [NSString stringWithFormat:@"%u", cur] : @"null"
                ];
            }
            [json appendString:@"]"];
            printf("%s\n", [json UTF8String]);
            return 0;
        }

        if (strcmp(cmd, "get") == 0) {
            if (argc < 4) {
                printf("{\"ok\":false,\"error\":\"Usage: get <index> <vcpHex>\"}\n");
                return 1;
            }
            int idx = atoi(argv[2]);
            uint8_t vcp = (uint8_t)parseHexOrDec(argv[3]);
            if (idx < 0 || idx >= count) {
                printf("{\"ok\":false,\"error\":\"Monitor index out of range\"}\n");
                return 1;
            }
            uint32_t cur = 0, maxVal = 0;
            if (!getVcpValue(&monitors[idx], vcp, &cur, &maxVal)) {
                printf("{\"ok\":false,\"error\":\"DDC/CI read failed\"}\n");
                return 1;
            }
            printf("{\"ok\":true,\"current\":%u,\"max\":%u}\n", cur, maxVal);
            return 0;
        }

        if (strcmp(cmd, "set") == 0) {
            if (argc < 5) {
                printf("{\"ok\":false,\"error\":\"Usage: set <index> <vcpHex> <valueHex>\"}\n");
                return 1;
            }
            int idx = atoi(argv[2]);
            uint8_t vcp = (uint8_t)parseHexOrDec(argv[3]);
            uint16_t val = (uint16_t)parseHexOrDec(argv[4]);
            int retries = argc >= 6 ? atoi(argv[5]) : 3;
            int delayMs = argc >= 7 ? atoi(argv[6]) : 120;
            if (retries < 1) retries = 1;
            if (delayMs < 20) delayMs = 20;

            if (idx < 0 || idx >= count) {
                printf("{\"ok\":false,\"error\":\"Monitor index out of range\"}\n");
                return 1;
            }

            for (int attempt = 0; attempt < retries; attempt++) {
                if (setVcpValue(&monitors[idx], vcp, val)) {
                    printf("{\"ok\":true}\n");
                    return 0;
                }
                if (attempt < retries - 1) {
                    usleep((useconds_t)delayMs * 1000);
                }
            }
            printf("{\"ok\":false,\"error\":\"DDC/CI write failed\"}\n");
            return 1;
        }

        printf("{\"ok\":false,\"error\":\"Unknown command\"}\n");
        return 1;
    }
}
