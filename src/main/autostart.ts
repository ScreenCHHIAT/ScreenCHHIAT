import { app } from 'electron';

export function applyAutoStart(enabled: boolean): void {
  if (!app.isPackaged) {
    console.log(`[autostart] Dev mode detected; skipping OS login item registration (desired=${enabled}).`);
    return;
  }

  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      openAsHidden: true,
      args: ['--minimized'],
    });
  } catch (err) {
    console.error('[autostart] Failed to update login item settings:', err);
  }
}

export function getAutoStartEnabled(): boolean {
  if (!app.isPackaged) return true;
  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return false;
  }
}

export function wasLaunchedMinimized(): boolean {
  if (process.argv.includes('--minimized')) {
    return true;
  }
  try {
    const login = app.getLoginItemSettings();
    return Boolean(login.wasOpenedAsHidden);
  } catch {
    return false;
  }
}
