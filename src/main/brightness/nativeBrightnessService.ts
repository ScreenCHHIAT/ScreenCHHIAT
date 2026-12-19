import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BuiltinDisplayInfo, BrightnessResult } from '../../shared/types';
import { resolveHelperBinary } from '../ddc/winBackend';

const execFileAsync = promisify(execFile);
const linuxBacklightRoot = '/sys/class/backlight';

export class NativeBrightnessService {
  async listBuiltinDisplays(): Promise<BuiltinDisplayInfo[]> {
    if (process.platform === 'linux') {
      return this.listLinuxBacklights();
    }

    const helper = resolveHelperBinary(process.platform === 'darwin' ? 'ddc-mac' : 'ddc-win.exe');
    if (!helper) {
      console.warn('[brightness] Native display helper is not available');
      return [];
    }
    try {
      const { stdout } = await execFileAsync(helper, ['brightness-list'], {
        timeout: 8000,
        windowsHide: true,
      });
      const parsed = JSON.parse(stdout.trim() || '[]') as BuiltinDisplayInfo[];
      return Array.isArray(parsed)
        ? parsed.filter(
            (display) =>
              typeof display.id === 'string' &&
              typeof display.name === 'string' &&
              Number.isFinite(display.current) &&
              Number.isFinite(display.max) &&
              display.max > 0,
          )
        : [];
    } catch (error) {
      console.warn('[brightness] Failed to list built-in displays:', error);
      return [];
    }
  }

  async setBuiltinBrightness(displayId: string, percent: number): Promise<BrightnessResult> {
    if (!Number.isFinite(percent)) {
      return { ok: false, monitorId: displayId, monitorName: displayId, percent, error: 'Invalid brightness value' };
    }
    const boundedPercent = Math.round(Math.min(100, Math.max(0, percent)));

    if (process.platform === 'linux') {
      return this.setLinuxBacklight(displayId, boundedPercent);
    }

    const helper = resolveHelperBinary(process.platform === 'darwin' ? 'ddc-mac' : 'ddc-win.exe');
    if (!helper) {
      return {
        ok: false,
        monitorId: displayId,
        monitorName: displayId,
        percent: boundedPercent,
        error: 'Native display brightness helper is unavailable',
      };
    }
    try {
      const { stdout } = await execFileAsync(
        helper,
        ['brightness-set', displayId, String(boundedPercent)],
        { timeout: 8000, windowsHide: true },
      );
      const result = JSON.parse(stdout.trim()) as { ok: boolean; name?: string; error?: string };
      return {
        ok: result.ok,
        monitorId: displayId,
        monitorName: result.name ?? displayId,
        percent: boundedPercent,
        error: result.error,
      };
    } catch (error) {
      return {
        ok: false,
        monitorId: displayId,
        monitorName: displayId,
        percent: boundedPercent,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async listLinuxBacklights(): Promise<BuiltinDisplayInfo[]> {
    let names: string[];
    try {
      names = await fs.readdir(linuxBacklightRoot);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }

    const displays = await Promise.all(
      names.map(async (name) => {
        try {
          const base = path.join(linuxBacklightRoot, name);
          const [currentText, maxText] = await Promise.all([
            fs.readFile(path.join(base, 'brightness'), 'utf8'),
            fs.readFile(path.join(base, 'max_brightness'), 'utf8'),
          ]);
          const current = Number.parseInt(currentText.trim(), 10);
          const max = Number.parseInt(maxText.trim(), 10);
          if (!Number.isFinite(current) || !Number.isFinite(max) || max <= 0) return null;
          return { id: `linux-backlight:${name}`, name, current, max };
        } catch (error) {
          console.warn(`[brightness] Could not read Linux backlight ${name}:`, error);
          return null;
        }
      }),
    );
    return displays.filter((display): display is BuiltinDisplayInfo => display !== null);
  }

  private async setLinuxBacklight(displayId: string, percent: number): Promise<BrightnessResult> {
    const name = displayId.startsWith('linux-backlight:') ? displayId.slice('linux-backlight:'.length) : '';
    if (!name || path.basename(name) !== name || name.includes('..')) {
      return { ok: false, monitorId: displayId, monitorName: displayId, percent, error: 'Unknown backlight device' };
    }
    try {
      const base = path.join(linuxBacklightRoot, name);
      const max = Number.parseInt((await fs.readFile(path.join(base, 'max_brightness'), 'utf8')).trim(), 10);
      if (!Number.isFinite(max) || max <= 0) throw new Error('Invalid maximum backlight value');
      const value = Math.round((percent / 100) * max);
      await fs.writeFile(path.join(base, 'brightness'), String(value), 'utf8');
      return { ok: true, monitorId: displayId, monitorName: name, percent };
    } catch (error) {
      return {
        ok: false,
        monitorId: displayId,
        monitorName: name,
        percent,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
