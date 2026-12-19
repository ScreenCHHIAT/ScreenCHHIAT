import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc';
import { applyAutoStart, wasLaunchedMinimized } from './autostart';
import { DdcService } from './ddc/ddcService';
import { NativeBrightnessService } from './brightness/nativeBrightnessService';
import { HotkeyManager } from './hotkeys';
import { registerIpcHandlers } from './ipcHandlers';
import { OsdManager } from './osd';
import { ConfigStore } from './store';
import { TrayManager } from './tray';
import { UpdateService } from './updater';

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: 1060,
    height: 720,
    minWidth: 840,
    minHeight: 580,
    show: false,
    title: 'ScreenCHHIAT－Screen Cross-platform Hotkey Hub Input Action Toggle',
    backgroundColor: '#0b1120',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error(`[mainWindow] Preload error in ${preloadPath}:`, error);
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, desc, url) => {
    console.error(`[mainWindow] Failed to load ${url} (${code}): ${desc}`);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (!app.isPackaged && devUrl) {
    void mainWindow.loadURL(`${devUrl.replace(/\/$/, '')}/index.html`);
  } else {
    void mainWindow.loadFile(path.resolve(__dirname, '../../renderer/index.html'));
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
      if (process.platform === 'darwin') {
        app.dock?.hide();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  return mainWindow;
}

function showMainWindow(): void {
  const win = createMainWindow();
  if (process.platform === 'darwin') {
    void app.dock?.show();
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
}

app.on('second-instance', () => {
  showMainWindow();
});

app.on('window-all-closed', () => {
  // Keep tray / menu bar utility alive when all windows are closed
});

app.on('before-quit', () => {
  isQuitting = true;
});

void app.whenReady().then(async () => {
  const store = new ConfigStore();
  const cfg = store.get();

  // Default launch-at-startup enabled on first run & synced with stored config
  applyAutoStart(cfg.launchAtStartup);

  const ddc = new DdcService(store);
  const nativeBrightness = new NativeBrightnessService();
  const osd = new OsdManager();

  let tray!: TrayManager;
  let updater!: UpdateService;
  const quitApp = () => {
    isQuitting = true;
    updater?.dispose();
    hotkeys.unregisterAll();
    osd.destroy();
    tray?.destroy();
    app.quit();
  };

  const hotkeys = new HotkeyManager(store, ddc, osd, () => {
    tray?.rebuildMenu();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.MONITORS_UPDATED, ddc.getCachedMonitors());
      mainWindow.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, store.get());
    }
  });

  updater = new UpdateService({
    onStateChange: (state) => {
      tray?.rebuildMenu();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.UPDATE_STATE_UPDATED, state);
      }
    },
    onQuitForUpdate: quitApp,
  });

  tray = new TrayManager({
    store,
    ddc,
    hotkeys,
    osd,
    onOpenSettings: showMainWindow,
    onRefreshAll: async () => {
      const list = await ddc.refreshMonitors();
      tray.rebuildMenu();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.MONITORS_UPDATED, list);
      }
    },
    onCheckForUpdates: async () => {
      await updater.checkForUpdates();
    },
    getAvailableUpdateVersion: () => {
      const st = updater.getState();
      return st.status === 'available' || st.status === 'downloaded' ? st.latestVersion : null;
    },
    onQuit: quitApp,
  });

  registerIpcHandlers({
    store,
    ddc,
    nativeBrightness,
    hotkeys,
    osd,
    tray,
    updater,
    getMainWindow: () => mainWindow,
  });

  tray.init();
  await ddc.refreshMonitors();
  hotkeys.registerAll();
  tray.rebuildMenu();
  updater.setAutoCheckEnabled(cfg.autoCheckUpdates);

  const shouldStartMinimized = cfg.startMinimized || wasLaunchedMinimized();
  if (process.platform === 'darwin' && shouldStartMinimized) {
    app.dock?.hide();
  }

  if (!shouldStartMinimized) {
    showMainWindow();
  }
});
