import {
  AppConfig,
  AppEdition,
  BuiltinDisplayInfo,
  HotkeyStatus,
  MonitorInfo,
  OsdPayload,
  BrightnessResult,
  SwitchResult,
  UpdateState,
} from './types';

export const IPC_CHANNELS = {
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

export interface AppRuntimeInfo {
  version: string;
  platform: NodeJS.Platform;
  edition: AppEdition;
  isPackaged: boolean;
  mockMode: boolean;
}

export interface WindowApi {
  getMonitors(): Promise<MonitorInfo[]>;
  refreshMonitors(): Promise<MonitorInfo[]>;
  switchInput(monitorId: string, inputCode: number, vcpCode?: number, inputLabel?: string): Promise<SwitchResult>;
  setBrightness(monitorId: string, percent: number): Promise<BrightnessResult>;
  getBuiltinDisplays(): Promise<BuiltinDisplayInfo[]>;
  setBuiltinBrightness(displayId: string, percent: number): Promise<BrightnessResult>;
  triggerCycle(cycleId: string): Promise<SwitchResult | null>;
  triggerScene(sceneId: string): Promise<SwitchResult[]>;
  getConfig(): Promise<AppConfig>;
  saveConfig(next: AppConfig): Promise<{ config: AppConfig; hotkeyStatuses: HotkeyStatus[] }>;
  exportConfig(): Promise<string>;
  importConfig(jsonText: string): Promise<{ ok: boolean; error?: string; config?: AppConfig }>;
  getHotkeyStatuses(): Promise<HotkeyStatus[]>;
  testOsd(): Promise<void>;
  getAppInfo(): Promise<AppRuntimeInfo>;
  getUpdateState(): Promise<UpdateState>;
  checkForUpdates(): Promise<UpdateState>;
  downloadUpdate(): Promise<UpdateState>;
  installUpdate(): Promise<{ ok: boolean; error?: string }>;
  openReleasePage(): Promise<void>;
  onMonitorsUpdated(cb: (monitors: MonitorInfo[]) => void): () => void;
  onBuiltinDisplaysUpdated(cb: (displays: BuiltinDisplayInfo[]) => void): () => void;
  onConfigUpdated(cb: (config: AppConfig) => void): () => void;
  onHotkeyStatusesUpdated(cb: (statuses: HotkeyStatus[]) => void): () => void;
  onShowOsd(cb: (payload: OsdPayload) => void): () => void;
  onUpdateStateUpdated(cb: (state: UpdateState) => void): () => void;
}
