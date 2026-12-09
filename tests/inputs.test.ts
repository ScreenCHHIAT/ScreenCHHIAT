import { describe, expect, it } from 'vitest';
import {
  formatHex,
  getInputOption,
  getInputsByCategory,
  getNextCycleIndex,
  INPUT_CATALOG,
  parseHexInput,
} from '../src/shared/inputs';

describe('INPUT_CATALOG and input helpers', () => {
  it('contains standard MCCS VCP 0x60 inputs and vendor quirks', () => {
    const codes = new Set(INPUT_CATALOG.map((i) => i.code));
    expect(codes.has(0x0f)).toBe(true); // DP 1
    expect(codes.has(0x10)).toBe(true); // DP 2
    expect(codes.has(0x11)).toBe(true); // HDMI 1
    expect(codes.has(0x12)).toBe(true); // HDMI 2
    expect(codes.has(0x1b)).toBe(true); // USB-C
    expect(codes.has(0xd0)).toBe(true); // LG USB-C 1
    expect(codes.has(0x0111)).toBe(true); // High-byte HDMI 1
  });

  it('groups inputs across all BetterDisplay-style categories', () => {
    const grouped = getInputsByCategory();
    expect(grouped.DisplayPort.length).toBeGreaterThanOrEqual(2);
    expect(grouped.HDMI.length).toBeGreaterThanOrEqual(3);
    expect(grouped['USB-C / Thunderbolt'].length).toBeGreaterThanOrEqual(5);
    expect(grouped.DVI.length).toBe(2);
    expect(grouped['VGA / Analog'].length).toBe(2);
    expect(grouped['Video / Legacy'].length).toBeGreaterThanOrEqual(8);
  });

  it('formats and parses hex inputs accurately', () => {
    expect(formatHex(0x0f)).toBe('0x0F');
    expect(formatHex(0x0111, 4)).toBe('0x0111');
    expect(parseHexInput('0x1B')).toBe(0x1b);
    expect(parseHexInput('0x0112')).toBe(0x0112);
    expect(parseHexInput('15')).toBe(15);
    expect(parseHexInput('D0')).toBe(0xd0);
    expect(parseHexInput('invalid!')).toBeNull();
    expect(parseHexInput('')).toBeNull();
  });

  it('resolves unknown or high-byte codes gracefully', () => {
    const highDp = getInputOption(0x020f);
    expect(highDp.shortLabel).toBe('DP 1');
    const custom = getInputOption(0x99);
    expect(custom.hex).toBe('0x99');
    expect(custom.category).toBe('Vendor / Custom');
  });

  it('computes next cycle step index from current input or fallback', () => {
    const steps = [{ inputCode: 0x0f }, { inputCode: 0x11 }, { inputCode: 0x1b }];
    expect(getNextCycleIndex(steps, 0x0f)).toBe(1);
    expect(getNextCycleIndex(steps, 0x11)).toBe(2);
    expect(getNextCycleIndex(steps, 0x1b)).toBe(0);
    expect(getNextCycleIndex(steps, 0x99, 1)).toBe(2);
    expect(getNextCycleIndex(steps, null, undefined)).toBe(0);
  });
});
