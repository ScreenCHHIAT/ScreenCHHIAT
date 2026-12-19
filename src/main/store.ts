import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { AppConfig } from '../shared/types';

export function createDefaultConfig(): AppConfig {
  return {
    launchAtStartup: true,
    startMinimized: true,
    showOsd: true,
    osdDurationMs: 2200,
    autoCheckUpdates: true,
    ddcRetries: 2,
    ddcRetryDelayMs: 150,
    favoriteInputs: [0x0f, 0x10, 0x11, 0x12, 0x1b],
    monitorAliases: {},
    brightnessPreferences: {},
    hotkeys: [],
    cycles: [],
    scenes: [],
  };
}

export function sanitizeConfig(raw: unknown): AppConfig {
  const defaults = createDefaultConfig();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const obj = raw as Partial<AppConfig>;
  return {
    launchAtStartup: typeof obj.launchAtStartup === 'boolean' ? obj.launchAtStartup : defaults.launchAtStartup,
    startMinimized: typeof obj.startMinimized === 'boolean' ? obj.startMinimized : defaults.startMinimized,
    showOsd: typeof obj.showOsd === 'boolean' ? obj.showOsd : defaults.showOsd,
    osdDurationMs:
      typeof obj.osdDurationMs === 'number' && obj.osdDurationMs >= 500 && obj.osdDurationMs <= 8000
        ? obj.osdDurationMs
        : defaults.osdDurationMs,
    autoCheckUpdates:
      typeof obj.autoCheckUpdates === 'boolean' ? obj.autoCheckUpdates : defaults.autoCheckUpdates,
    ddcRetries:
      typeof obj.ddcRetries === 'number' && obj.ddcRetries >= 1 && obj.ddcRetries <= 5
        ? obj.ddcRetries
        : defaults.ddcRetries,
    ddcRetryDelayMs:
      typeof obj.ddcRetryDelayMs === 'number' && obj.ddcRetryDelayMs >= 30 && obj.ddcRetryDelayMs <= 1000
        ? obj.ddcRetryDelayMs
        : defaults.ddcRetryDelayMs,
    favoriteInputs: Array.isArray(obj.favoriteInputs)
      ? obj.favoriteInputs.filter((v): v is number => typeof v === 'number')
      : defaults.favoriteInputs,
    monitorAliases:
      obj.monitorAliases && typeof obj.monitorAliases === 'object'
        ? { ...obj.monitorAliases }
        : {},
    brightnessPreferences:
      obj.brightnessPreferences &&
      typeof obj.brightnessPreferences === 'object' &&
      !Array.isArray(obj.brightnessPreferences)
        ? Object.fromEntries(
            Object.entries(obj.brightnessPreferences).filter(
              (entry): entry is [string, number] =>
                typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0 && entry[1] <= 100,
            ),
          )
        : {},
    hotkeys: Array.isArray(obj.hotkeys) ? obj.hotkeys : [],
    cycles: Array.isArray(obj.cycles) ? obj.cycles : [],
    scenes: Array.isArray(obj.scenes) ? obj.scenes : [],
  };
}

export class ConfigStore {
  private readonly filePath: string;
  private config: AppConfig;
  private isFirstRun = false;

  constructor(customPath?: string) {
    this.filePath = customPath ?? path.join(app.getPath('userData'), 'config.json');
    this.config = this.load();
  }

  private load(): AppConfig {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.isFirstRun = true;
        const defaults = createDefaultConfig();
        this.write(defaults);
        return defaults;
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      return sanitizeConfig(JSON.parse(raw));
    } catch {
      return createDefaultConfig();
    }
  }

  private write(cfg: AppConfig): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(cfg, null, 2), 'utf8');
  }

  public getIsFirstRun(): boolean {
    return this.isFirstRun;
  }

  public get(): AppConfig {
    return structuredClone(this.config);
  }

  public save(next: AppConfig): AppConfig {
    this.config = sanitizeConfig(next);
    this.write(this.config);
    return this.get();
  }
}
