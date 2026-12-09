import { describe, expect, it } from 'vitest';
import { parseCapabilitiesInputs } from '../src/shared/inputs';

describe('parseCapabilitiesInputs', () => {
  it('parses VCP 60 inputs from real monitor capabilities string (ASUS ROG)', () => {
    const caps =
      '(prot(monitor)type(lcd)model(XG32UCWG)cmds(01 02 03)vcp(04 10 12 14(05 06) 60(11 12 0F 1A) D6(01 05))mswhql(1))';
    expect(parseCapabilitiesInputs(caps)).toEqual([0x11, 0x12, 0x0f, 0x1a]);
  });

  it('parses Dell / LG capabilities with USB-C and vendor codes', () => {
    const dell = '(prot(monitor)type(lcd)vcp(10 12 60(0F 10 11 1B) DC(01 02)))';
    expect(parseCapabilitiesInputs(dell)).toEqual([0x0f, 0x10, 0x11, 0x1b]);

    const lg = '(vcp(10 12 60(0F 11 12 D0 D1)))';
    expect(parseCapabilitiesInputs(lg)).toEqual([0x0f, 0x11, 0x12, 0xd0, 0xd1]);
  });

  it('returns empty array when VCP 60 or vcp block is missing', () => {
    expect(parseCapabilitiesInputs('')).toEqual([]);
    expect(parseCapabilitiesInputs('(prot(monitor)vcp(10 12 D6(01 04)))')).toEqual([]);
  });
});
