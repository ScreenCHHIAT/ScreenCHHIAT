import { contextBridge, ipcRenderer } from 'electron';
import type { WindowApi } from '../shared/ipc';
import type { AppConfig, BuiltinDisplayInfo, HotkeyStatus, MonitorInfo, OsdPayload, UpdateState } from '../shared/types';

// Keep channel strings inline so this preload script runs cleanly under
// Electron's default sandbox (which forbids relative require() calls).
const CHANNELS = {
  GET_MONITORS: 'ddc:get-monitors',
  REFRESH_MONITORS: 'ddc:refresh-monitors',
  SWITCH_INPUT: 'ddc:switch-input',
  SET_BRIGHTNESS: 'display:set-brightness',
  GET_BUILTIN_DISPLAYS: 'display:get-builtin',
  SET_BUILTIN_BRIGHTNESS: 'display:set-builtin-brightness',
  BUILTIN_DISPLAYS_UPDATED: 'display:builtin-updated',
  TRIGGER_CYCLE: 'hotkey:trigger-cycle',
  TRIGGER_SCENE: 'hotkey:trigger-scene',
  GET_CONFIG: 'config:get',
  SAVE_CONFIG: 'config:save',
  EXPORT_CONFIG: 'config:export',
  IMPORT_CONFIG: 'config:import',
  GET_HOTKEY_STATUSES: 'hotkey:statuses',
  TEST_OSD: 'osd:test',
  SHOW_OSD: 'osd:show',
  MONITORS_UPDATED: 'monitors:updated',
  CONFIG_UPDATED: 'config:updated',
  HOTKEY_STATUSES_UPDATED: 'hotkey:statuses-updated',
  GET_APP_INFO: 'app:info',
  GET_UPDATE_STATE: 'update:get-state',
  CHECK_FOR_UPDATES: 'update:check',
  DOWNLOAD_UPDATE: 'update:download',
  INSTALL_UPDATE: 'update:install',
  OPEN_RELEASE_PAGE: 'update:open-release-page',
  UPDATE_STATE_UPDATED: 'update:state-updated',
} as const;

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: WindowApi = {
  getMonitors: () => ipcRenderer.invoke(CHANNELS.GET_MONITORS),
  refreshMonitors: () => ipcRenderer.invoke(CHANNELS.REFRESH_MONITORS),
  switchInput: (monitorId, inputCode, vcpCode, inputLabel) =>
    ipcRenderer.invoke(CHANNELS.SWITCH_INPUT, monitorId, inputCode, vcpCode, inputLabel),
  setBrightness: (monitorId, percent) =>
    ipcRenderer.invoke(CHANNELS.SET_BRIGHTNESS, monitorId, percent),
  getBuiltinDisplays: () => ipcRenderer.invoke(CHANNELS.GET_BUILTIN_DISPLAYS),
  setBuiltinBrightness: (displayId, percent) =>
    ipcRenderer.invoke(CHANNELS.SET_BUILTIN_BRIGHTNESS, displayId, percent),
  triggerCycle: (cycleId) => ipcRenderer.invoke(CHANNELS.TRIGGER_CYCLE, cycleId),
  triggerScene: (sceneId) => ipcRenderer.invoke(CHANNELS.TRIGGER_SCENE, sceneId),
  getConfig: () => ipcRenderer.invoke(CHANNELS.GET_CONFIG),
  saveConfig: (next: AppConfig) => ipcRenderer.invoke(CHANNELS.SAVE_CONFIG, next),
  exportConfig: () => ipcRenderer.invoke(CHANNELS.EXPORT_CONFIG),
  importConfig: (jsonText: string) => ipcRenderer.invoke(CHANNELS.IMPORT_CONFIG, jsonText),
  getHotkeyStatuses: () => ipcRenderer.invoke(CHANNELS.GET_HOTKEY_STATUSES),
  testOsd: () => ipcRenderer.invoke(CHANNELS.TEST_OSD),
  getAppInfo: () => ipcRenderer.invoke(CHANNELS.GET_APP_INFO),
  getUpdateState: () => ipcRenderer.invoke(CHANNELS.GET_UPDATE_STATE),
  checkForUpdates: () => ipcRenderer.invoke(CHANNELS.CHECK_FOR_UPDATES),
  downloadUpdate: () => ipcRenderer.invoke(CHANNELS.DOWNLOAD_UPDATE),
  installUpdate: () => ipcRenderer.invoke(CHANNELS.INSTALL_UPDATE),
  openReleasePage: () => ipcRenderer.invoke(CHANNELS.OPEN_RELEASE_PAGE),
  onMonitorsUpdated: (cb: (monitors: MonitorInfo[]) => void) =>
    subscribe(CHANNELS.MONITORS_UPDATED, cb),
  onBuiltinDisplaysUpdated: (cb: (displays: BuiltinDisplayInfo[]) => void) =>
    subscribe(CHANNELS.BUILTIN_DISPLAYS_UPDATED, cb),
  onConfigUpdated: (cb: (config: AppConfig) => void) =>
    subscribe(CHANNELS.CONFIG_UPDATED, cb),
  onHotkeyStatusesUpdated: (cb: (statuses: HotkeyStatus[]) => void) =>
    subscribe(CHANNELS.HOTKEY_STATUSES_UPDATED, cb),
  onShowOsd: (cb: (payload: OsdPayload) => void) =>
    subscribe(CHANNELS.SHOW_OSD, cb),
  onUpdateStateUpdated: (cb: (state: UpdateState) => void) =>
    subscribe(CHANNELS.UPDATE_STATE_UPDATED, cb),
};

contextBridge.exposeInMainWorld('api', api);
