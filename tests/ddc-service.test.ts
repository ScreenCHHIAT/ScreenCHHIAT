import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

vi.mock('electron', () => ({
  app: {
    getPath: () => 'C:\\temp\\test-user-data',
    isPackaged: false,
    getAppPath: () => process.cwd(),
  },
}));

import { DdcService } from '../src/main/ddc/ddcService';
import { parseDdcutilDetectOutput, parseVcpRange } from '../src/main/ddc/linuxBackend';
import { ConfigStore } from '../src/main/store';

describe('DDC brightness controls', () => {
  const tempPaths: string[] = [];

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const tempPath of tempPaths.splice(0)) {
      fs.rmSync(tempPath, { recursive: true, force: true });
    }
  });

  describe('Linux DDC output parsing', () => {
    it('parses detected displays and VCP ranges', () => {
      const [monitor] = parseDdcutilDetectOutput(`Display 2
     I2C bus: /dev/i2c-7
        Mfg id: DEL
        Model: U2723QE
        Serial number: 12345`);

      expect(monitor).toMatchObject({
        index: 2,
        id: 'linux--dev-i2c-7',
        name: 'U2723QE',
        deviceName: '/dev/i2c-7',
      });
      expect(parseVcpRange('VCP 0x10 C 45 100')).toEqual({ current: 45, max: 100 });
      expect(parseVcpRange('current value = 45, max value = 100')).toEqual({ current: 45, max: 100 });
      expect(parseVcpRange('no value')).toBeNull();
    });
  });

  it('updates brightness, refreshes the cached value, and remembers it per display', async () => {
    vi.stubEnv('MOCK_DDC', '1');
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenchhiat-ddc-'));
    tempPaths.push(configDir);
    const store = new ConfigStore(path.join(configDir, 'config.json'));
    const ddc = new DdcService(store);
    const [monitor] = await ddc.refreshMonitors();

    expect(monitor.brightness).toEqual({ current: 65, max: 100 });
    const result = await ddc.setBrightness(monitor.id, 80);

    expect(result).toMatchObject({ ok: true, percent: 80 });
    expect(ddc.getCachedMonitors()[0]).toMatchObject({
      savedBrightness: 80,
      brightness: { current: 80, max: 100 },
    });
    expect(store.get().brightnessPreferences[monitor.id]).toBe(80);
  });

  it('rejects non-finite brightness values', async () => {
    vi.stubEnv('MOCK_DDC', '1');
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenchhiat-ddc-'));
    tempPaths.push(configDir);
    const ddc = new DdcService(new ConfigStore(path.join(configDir, 'config.json')));
    const [monitor] = await ddc.refreshMonitors();

    const result = await ddc.setBrightness(monitor.id, Number.NaN);

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Invalid brightness value');
  });
});
