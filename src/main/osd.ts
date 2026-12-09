import path from 'node:path';
import { app, BrowserWindow, screen } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc';
import { OsdPayload } from '../shared/types';

export class OsdManager {
  private win: BrowserWindow | null = null;
  private hideTimer: NodeJS.Timeout | null = null;

  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }

    const display = screen.getPrimaryDisplay();
    const { width: sw, height: sh } = display.workAreaSize;
    const width = 420;
    const height = 104;
    const x = Math.round(display.workArea.x + (sw - width) / 2);
    const y = Math.round(display.workArea.y + sh - height - 48);

    this.win = new BrowserWindow({
      width,
      height,
      x,
      y,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      focusable: false,
      show: false,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    this.win.webContents.on('preload-error', (_event, preloadPath, error) => {
      console.error(`[osd] Preload error in ${preloadPath}:`, error);
    });

    this.win.setIgnoreMouseEvents(true, { forward: true });
    this.win.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform === 'darwin') {
      this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }

    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (!app.isPackaged && devUrl) {
      void this.win.loadURL(`${devUrl.replace(/\/$/, '')}/osd.html`);
    } else {
      void this.win.loadFile(path.resolve(__dirname, '../../renderer/osd.html'));
    }

    this.win.on('closed', () => {
      this.win = null;
    });

    return this.win;
  }

  public show(payload: OsdPayload): void {
    const win = this.ensureWindow();

    const display = screen.getPrimaryDisplay();
    const { width: sw, height: sh } = display.workAreaSize;
    const [w, h] = win.getSize();
    const x = Math.round(display.workArea.x + (sw - w) / 2);
    const y = Math.round(display.workArea.y + sh - h - 48);
    win.setPosition(x, y);

    const dispatch = () => {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.SHOW_OSD, payload);
        win.showInactive();
      }
    };

    if (win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', dispatch);
    } else {
      dispatch();
    }

    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
    }
    this.hideTimer = setTimeout(() => {
      if (this.win && !this.win.isDestroyed()) {
        this.win.hide();
      }
    }, Math.max(600, payload.durationMs));
  }

  public destroy(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
  }
}
