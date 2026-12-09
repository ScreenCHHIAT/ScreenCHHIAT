import { globalShortcut } from 'electron';
import { getInputOption, getNextCycleIndex } from '../shared/inputs';
import {
  CycleGroup,
  HotkeyBinding,
  HotkeyStatus,
  ScenePreset,
  SwitchResult,
} from '../shared/types';
import { DdcService } from './ddc/ddcService';
import { OsdManager } from './osd';
import { ConfigStore } from './store';

export class HotkeyManager {
  private readonly store: ConfigStore;
  private readonly ddc: DdcService;
  private readonly osd: OsdManager;
  private readonly onStateChanged: () => void;
  private statuses: HotkeyStatus[] = [];

  constructor(
    store: ConfigStore,
    ddc: DdcService,
    osd: OsdManager,
    onStateChanged: () => void,
  ) {
    this.store = store;
    this.ddc = ddc;
    this.osd = osd;
    this.onStateChanged = onStateChanged;
  }

  public getStatuses(): HotkeyStatus[] {
    return [...this.statuses];
  }

  public registerAll(): HotkeyStatus[] {
    globalShortcut.unregisterAll();
    const cfg = this.store.get();
    const results: HotkeyStatus[] = [];
    const seenAccelerators = new Set<string>();

    const tryRegister = (id: string, accelerator: string, handler: () => void): void => {
      const accel = accelerator.trim();
      if (!accel) return;

      const norm = accel.toLowerCase();
      if (seenAccelerators.has(norm)) {
        results.push({
          id,
          accelerator: accel,
          registered: false,
          error: 'Duplicate shortcut already assigned in app',
        });
        return;
      }

      try {
        const ok = globalShortcut.register(accel, handler);
        if (ok) {
          seenAccelerators.add(norm);
          results.push({ id, accelerator: accel, registered: true });
        } else {
          results.push({
            id,
            accelerator: accel,
            registered: false,
            error: 'Shortcut is reserved by the OS or another app',
          });
        }
      } catch (err) {
        results.push({
          id,
          accelerator: accel,
          registered: false,
          error: err instanceof Error ? err.message : 'Invalid accelerator syntax',
        });
      }
    };

    for (const hk of cfg.hotkeys) {
      if (!hk.enabled) continue;
      tryRegister(hk.id, hk.accelerator, () => {
        void this.executeBinding(hk);
      });
    }

    for (const cycle of cfg.cycles) {
      if (!cycle.enabled || cycle.steps.length === 0) continue;
      tryRegister(cycle.id, cycle.accelerator, () => {
        void this.executeCycle(cycle.id);
      });
    }

    for (const scene of cfg.scenes) {
      if (!scene.enabled || scene.targets.length === 0) continue;
      tryRegister(scene.id, scene.accelerator, () => {
        void this.executeScene(scene.id);
      });
    }

    this.statuses = results;
    return results;
  }

  public async executeBinding(hk: HotkeyBinding): Promise<SwitchResult> {
    const res = await this.ddc.switchInput(hk.monitorId, hk.inputCode, hk.vcpCode, hk.inputLabel);
    const cfg = this.store.get();
    if (cfg.showOsd) {
      this.osd.show({
        title: res.ok ? res.inputLabel : 'Input Switch Failed',
        subtitle: res.ok ? res.monitorName : (res.error ?? res.monitorName),
        badge: res.ok ? getInputOption(res.inputCode).hex : 'ERR',
        status: res.ok ? 'success' : 'error',
        durationMs: cfg.osdDurationMs,
      });
    }
    this.onStateChanged();
    return res;
  }

  public async executeCycle(cycleId: string): Promise<SwitchResult | null> {
    const cfg = this.store.get();
    const cycle: CycleGroup | undefined = cfg.cycles.find((c) => c.id === cycleId);
    if (!cycle || cycle.steps.length === 0) return null;

    const current = await this.ddc.readCurrentInput(cycle.monitorId);
    const nextIdx = getNextCycleIndex(cycle.steps, current, cycle.lastStepIndex);
    const step = cycle.steps[nextIdx];

    const res = await this.ddc.switchInput(cycle.monitorId, step.inputCode, step.vcpCode, step.label);
    if (res.ok) {
      const updatedCycles = cfg.cycles.map((c) =>
        c.id === cycle.id ? { ...c, lastStepIndex: nextIdx } : c,
      );
      this.store.save({ ...cfg, cycles: updatedCycles });
    }

    if (cfg.showOsd) {
      this.osd.show({
        title: res.ok ? `${step.label}` : 'Cycle Switch Failed',
        subtitle: res.ok
          ? `${res.monitorName} · ${cycle.name} (${nextIdx + 1}/${cycle.steps.length})`
          : (res.error ?? res.monitorName),
        badge: res.ok ? getInputOption(step.inputCode).hex : 'ERR',
        status: res.ok ? 'success' : 'error',
        durationMs: cfg.osdDurationMs,
      });
    }

    this.onStateChanged();
    return res;
  }

  public async executeScene(sceneId: string): Promise<SwitchResult[]> {
    const cfg = this.store.get();
    const scene: ScenePreset | undefined = cfg.scenes.find((s) => s.id === sceneId);
    if (!scene || scene.targets.length === 0) return [];

    const results = await Promise.all(
      scene.targets.map((t) => this.ddc.switchInput(t.monitorId, t.inputCode, t.vcpCode, t.inputLabel)),
    );

    const allOk = results.every((r) => r.ok);
    const summary = results
      .map((r) => `${r.monitorName}: ${r.ok ? r.inputLabel : 'Failed'}`)
      .join(' · ');

    if (cfg.showOsd) {
      this.osd.show({
        title: allOk ? `Scene: ${scene.name}` : `Scene Partial Failure: ${scene.name}`,
        subtitle: summary,
        badge: `${results.filter((r) => r.ok).length}/${results.length}`,
        status: allOk ? 'success' : 'error',
        durationMs: cfg.osdDurationMs,
      });
    }

    this.onStateChanged();
    return results;
  }

  public unregisterAll(): void {
    globalShortcut.unregisterAll();
  }
}
