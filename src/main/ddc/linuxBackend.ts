import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MonitorInfo, VcpRange } from '../../shared/types';
import { DdcBackend } from './backend';

const execFileAsync = promisify(execFile);

export function parseVcpRange(output: string): VcpRange | null {
  const detailed = output.match(/current value\s*=\s*(\d+).*max value\s*=\s*(\d+)/i);
  const brief = output.match(/\bC\s+(\d+)\s+(\d+)\b/);
  const match = detailed ?? brief;
  return match ? { current: Number(match[1]), max: Number(match[2]) } : null;
}

export function parseDdcutilDetectOutput(output: string): MonitorInfo[] {
  const blocks = output.split(/(?=^Display\s+\d+\s*$)/m).filter((block) => /^Display\s+\d+/m.test(block));
  return blocks.map((block, index) => {
    const display = block.match(/^Display\s+(\d+)/m);
    const bus = block.match(/^\s*I2C bus:\s*(.+)$/im)?.[1]?.trim();
    const model = block.match(/^\s*Model:\s*(.+)$/im)?.[1]?.trim();
    const manufacturer = block.match(/^\s*Mfg id:\s*(.+)$/im)?.[1]?.trim();
    const serial = block.match(/^\s*Serial number:\s*(.+)$/im)?.[1]?.trim();
    const displayIndex = Number(display?.[1] ?? index + 1);
    const identity = bus || `${manufacturer ?? 'display'}-${model ?? 'monitor'}-${serial ?? displayIndex}`;
    const id = `linux-${identity.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`;
    return {
      index: displayIndex,
      id,
      name: model || `External Display ${displayIndex}`,
      deviceName: bus || `ddcutil display ${displayIndex}`,
      isPrimary: false,
      ddcSupported: true,
      currentInput: null,
      capabilities: '',
      supportedInputs: [],
    };
  });
}

export class LinuxDdcBackend implements DdcBackend {
  async listMonitors(): Promise<MonitorInfo[]> {
    const { stdout } = await execFileAsync('ddcutil', ['detect', '--brief'], {
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const monitors = parseDdcutilDetectOutput(stdout);

    return Promise.all(
      monitors.map(async (monitor) => ({
        ...monitor,
        currentInput: await this.getVcp(monitor, 0x60),
      })),
    );
  }

  async getVcp(monitor: MonitorInfo, vcpCode: number): Promise<number | null> {
    return (await this.getVcpRange(monitor, vcpCode))?.current ?? null;
  }

  async getVcpRange(monitor: MonitorInfo, vcpCode: number): Promise<VcpRange | null> {
    try {
      const { stdout } = await execFileAsync(
        'ddcutil',
        ['getvcp', `0x${vcpCode.toString(16)}`, '--brief', '--display', String(monitor.index)],
        { timeout: 8000, maxBuffer: 1024 * 1024 },
      );
      return parseVcpRange(stdout);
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
    let lastError = 'ddcutil could not set the monitor value';
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        await execFileAsync(
          'ddcutil',
          ['setvcp', `0x${vcpCode.toString(16)}`, String(value), '--display', String(monitor.index)],
          { timeout: 10000, maxBuffer: 1024 * 1024 },
        );
        return { ok: true };
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        if (attempt < retries - 1) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }
    return { ok: false, error: lastError };
  }
}
