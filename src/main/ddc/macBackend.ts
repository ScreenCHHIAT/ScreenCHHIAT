import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { MonitorInfo, VcpRange } from '../../shared/types';
import { DdcBackend } from './backend';
import { resolveHelperBinary } from './winBackend';

const execFileAsync = promisify(execFile);

function findSystemBinary(candidates: string[]): string | null {
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

export class MacDdcBackend implements DdcBackend {
  private getPrimaryBinary(): string | null {
    return resolveHelperBinary('ddc-mac');
  }

  private getM1Ddc(): string | null {
    return findSystemBinary(['/opt/homebrew/bin/m1ddc', '/usr/local/bin/m1ddc']);
  }

  async listMonitors(): Promise<MonitorInfo[]> {
    const bin = this.getPrimaryBinary();
    if (bin) {
      try {
        const { stdout } = await execFileAsync(bin, ['list'], { timeout: 10000 });
        return JSON.parse(stdout.trim() || '[]') as MonitorInfo[];
      } catch (err) {
        console.warn('[ddc-mac] list failed:', err);
      }
    }

    const m1ddc = this.getM1Ddc();
    if (m1ddc) {
      try {
        const { stdout } = await execFileAsync(m1ddc, ['display', 'list'], { timeout: 8000 });
        const lines = stdout.split(/\r?\n/).filter((l) => l.trim().length > 0);
        return lines.map((line, idx) => ({
          index: idx + 1,
          id: `mac-m1ddc-${idx + 1}`,
          name: line.replace(/^\[?\d+\]?\s*/, '').trim() || `External Display ${idx + 1}`,
          deviceName: `m1ddc-${idx + 1}`,
          isPrimary: idx === 0,
          ddcSupported: true,
          currentInput: null,
          capabilities: '',
          supportedInputs: [],
        }));
      } catch {
        return [];
      }
    }

    return [];
  }

  async getVcp(monitor: MonitorInfo, vcpCode: number): Promise<number | null> {
    return (await this.getVcpRange(monitor, vcpCode))?.current ?? null;
  }

  async getVcpRange(monitor: MonitorInfo, vcpCode: number): Promise<VcpRange | null> {
    const bin = this.getPrimaryBinary();
    if (bin) {
      try {
        const { stdout } = await execFileAsync(
          bin,
          ['get', String(monitor.index), `0x${vcpCode.toString(16)}`],
          { timeout: 6000 },
        );
        const res = JSON.parse(stdout.trim()) as { ok: boolean; current?: number; max?: number };
        return res.ok && typeof res.current === 'number' && typeof res.max === 'number'
          ? { current: res.current, max: res.max }
          : null;
      } catch {
        return null;
      }
    }

    const m1ddc = this.getM1Ddc();
    if (m1ddc && vcpCode === 0x60) {
      try {
        const { stdout } = await execFileAsync(m1ddc, ['display', String(monitor.index), 'get', 'input'], {
          timeout: 5000,
        });
        const num = Number.parseInt(stdout.trim(), 10);
        return Number.isFinite(num) ? { current: num, max: 255 } : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  async setVcp(
    monitor: MonitorInfo,
    vcpCode: number,
    value: number,
    retries: number,
    delayMs: number,
  ): Promise<{ ok: boolean; error?: string }> {
    const bin = this.getPrimaryBinary();
    if (bin) {
      try {
        const { stdout } = await execFileAsync(
          bin,
          [
            'set',
            String(monitor.index),
            `0x${vcpCode.toString(16)}`,
            `0x${value.toString(16)}`,
            String(retries),
            String(delayMs),
          ],
          { timeout: 10000 },
        );
        return JSON.parse(stdout.trim()) as { ok: boolean; error?: string };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    const m1ddc = this.getM1Ddc();
    if (m1ddc && vcpCode === 0x60) {
      try {
        await execFileAsync(m1ddc, ['display', String(monitor.index), 'set', 'input', String(value)], {
          timeout: 6000,
        });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    return {
      ok: false,
      error: 'macOS DDC/CI helper (ddc-mac) not found. Run npm run build:native:mac or install m1ddc.',
    };
  }
}
