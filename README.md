# ScreenCHHIAT－Screen Cross-platform Hotkey Hub Input Action Toggle

Cross-platform **macOS, Windows, and Linux** tray application for per-display brightness, DDC/CI input switching, global hotkeys, cycles, and multi-monitor scenes.

- 🌐 **Product Site:** https://screenchhiat.github.io/
- 📦 **Releases:** https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases

---

## Features

- **Menu Bar / System Tray First:** Lives in the macOS Menu Bar or Windows/Linux System Tray, with direct input switching from the tray menu.
- **Display Brightness:** Adjust external monitors with DDC/CI VCP `0x10`, or built-in panels through available native OS controls. Saved levels are offered as explicit restore actions rather than reapplied automatically.
- **Launch at Startup:** Starts minimized at login on supported macOS and Windows installations. Linux desktop-session autostart is not currently configured by the app.
- **Per-Input Global Hotkeys:** Bind any global shortcut (e.g. `Ctrl+Alt+1` / `Cmd+Alt+1`) to jump straight to HDMI 1, DisplayPort 1, USB-C, etc.
- **Cycle / Toggle Hotkeys:** Press one shortcut to bounce between 2 or more chosen inputs on a monitor (e.g. MacBook USB-C ↔ Gaming PC DisplayPort).
- **Multi-Monitor Scenes:** Switch multiple displays at once with a single shortcut (e.g. "All Work" vs. "Gaming").
- **BetterDisplay-Style MCCS VCP `0x60` Catalog:** Built-in support for DisplayPort, HDMI, USB-C/Thunderbolt, DVI, VGA, Legacy Video, vendor quirks (`0xD0–0xD2` LG, `0x19` LG/Samsung, `0x1B` Dell/BenQ/Lenovo, `0x1C` ASUS/MSI, `0x01xx` 16-bit codes), plus custom VCP/hex entry.
- **Non-Intrusive OSD Toast:** Click-through floating glass pill confirms the target monitor and switched input.
- **Native DDC/CI Backends:**
  - **Windows:** Native C# helper (`ddc-win.exe`) calling `dxva2.dll` for external displays and WMI for supported built-in panels.
  - **macOS:** Universal Objective-C helper (`ddc-mac`) supporting Apple Silicon (`IOAVServiceReadI2C` / `IOAVServiceWriteI2C`) and Intel (`IOI2CSendRequest`), with `DisplayServices` for built-in brightness where available and `m1ddc` as an input-switch fallback.
  - **Linux:** Uses `ddcutil` for external monitor controls and `/sys/class/backlight` for built-in panels.
- **Capability-Aware Controls:** Displays without a supported brightness/input API are identified in the UI instead of reporting successful changes.

## Development

### Prerequisites
- Node.js 20+
- **Windows:** .NET Framework `csc.exe` (included on Windows 10/11)
- **macOS:** Xcode Command Line Tools (`clang`, `lipo`)
- **Linux:** `ddcutil` and access to the monitor's I2C device for external monitor controls. Built-in brightness depends on writable `/sys/class/backlight` devices.

### Setup & Run

```bash
npm install
npm run build:icons

# Build native DDC/CI helper for your OS:
npm run build:native:win   # Windows
# or
npm run build:native:mac   # macOS
# Linux uses the installed ddcutil command

# Typecheck, test, and build:
npm run typecheck
npm test
npm run build
```

To run the Electron app in development with mock monitors (useful when testing UI without multiple physical monitors):

```bash
MOCK_DDC=1 npm run dev
```

### Try the Tauri Edition

The Electron edition remains available through the commands above. The parallel Tauri edition reuses the same React interface and has its own Rust desktop host:

```bash
# Development build with demo monitors
MOCK_DDC=1 npm run dev:tauri

# Build the Tauri installer for the current platform
npm run build:tauri

# On macOS, create a simple DMG without Finder customization
npm run dist:tauri:mac

# Run the Tauri host tests
cargo test --manifest-path src-tauri/Cargo.toml
```

Tauri uses the operating system webview. Windows uses WebView2, macOS uses WKWebView, and Linux packages depend on WebKitGTK. Its app data is stored separately from the Electron edition so either can be evaluated without overwriting the other's settings.

### Packaging Installers

```bash
npm run dist:win   # Produces NSIS installer + portable .exe in release/
npm run dist:mac   # Produces arm64 & x64 .dmg installers in release/
npm run dist:linux # Produces AppImage and .deb packages in release/

# Build the Tauri edition for the current platform
npm run build:tauri
```

### GitHub Release Package Names (v1.1.2)

The GitHub release publishes both desktop editions, each with a distinct package name so they're easy to tell apart:

| Platform | Electron (`ScreenCHHIAT-Electron`) | Tauri (`ScreenCHHIAT-Tauri`) |
| --- | --- | --- |
| macOS | `ScreenCHHIAT-Electron-1.1.2-arm64.dmg` (Apple Silicon) or `ScreenCHHIAT-Electron-1.1.2-x64.dmg` (Intel) | `ScreenCHHIAT-Tauri-1.1.2-universal.dmg` (Apple Silicon and Intel) |
| Windows | `ScreenCHHIAT-Electron.Setup.1.1.2.exe` (installer) or `ScreenCHHIAT-Electron.1.1.2.exe` (portable) | `ScreenCHHIAT-Tauri_1.1.2_x64-setup.exe` |
| Linux | `ScreenCHHIAT-Electron-1.1.2.AppImage` or `screenchhiat_1.1.2_amd64.deb` | `ScreenCHHIAT-Tauri_1.1.2_amd64.AppImage` or `ScreenCHHIAT-Tauri_1.1.2_amd64.deb` |

Download them from the [GitHub Releases page](https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases). The Tauri Linux package names include `Tauri` to distinguish them from Electron packages.

## macOS Gatekeeper Note

Because open-source builds are ad-hoc signed without a paid Apple Developer ID notarization certificate, macOS Gatekeeper may show *"ScreenCHHIAT is damaged"* or *"cannot verify"* on first launch after downloading from GitHub. After dragging `ScreenCHHIAT.app` to `/Applications`, run once in Terminal:

```bash
xattr -cr /Applications/ScreenCHHIAT.app
```

## DDC/CI Compatibility Notes

1. Ensure **DDC/CI** is enabled in your monitor's physical OSD settings.
2. On Apple Silicon Macs, USB-C / DisplayPort connections generally provide full DDC/CI support; some base-model built-in HDMI ports restrict I2C access.
3. If a monitor ignores `0x1B` for USB-C, try `0x19`, `0x1A`, `0x1C`, or `0xD0`–`0xD2` from the Input Catalog, or inspect your monitor's reported `supportedInputs` on the **Monitors** tab.

## License

MIT
