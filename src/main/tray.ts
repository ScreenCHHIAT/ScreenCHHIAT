import path from 'node:path';
import { app, Menu, MenuItemConstructorOptions, nativeImage, Tray } from 'electron';
import { DEFAULT_VCP_INPUT_CODE, getInputOption } from '../shared/inputs';
import { applyAutoStart } from './autostart';
import { DdcService } from './ddc/ddcService';
import { HotkeyManager } from './hotkeys';
import { OsdManager } from './osd';
import { ConfigStore } from './store';

export class TrayManager {
  private tray: Tray | null = null;
  private readonly store: ConfigStore;
  private readonly ddc: DdcService;
  private readonly hotkeys: HotkeyManager;
  private readonly osd: OsdManager;
  private readonly onOpenSettings: () => void;
  private readonly onRefreshAll: () => Promise<void>;
  private readonly onCheckForUpdates: () => Promise<void>;
  private readonly getAvailableUpdateVersion: () => string | null;
  private readonly onQuit: () => void;

  constructor(opts: {
    store: ConfigStore;
    ddc: DdcService;
    hotkeys: HotkeyManager;
    osd: OsdManager;
    onOpenSettings: () => void;
    onRefreshAll: () => Promise<void>;
    onCheckForUpdates: () => Promise<void>;
    getAvailableUpdateVersion: () => string | null;
    onQuit: () => void;
  }) {
    this.store = opts.store;
    this.ddc = opts.ddc;
    this.hotkeys = opts.hotkeys;
    this.osd = opts.osd;
    this.onOpenSettings = opts.onOpenSettings;
    this.onRefreshAll = opts.onRefreshAll;
    this.onCheckForUpdates = opts.onCheckForUpdates;
    this.getAvailableUpdateVersion = opts.getAvailableUpdateVersion;
    this.onQuit = opts.onQuit;
  }

  private resolveTrayIcon(): Electron.NativeImage {
    const assetsDir = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar', 'assets')
      : path.resolve(app.getAppPath(), 'assets');

    const fallbackAssets = path.resolve(__dirname, '../../../assets');
    const filename = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';

    for (const dir of [assetsDir, fallbackAssets]) {
      const candidate = path.join(dir, filename);
      const img = nativeImage.createFromPath(candidate);
      if (!img.isEmpty()) {
        if (process.platform === 'darwin') {
          img.setTemplateImage(true);
        }
        return img;
      }
    }
    return nativeImage.createEmpty();
  }

  public init(): void {
    if (this.tray) return;
    this.tray = new Tray(this.resolveTrayIcon());
    this.tray.setToolTip('ScreenCHHIAT－Screen Cross-platform Hotkey Hub Input Action Toggle');
    this.tray.on('double-click', () => {
      this.onOpenSettings();
    });
    this.rebuildMenu();
  }

  public rebuildMenu(): void {
    if (!this.tray) return;

    const cfg = this.store.get();
    const monitors = this.ddc.getCachedMonitors();
    const template: MenuItemConstructorOptions[] = [];

    if (monitors.length === 0) {
      template.push({
        label: 'No DDC/CI Monitors Detected',
        enabled: false,
      });
    } else {
      for (const mon of monitors) {
        const codes = Array.from(
          new Set([
            ...(mon.supportedInputs || []),
            ...cfg.favoriteInputs,
            ...(mon.currentInput !== null ? [mon.currentInput] : []),
          ]),
        );

        const submenu: MenuItemConstructorOptions[] = codes.map((code) => {
          const opt = getInputOption(code);
          const isCurrent = mon.currentInput === code;
          const boundHotkey = cfg.hotkeys.find(
            (h) => h.enabled && h.monitorId === mon.id && h.inputCode === code,
          );
          return {
            label: `${opt.label} (${opt.hex})${boundHotkey ? `  [${boundHotkey.accelerator}]` : ''}`,
            type: 'radio',
            checked: isCurrent,
            click: () => {
              void (async () => {
                const res = await this.ddc.switchInput(
                  mon.id,
                  code,
                  DEFAULT_VCP_INPUT_CODE,
                  opt.label,
                );
                if (cfg.showOsd) {
                  this.osd.show({
                    title: res.ok ? opt.label : 'Input Switch Failed',
                    subtitle: res.ok ? mon.name : (res.error ?? mon.name),
                    badge: res.ok ? opt.hex : 'ERR',
                    status: res.ok ? 'success' : 'error',
                    durationMs: cfg.osdDurationMs,
                  });
                }
                this.rebuildMenu();
              })();
            },
          };
        });

        const currentLabel =
          mon.currentInput !== null ? getInputOption(mon.currentInput).shortLabel : 'Unknown';

        template.push({
          label: `${mon.name} (${currentLabel})`,
          submenu,
        });
      }
    }

    if (cfg.cycles.length > 0) {
      template.push({ type: 'separator' });
      template.push({
        label: 'Cycle Groups',
        submenu: cfg.cycles.map((c) => ({
          label: `${c.name}${c.accelerator ? `  [${c.accelerator}]` : ''}`,
          click: () => {
            void this.hotkeys.executeCycle(c.id);
          },
        })),
      });
    }

    if (cfg.scenes.length > 0) {
      if (cfg.cycles.length === 0) template.push({ type: 'separator' });
      template.push({
        label: 'Multi-Monitor Scenes',
        submenu: cfg.scenes.map((s) => ({
          label: `${s.name}${s.accelerator ? `  [${s.accelerator}]` : ''}`,
          click: () => {
            void this.hotkeys.executeScene(s.id);
          },
        })),
      });
    }

    template.push({ type: 'separator' });
    template.push({
      label: 'Refresh Monitors',
      click: () => {
        void this.onRefreshAll();
      },
    });
    template.push({
      label: 'Launch at Startup',
      type: 'checkbox',
      checked: cfg.launchAtStartup,
      click: (item) => {
        const next = this.store.save({ ...this.store.get(), launchAtStartup: item.checked });
        applyAutoStart(next.launchAtStartup);
        this.rebuildMenu();
      },
    });
    const availableVersion = this.getAvailableUpdateVersion();
    template.push({
      label: availableVersion ? `Update Available (v${availableVersion})…` : 'Check for Updates…',
      click: () => {
        this.onOpenSettings();
        void this.onCheckForUpdates();
      },
    });
    template.push({
      label: 'Screen Controls…',
      click: () => this.onOpenSettings(),
    });
    template.push({ type: 'separator' });
    template.push({
      label: 'Quit ScreenCHHIAT',
      click: () => this.onQuit(),
    });

    this.tray.setContextMenu(Menu.buildFromTemplate(template));
  }

  public destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
