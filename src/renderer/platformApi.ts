import type { WindowApi } from '../shared/ipc';

export async function installPlatformApi(handleHotkeyActions = true): Promise<void> {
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
    onMonitorsUpdated: (callback) => subscribe('monitors:updated', callback),
    onBuiltinDisplaysUpdated: (callback) => subscribe('display:builtin-updated', callback),
    onConfigUpdated: (callback) => subscribe('config:updated', callback),
    onHotkeyStatusesUpdated: (callback) => subscribe('hotkey:statuses-updated', callback),
    onShowOsd: (callback) => subscribe('osd:show', callback),
  };
  window.api = api;

  if (!handleHotkeyActions) return;

  void listen<string>('hotkey:trigger', async ({ payload }) => {
    const config = await api.getConfig();
    const binding = config.hotkeys.find((item) => item.enabled && item.id === payload);
    if (binding) {
      await api.switchInput(binding.monitorId, binding.inputCode, binding.vcpCode, binding.inputLabel);
      return;
    }
    const cycle = config.cycles.find((item) => item.enabled && item.id === payload);
    if (cycle) {
      await api.triggerCycle(cycle.id);
      return;
    }
    const scene = config.scenes.find((item) => item.enabled && item.id === payload);
    if (scene) await api.triggerScene(scene.id);
  });
}
