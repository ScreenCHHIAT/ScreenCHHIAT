export type InputCategory =
  | 'DisplayPort'
  | 'HDMI'
  | 'USB-C / Thunderbolt'
  | 'DVI'
  | 'VGA / Analog'
  | 'Video / Legacy'
  | 'Vendor / Custom';

export interface InputSourceOption {
  code: number;
  hex: string;
  label: string;
  shortLabel: string;
  category: InputCategory;
  vcpCode?: number; // Defaults to 0x60
  vendorHint?: string;
  notes?: string;
}

export interface MonitorInfo {
  index: number;
  id: string;
  name: string;
  deviceName: string;
  isPrimary: boolean;
  ddcSupported: boolean;
  currentInput: number | null;
  capabilities: string;
  supportedInputs: number[];
  brightness?: VcpRange | null;
  savedBrightness?: number;
}

export interface VcpRange {
  current: number;
  max: number;
}

export interface BrightnessResult {
  ok: boolean;
  monitorId: string;
  monitorName: string;
  percent: number;
  error?: string;
}

export interface BuiltinDisplayInfo {
  id: string;
  name: string;
  current: number;
  max: number;
  savedBrightness?: number;
}

export interface HotkeyBinding {
  id: string;
  label: string;
  accelerator: string;
  monitorId: string;
  vcpCode: number;
  inputCode: number;
  inputLabel: string;
  enabled: boolean;
}

export interface CycleStep {
  vcpCode: number;
  inputCode: number;
  label: string;
}

export interface CycleGroup {
  id: string;
  name: string;
  monitorId: string;
  accelerator: string;
  steps: CycleStep[];
  enabled: boolean;
  lastStepIndex?: number;
}

export interface SceneTarget {
  monitorId: string;
  vcpCode: number;
  inputCode: number;
  inputLabel: string;
}

export interface ScenePreset {
  id: string;
  name: string;
  accelerator: string;
  targets: SceneTarget[];
  enabled: boolean;
}

export interface HotkeyStatus {
  id: string;
  accelerator: string;
  registered: boolean;
  error?: string;
}

export interface AppConfig {
  launchAtStartup: boolean;
  startMinimized: boolean;
  showOsd: boolean;
  osdDurationMs: number;
  autoCheckUpdates: boolean;
  ddcRetries: number;
  ddcRetryDelayMs: number;
  favoriteInputs: number[];
  monitorAliases: Record<string, string>;
  brightnessPreferences: Record<string, number>;
  hotkeys: HotkeyBinding[];
  cycles: CycleGroup[];
  scenes: ScenePreset[];
}

export type AppEdition = 'electron' | 'tauri';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

/** Which step produced `UpdateState.error`. */
export type UpdateErrorPhase = 'check' | 'download' | 'install';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string | null;
  releaseUrl: string | null;
  assetName: string | null;
  /** Lower-case hex SHA-256 published for the asset; the download is verified against it. */
  assetSha256: string | null;
  downloadUrl: string | null;
  downloadedPath: string | null;
  progress: number | null;
  downloadedBytes: number;
  totalBytes: number;
  checkedAt: string | null;
  error: string | null;
  /**
   * Set together with `error`. A failed download or install keeps the update on offer
   * (`status` stays 'available' / 'downloaded') so it can be retried.
   */
  errorPhase: UpdateErrorPhase | null;
}

export interface OsdPayload {
  title: string;
  subtitle: string;
  badge?: string;
  status: 'success' | 'error' | 'info';
  durationMs: number;
}

export interface SwitchResult {
  ok: boolean;
  monitorId: string;
  monitorName: string;
  inputCode: number;
  inputLabel: string;
  error?: string;
}
