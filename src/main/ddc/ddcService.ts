import { DEFAULT_VCP_INPUT_CODE, getInputOption } from '../../shared/inputs';
import { BrightnessResult, MonitorInfo, SwitchResult } from '../../shared/types';
import { DdcBackend } from './backend';
import { MacDdcBackend } from './macBackend';
import { MockDdcBackend } from './mockBackend';
import { LinuxDdcBackend } from './linuxBackend';
import { WinDdcBackend } from './winBackend';
import { ConfigStore } from '../store';

export class DdcService {
  private readonly backend: DdcBackend;
  private readonly store: ConfigStore;
  private monitors: MonitorInfo[] = [];
  private queues = new Map<string, Promise<unknown>>();
  public readonly mockMode: boolean;

  constructor(store: ConfigStore) {
    this.store = store;
    this.mockMode = process.env.MOCK_DDC === '1';
    if (this.mockMode) {
      this.backend = new MockDdcBackend();
    } else if (process.platform === 'win32') {
      this.backend = new WinDdcBackend();
    } else if (process.platform === 'darwin') {
      this.backend = new MacDdcBackend();
    } else if (process.platform === 'linux') {
      this.backend = new LinuxDdcBackend();
    } else {
      throw new Error(`DDC/CI is not supported on ${process.platform}`);
    }
  }

  private enqueue<T>(monitorId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(monitorId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.queues.set(monitorId, next.catch(() => undefined));
    return next;
  }

  public getCachedMonitors(): MonitorInfo[] {
    const preferences = this.store.get().brightnessPreferences;
    return this.applyAliases(this.monitors).map((monitor) => ({
      ...monitor,
      savedBrightness: preferences[monitor.id],
    }));
  }

  public async refreshMonitors(): Promise<MonitorInfo[]> {
    try {
      this.monitors = await this.backend.listMonitors();
      this.monitors = await Promise.all(
        this.monitors.map(async (monitor) => ({
          ...monitor,
          brightness: await this.enqueue(monitor.id, () => this.backend.getVcpRange(monitor, 0x10)),
        })),
      );
    } catch (err) {
      console.error('[ddcService] Failed to list monitors:', err);
      this.monitors = [];
    }
    return this.getCachedMonitors();
  }

  private applyAliases(list: MonitorInfo[]): MonitorInfo[] {
    const aliases = this.store.get().monitorAliases;
    return list.map((m) => ({
      ...m,
      name: aliases[m.id]?.trim() ? aliases[m.id].trim() : m.name,
    }));
  }

  public findMonitor(monitorId: string): MonitorInfo | undefined {
    return this.getCachedMonitors().find((m) => m.id === monitorId);
  }

  public async readCurrentInput(monitorId: string, vcpCode = DEFAULT_VCP_INPUT_CODE): Promise<number | null> {
    const mon = this.findMonitor(monitorId);
    if (!mon) return null;
    return this.enqueue(monitorId, () => this.backend.getVcp(mon, vcpCode));
  }

  public async setBrightness(monitorId: string, percent: number): Promise<BrightnessResult> {
    if (!Number.isFinite(percent)) {
      return { ok: false, monitorId, monitorName: monitorId, percent, error: 'Invalid brightness value' };
    }
    const mon = this.findMonitor(monitorId);
    if (!mon) {
      return { ok: false, monitorId, monitorName: monitorId, percent, error: 'Monitor not connected' };
    }
    if (!mon.brightness || mon.brightness.max <= 0) {
      return { ok: false, monitorId, monitorName: mon.name, percent, error: 'Brightness control is unsupported' };
    }
    const boundedPercent = Math.round(Math.min(100, Math.max(0, percent)));
    const level = Math.round((boundedPercent / 100) * mon.brightness.max);
    const cfg = this.store.get();
    return this.enqueue(monitorId, async () => {
      const result = await this.backend.setVcp(
        mon,
        0x10,
        level,
        cfg.ddcRetries,
        cfg.ddcRetryDelayMs,
      );
      if (!result.ok) {
        return {
          ok: false,
          monitorId,
          monitorName: mon.name,
          percent: boundedPercent,
          error: result.error ?? 'Monitor rejected the brightness change',
        };
      }
      const updated = await this.backend.getVcpRange(mon, 0x10);
      const actualPercent = updated && updated.max > 0
        ? Math.round((updated.current / updated.max) * 100)
        : boundedPercent;
      if (updated) {
        const raw = this.monitors.find((item) => item.id === monitorId);
        if (raw) raw.brightness = updated;
      }
      this.store.save({
        ...cfg,
        brightnessPreferences: {
          ...cfg.brightnessPreferences,
          [monitorId]: actualPercent,
        },
      });
      return {
        ok: true,
        monitorId,
        monitorName: mon.name,
        percent: actualPercent,
      };
    });
  }

  public async switchInput(
    monitorId: string,
    inputCode: number,
    vcpCode = DEFAULT_VCP_INPUT_CODE,
    customLabel?: string,
  ): Promise<SwitchResult> {
    const mon = this.findMonitor(monitorId) ?? (await this.refreshMonitors()).find((m) => m.id === monitorId);
    const inputInfo = getInputOption(inputCode);
    const label = customLabel?.trim() || inputInfo.label;

    if (!mon) {
      return {
        ok: false,
        monitorId,
        monitorName: monitorId,
        inputCode,
        inputLabel: label,
        error: 'Monitor not connected',
      };
    }

    const cfg = this.store.get();
    return this.enqueue(monitorId, async () => {
      const res = await this.backend.setVcp(
        mon,
        vcpCode,
        inputCode,
        cfg.ddcRetries,
        cfg.ddcRetryDelayMs,
      );
      if (res.ok && vcpCode === DEFAULT_VCP_INPUT_CODE) {
        const raw = this.monitors.find((item) => item.id === monitorId);
        if (raw) {
          raw.currentInput = inputCode;
        }
      }
      return {
        ok: res.ok,
        monitorId: mon.id,
        monitorName: mon.name,
        inputCode,
        inputLabel: label,
        error: res.error,
      };
    });
  }
}
