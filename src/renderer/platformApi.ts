import type { WindowApi } from '../shared/ipc';

export async function installPlatformApi(_handleHotkeyActions = true): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window) || window.api) return;

  // Keep Tauri's bridge out of Electron's initial renderer chunk.
  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);
  const subscribe = <T,>(event: string, callback: (payload: T) => void) => {
    let unlisten: (() => void) | undefined;
    void listen<T>(event, ({ payload }) => callback(payload)).then((stop) => {
      unlisten = stop;
    });
    return () => unlisten?.();
  };

  const api: WindowApi = {
    getMonitors: () => invoke('get_monitors'),
    refreshMonitors: () => invoke('refresh_monitors'),
    switchInput: (monitorId, inputCode, vcpCode, inputLabel) =>
      invoke('switch_input', { monitorId, inputCode, vcpCode, inputLabel }),
    setBrightness: (monitorId, percent) => invoke('set_brightness', { monitorId, percent }),
    getBuiltinDisplays: () => invoke('get_builtin_displays'),
    setBuiltinBrightness: (displayId, percent) =>
      invoke('set_builtin_brightness', { displayId, percent }),
    triggerCycle: (cycleId) => invoke('trigger_cycle', { cycleId }),
    triggerScene: (sceneId) => invoke('trigger_scene', { sceneId }),
    getConfig: () => invoke('get_config'),
    saveConfig: (next) => invoke('save_config', { next }),
    exportConfig: () => invoke('export_config'),
    importConfig: (jsonText: string) => invoke('import_config', { jsonText }),
    getHotkeyStatuses: () => invoke('get_hotkey_statuses'),
    testOsd: () => invoke('test_osd'),
    getAppInfo: () => invoke('get_app_info'),
    getUpdateState: () => invoke('get_update_state'),
    checkForUpdates: () => invoke('check_for_updates'),
    downloadUpdate: () => invoke('download_update'),
    installUpdate: () => invoke('install_update'),
    openReleasePage: () => invoke('open_release_page'),
    onMonitorsUpdated: (callback) => subscribe('monitors:updated', callback),
    onBuiltinDisplaysUpdated: (callback) => subscribe('display:builtin-updated', callback),
    onConfigUpdated: (callback) => subscribe('config:updated', callback),
    onHotkeyStatusesUpdated: (callback) => subscribe('hotkey:statuses-updated', callback),
    onShowOsd: (callback) => subscribe('osd:show', callback),
    onUpdateStateUpdated: (callback) => subscribe('update:state-updated', callback),
  };
  window.api = api;
}
