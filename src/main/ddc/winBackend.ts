import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { app } from 'electron';
import { parseCapabilitiesInputs } from '../../shared/inputs';
import { MonitorInfo, VcpRange } from '../../shared/types';
import { DdcBackend } from './backend';

const execFileAsync = promisify(execFile);

export function resolveHelperBinary(filename: string): string | null {
  const candidates = [
    app.isPackaged ? path.join(process.resourcesPath, 'bin', filename) : '',
    path.resolve(app.getAppPath(), 'native', 'bin', filename),
    path.resolve(process.cwd(), 'native', 'bin', filename),
    path.resolve(__dirname, '../../../native/bin', filename),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export class WinDdcBackend implements DdcBackend {
  private getBinaryPath(): string {
    const bin = resolveHelperBinary('ddc-win.exe');
    if (!bin) {
      throw new Error('Windows DDC/CI helper (ddc-win.exe) not found. Run npm run build:native:win.');
    }
    return bin;
  }

  async listMonitors(): Promise<MonitorInfo[]> {
    const bin = this.getBinaryPath();
    const { stdout } = await execFileAsync(bin, ['list'], {
      timeout: 12000,
      windowsHide: true,
    });
    const parsed = JSON.parse(stdout.trim() || '[]') as MonitorInfo[];
    return parsed.map((m) => ({
      ...m,
      supportedInputs:
        m.supportedInputs && m.supportedInputs.length > 0
          ? m.supportedInputs
          : parseCapabilitiesInputs(m.capabilities || ''),
    }));
  }

  async getVcp(monitor: MonitorInfo, vcpCode: number): Promise<number | null> {
    return (await this.getVcpRange(monitor, vcpCode))?.current ?? null;
  }

  async getVcpRange(monitor: MonitorInfo, vcpCode: number): Promise<VcpRange | null> {
    const bin = this.getBinaryPath();
    try {
      const { stdout } = await execFileAsync(
        bin,
        ['get', String(monitor.index), `0x${vcpCode.toString(16)}`],
        { timeout: 6000, windowsHide: true },
      );
      const res = JSON.parse(stdout.trim()) as { ok: boolean; current?: number; max?: number };
      return res.ok && typeof res.current === 'number' && typeof res.max === 'number'
        ? { current: res.current, max: res.max }
        : null;
    } catch {
      return null;
    }
  }

  async setVcp(
    monitor: MonitorInfo,
    vcpCode: number,
    value: number,
    retries: number,
    delayMs: number,
  ): Promise<{ ok: boolean; error?: string }> {
    const bin = this.getBinaryPath();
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
        { timeout: 10000, windowsHide: true },
      );
      return JSON.parse(stdout.trim()) as { ok: boolean; error?: string };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }
}
