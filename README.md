# ScreenCHHIAT－Screen Cross-platform Hotkey Hub Input Action Toggle

Cross-platform **macOS and Windows** tray application for per-display brightness, DDC/CI input switching, global hotkeys, cycles, and multi-monitor scenes.

- 🌐 **Product Site:** https://screenchhiat.github.io/
- 📦 **Releases:** https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases

---

## Features

- **Menu Bar / System Tray First:** Lives in the macOS Menu Bar or Windows System Tray, with direct input switching from the tray menu.
- **Display Brightness:** Adjust external monitors with DDC/CI VCP `0x10`, or built-in panels through available native OS controls. Saved levels are offered as explicit restore actions rather than reapplied automatically.
- **Launch at Startup:** Starts minimized at login on supported macOS and Windows installations.
- **Per-Input Global Hotkeys:** Bind any global shortcut (e.g. `Ctrl+Alt+1` / `Cmd+Alt+1`) to jump straight to HDMI 1, DisplayPort 1, USB-C, etc.
- **Cycle / Toggle Hotkeys:** Press one shortcut to bounce between 2 or more chosen inputs on a monitor (e.g. MacBook USB-C ↔ Gaming PC DisplayPort).
- **Multi-Monitor Scenes:** Switch multiple displays at once with a single shortcut (e.g. "All Work" vs. "Gaming").
- **BetterDisplay-Style MCCS VCP `0x60` Catalog:** Built-in support for DisplayPort, HDMI, USB-C/Thunderbolt, DVI, VGA, Legacy Video, vendor quirks (`0xD0–0xD2` LG, `0x19` LG/Samsung, `0x1B` Dell/BenQ/Lenovo, `0x1C` ASUS/MSI, `0x01xx` 16-bit codes), plus custom VCP/hex entry.
- **Non-Intrusive OSD Toast:** Click-through floating glass pill confirms the target monitor and switched input.
- **Native DDC/CI Backends:**
  - **Windows:** Native C# helper (`ddc-win.exe`) calling `dxva2.dll` for external displays and WMI for supported built-in panels.
  - **macOS:** Universal Objective-C helper (`ddc-mac`) supporting Apple Silicon (`IOAVServiceReadI2C` / `IOAVServiceWriteI2C`) and Intel (`IOI2CSendRequest`), with `DisplayServices` for built-in brightness where available and `m1ddc` as an input-switch fallback.
- **Capability-Aware Controls:** Displays without a supported brightness/input API are identified in the UI instead of reporting successful changes.

---

## Two Editions

ScreenCHHIAT ships two desktop editions built from the same React interface. Installing either edition replaces the other, but your settings and data carry over — both share the same bundle identifier and app data location.

| | Electron | Tauri |
|---|---|---|
| **Host** | Chromium-based Electron | OS-native webview (WebView2 on Windows, WKWebView on macOS) |
| **Backend helper** | Native C# (Windows) / Objective-C (macOS) DDC/CI helper | Rust desktop host |
| **Installer size** | Larger (bundles Chromium runtime) | Smaller (uses system webview) |
| **App data** | Shared — settings carry over when you switch editions | Shared — settings carry over when you switch editions |
| **Bundle identifier** | `com.screenchhiat.app` | `com.screenchhiat.app` |

Choose Electron if you want a Chromium-based runtime; choose Tauri for a smaller installer that uses the OS webview.

---

## Development

### Prerequisites

- Node.js 20+
- **Windows:** .NET Framework `csc.exe` (included on Windows 10/11)
- **macOS:** Xcode Command Line Tools (`clang`, `lipo`)

### Setup & Run

Install dependencies and build:

```bash
npm install
npm run build:icons
```

Build the native DDC/CI helper for your OS:

```bash
npm run build:native:win   # Windows
# or
npm run build:native:mac   # macOS
```

Typecheck, test, and build:

```bash
npm run typecheck
npm test
npm run build
```

#### Electron edition

```bash
# Development with mock monitors
MOCK_DDC=1 npm run dev

# Package installers
npm run dist:win   # NSIS installer + portable .exe
npm run dist:mac   # arm64 & x64 .dmg
```

#### Tauri edition

```bash
# Development with demo monitors
MOCK_DDC=1 npm run dev:tauri

# Build the Tauri installer for the current platform
npm run build:tauri

# On macOS, create a simple DMG without Finder customization
npm run dist:tauri:mac

# Run the Tauri host tests
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## Packaging Installers

```bash
npm run dist:win   # Produces NSIS installer + portable .exe in release/
npm run dist:mac   # Produces arm64 & x64 .dmg installers in release/
```

---

## GitHub Release Package Names (v1.3.0)

The app name is **ScreenCHHIAT** for both editions. Release artifacts are distinguished by edition suffix so they're easy to tell apart on the Releases page:

| Platform | Electron | Tauri |
| --- | --- | --- |
| macOS | `ScreenCHHIAT-Electron-1.3.0-arm64.dmg` (Apple Silicon) or `ScreenCHHIAT-Electron-1.3.0-x64.dmg` (Intel) | `ScreenCHHIAT-Tauri-1.3.0-universal.dmg` (Apple Silicon and Intel) |
| Windows | `ScreenCHHIAT-Electron-Setup-1.3.0.exe` (installer) or `ScreenCHHIAT-Electron-Portable-1.3.0.exe` (portable) | `ScreenCHHIAT_1.3.0_x64-setup.exe` |

Download them from the [GitHub Releases page](https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases).

---

## macOS Gatekeeper Note

Because open-source builds are ad-hoc signed without a paid Apple Developer ID notarization certificate, macOS Gatekeeper may show *"ScreenCHHIAT is damaged"* or *"cannot verify"* on first launch after downloading from GitHub. After dragging `ScreenCHHIAT.app` to `/Applications`, run once in Terminal:

```bash
xattr -cr /Applications/ScreenCHHIAT.app
```

---

## DDC/CI Compatibility Notes

1. Ensure **DDC/CI** is enabled in your monitor's physical OSD settings.
2. On Apple Silicon Macs, USB-C / DisplayPort connections generally provide full DDC/CI support; some base-model built-in HDMI ports restrict I2C access.
3. If a monitor ignores `0x1B` for USB-C, try `0x19`, `0x1A`, `0x1C`, or `0xD0`–`0xD2` from the Input Catalog, or inspect your monitor's reported `supportedInputs` on the **Monitors** tab.

---

## License

MIT