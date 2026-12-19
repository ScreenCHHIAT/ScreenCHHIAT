import { app, BrowserWindow, ipcMain } from 'electron';
import { DEFAULT_VCP_INPUT_CODE } from '../shared/inputs';
import { AppRuntimeInfo, IPC_CHANNELS } from '../shared/ipc';
import { AppConfig } from '../shared/types';
import { applyAutoStart } from './autostart';
import { DdcService } from './ddc/ddcService';
import { NativeBrightnessService } from './brightness/nativeBrightnessService';
import { HotkeyManager } from './hotkeys';
import { OsdManager } from './osd';
import { ConfigStore, sanitizeConfig } from './store';
import { TrayManager } from './tray';
import { UpdateService } from './updater';

export function registerIpcHandlers(deps: {
  store: ConfigStore;
  ddc: DdcService;
  nativeBrightness: NativeBrightnessService;
  hotkeys: HotkeyManager;
  osd: OsdManager;
  tray: TrayManager;
  updater: UpdateService;
  getMainWindow: () => BrowserWindow | null;
}): void {
  const { store, ddc, nativeBrightness, hotkeys, osd, tray, updater, getMainWindow } = deps;

  const broadcastConfigAndStatuses = (cfg: AppConfig) => {
    const statuses = hotkeys.getStatuses();
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, cfg);
      win.webContents.send(IPC_CHANNELS.HOTKEY_STATUSES_UPDATED, statuses);
    }
  };

  ipcMain.handle(IPC_CHANNELS.GET_MONITORS, async () => {
    const cached = ddc.getCachedMonitors();
    if (cached.length > 0) return cached;
    const fresh = await ddc.refreshMonitors();
    tray.rebuildMenu();
    return fresh;
  });

  ipcMain.handle(IPC_CHANNELS.REFRESH_MONITORS, async () => {
    const fresh = await ddc.refreshMonitors();
    tray.rebuildMenu();
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.MONITORS_UPDATED, fresh);
    }
    return fresh;
  });

  ipcMain.handle(
    IPC_CHANNELS.SWITCH_INPUT,
    async (
      _event,
      monitorId: string,
      inputCode: number,
      vcpCode = DEFAULT_VCP_INPUT_CODE,
      inputLabel?: string,
    ) => {
      const res = await ddc.switchInput(monitorId, inputCode, vcpCode, inputLabel);
      const cfg = store.get();
      if (cfg.showOsd) {
        osd.show({
          title: res.ok ? res.inputLabel : 'Input Switch Failed',
          subtitle: res.ok ? res.monitorName : (res.error ?? res.monitorName),
          badge: res.ok ? `0x${inputCode.toString(16).toUpperCase().padStart(2, '0')}` : 'ERR',
          status: res.ok ? 'success' : 'error',
          durationMs: cfg.osdDurationMs,
        });
      }
      tray.rebuildMenu();
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.MONITORS_UPDATED, ddc.getCachedMonitors());
      }
      return res;
    },
  );

  ipcMain.handle(IPC_CHANNELS.SET_BRIGHTNESS, async (_event, monitorId: string, percent: number) => {
    const result = await ddc.setBrightness(monitorId, percent);
    tray.rebuildMenu();
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.MONITORS_UPDATED, ddc.getCachedMonitors());
      win.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, store.get());
    }
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.GET_BUILTIN_DISPLAYS, async () => {
    const preferences = store.get().brightnessPreferences;
    return (await nativeBrightness.listBuiltinDisplays()).map((display) => ({
      ...display,
      savedBrightness: preferences[display.id],
    }));
  });

  ipcMain.handle(
    IPC_CHANNELS.SET_BUILTIN_BRIGHTNESS,
    async (_event, displayId: string, percent: number) => {
      const result = await nativeBrightness.setBuiltinBrightness(displayId, percent);
      if (result.ok) {
        const cfg = store.get();
        store.save({
          ...cfg,
          brightnessPreferences: {
            ...cfg.brightnessPreferences,
            [displayId]: result.percent,
          },
        });
      }
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send(
          IPC_CHANNELS.BUILTIN_DISPLAYS_UPDATED,
          (await nativeBrightness.listBuiltinDisplays()).map((display) => ({
            ...display,
            savedBrightness: store.get().brightnessPreferences[display.id],
          })),
        );
        win.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, store.get());
      }
      return result;
    },
  );

  ipcMain.handle(IPC_CHANNELS.TRIGGER_CYCLE, async (_event, cycleId: string) => {
    return hotkeys.executeCycle(cycleId);
  });

  ipcMain.handle(IPC_CHANNELS.TRIGGER_SCENE, async (_event, sceneId: string) => {
    return hotkeys.executeScene(sceneId);
  });

  ipcMain.handle(IPC_CHANNELS.GET_CONFIG, async () => {
    return store.get();
  });

  ipcMain.handle(IPC_CHANNELS.SAVE_CONFIG, async (_event, next: AppConfig) => {
    const saved = store.save(next);
    applyAutoStart(saved.launchAtStartup);
    updater.setAutoCheckEnabled(saved.autoCheckUpdates);
    const hotkeyStatuses = hotkeys.registerAll();
    tray.rebuildMenu();
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.MONITORS_UPDATED, ddc.getCachedMonitors());
    }
    return { config: saved, hotkeyStatuses };
  });

  ipcMain.handle(IPC_CHANNELS.EXPORT_CONFIG, async () => {
    return JSON.stringify(store.get(), null, 2);
  });

  ipcMain.handle(IPC_CHANNELS.IMPORT_CONFIG, async (_event, jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as unknown;
      const sanitized = sanitizeConfig(parsed);
      const saved = store.save(sanitized);
      applyAutoStart(saved.launchAtStartup);
      updater.setAutoCheckEnabled(saved.autoCheckUpdates);
      hotkeys.registerAll();
      tray.rebuildMenu();
      broadcastConfigAndStatuses(saved);
      return { ok: true, config: saved };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid JSON configuration',
      };
    }
  });

  ipcMain.handle(IPC_CHANNELS.GET_HOTKEY_STATUSES, async () => {
    return hotkeys.getStatuses();
  });

  ipcMain.handle(IPC_CHANNELS.TEST_OSD, async () => {
    const cfg = store.get();
    osd.show({
      title: 'DisplayPort 1',
      subtitle: 'ScreenCHHIAT OSD Preview',
      badge: '0x0F',
      status: 'info',
      durationMs: cfg.osdDurationMs,
    });
  });

  ipcMain.handle(IPC_CHANNELS.GET_APP_INFO, async (): Promise<AppRuntimeInfo> => {
    return {
      version: app.getVersion(),
      platform: process.platform,
      edition: 'electron',
      isPackaged: app.isPackaged,
      mockMode: ddc.mockMode,
    };
  });

  ipcMain.handle(IPC_CHANNELS.GET_UPDATE_STATE, async () => {
    return updater.getState();
  });

  ipcMain.handle(IPC_CHANNELS.CHECK_FOR_UPDATES, async () => {
    return updater.checkForUpdates();
  });

  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_UPDATE, async () => {
    return updater.downloadUpdate();
  });

  ipcMain.handle(IPC_CHANNELS.INSTALL_UPDATE, async () => {
    return updater.installUpdate();
  });

  ipcMain.handle(IPC_CHANNELS.OPEN_RELEASE_PAGE, async () => {
    return updater.openReleasePage();
  });
}
