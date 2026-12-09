import { InputCategory, InputSourceOption } from './types';

export const DEFAULT_VCP_INPUT_CODE = 0x60;

/**
 * BetterDisplay-style comprehensive MCCS VCP 0x60 input source catalog,
 * including common vendor quirks (Dell, LG, Samsung, BenQ, ASUS, Gigabyte).
 */
export const INPUT_CATALOG: InputSourceOption[] = [
  // DisplayPort
  {
    code: 0x0f,
    hex: '0x0F',
    label: 'DisplayPort 1',
    shortLabel: 'DP 1',
    category: 'DisplayPort',
    notes: 'Standard MCCS DisplayPort 1',
  },
  {
    code: 0x10,
    hex: '0x10',
    label: 'DisplayPort 2',
    shortLabel: 'DP 2',
    category: 'DisplayPort',
    notes: 'Standard MCCS DisplayPort 2 (MiniDP on some Dell monitors)',
  },
  {
    code: 0x14,
    hex: '0x14',
    label: 'DisplayPort 3 / HDMI 4 (Alt)',
    shortLabel: 'DP 3 / HDMI 4',
    category: 'DisplayPort',
    vendorHint: 'Some Dell / LG / ASUS models map DP 3 or HDMI 4 to 0x14',
  },

  // HDMI
  {
    code: 0x11,
    hex: '0x11',
    label: 'HDMI 1',
    shortLabel: 'HDMI 1',
    category: 'HDMI',
    notes: 'Standard MCCS HDMI 1',
  },
  {
    code: 0x12,
    hex: '0x12',
    label: 'HDMI 2',
    shortLabel: 'HDMI 2',
    category: 'HDMI',
    notes: 'Standard MCCS HDMI 2',
  },
  {
    code: 0x13,
    hex: '0x13',
    label: 'HDMI 3',
    shortLabel: 'HDMI 3',
    category: 'HDMI',
    notes: 'Standard MCCS HDMI 3 (or DisplayPort 3 on select monitors)',
  },

  // USB-C / Thunderbolt
  {
    code: 0x1b,
    hex: '0x1B',
    label: 'USB-C (Standard / Dell / BenQ / Lenovo / HP)',
    shortLabel: 'USB-C',
    category: 'USB-C / Thunderbolt',
    vendorHint: 'Dell UltraSharp, BenQ PD/EW, Lenovo ThinkVision, HP, Gigabyte',
  },
  {
    code: 0x19,
    hex: '0x19',
    label: 'USB-C / Thunderbolt (LG / Samsung)',
    shortLabel: 'USB-C (0x19)',
    category: 'USB-C / Thunderbolt',
    vendorHint: 'Common on LG UltraFine/UltraGear & Samsung Smart/ViewFinity',
  },
  {
    code: 0x1a,
    hex: '0x1A',
    label: 'USB-C 2 (Alt)',
    shortLabel: 'USB-C 2',
    category: 'USB-C / Thunderbolt',
    vendorHint: 'Secondary USB-C / DisplayPort Alt-mode on dual-USB-C monitors',
  },
  {
    code: 0x1c,
    hex: '0x1C',
    label: 'USB-C (ASUS / MSI)',
    shortLabel: 'USB-C (0x1C)',
    category: 'USB-C / Thunderbolt',
    vendorHint: 'ASUS ProArt / ROG and MSI Creator monitors',
  },
  {
    code: 0xd0,
    hex: '0xD0',
    label: 'LG USB-C 1 (Vendor 0xD0)',
    shortLabel: 'LG USB-C 1',
    category: 'USB-C / Thunderbolt',
    vendorHint: 'LG DualUp, UltraFine, and 27UP/32UN/38WN series',
  },
  {
    code: 0xd1,
    hex: '0xD1',
    label: 'LG USB-C 2 (Vendor 0xD1)',
    shortLabel: 'LG USB-C 2',
    category: 'USB-C / Thunderbolt',
    vendorHint: 'LG secondary USB-C / Thunderbolt downstream',
  },
  {
    code: 0xd2,
    hex: '0xD2',
    label: 'LG Thunderbolt (Vendor 0xD2)',
    shortLabel: 'LG TB',
    category: 'USB-C / Thunderbolt',
    vendorHint: 'LG Thunderbolt 3 / 4 upstream port',
  },

  // DVI
  {
    code: 0x03,
    hex: '0x03',
    label: 'DVI 1',
    shortLabel: 'DVI 1',
    category: 'DVI',
  },
  {
    code: 0x04,
    hex: '0x04',
    label: 'DVI 2',
    shortLabel: 'DVI 2',
    category: 'DVI',
  },

  // VGA / Analog
  {
    code: 0x01,
    hex: '0x01',
    label: 'VGA 1 (D-Sub / Analog)',
    shortLabel: 'VGA 1',
    category: 'VGA / Analog',
  },
  {
    code: 0x02,
    hex: '0x02',
    label: 'VGA 2 (Analog 2)',
    shortLabel: 'VGA 2',
    category: 'VGA / Analog',
  },

  // Video / Legacy MCCS
  {
    code: 0x05,
    hex: '0x05',
    label: 'Composite Video 1',
    shortLabel: 'Composite 1',
    category: 'Video / Legacy',
  },
  {
    code: 0x06,
    hex: '0x06',
    label: 'Composite Video 2',
    shortLabel: 'Composite 2',
    category: 'Video / Legacy',
  },
  {
    code: 0x07,
    hex: '0x07',
    label: 'S-Video 1',
    shortLabel: 'S-Video 1',
    category: 'Video / Legacy',
  },
  {
    code: 0x08,
    hex: '0x08',
    label: 'S-Video 2',
    shortLabel: 'S-Video 2',
    category: 'Video / Legacy',
  },
  {
    code: 0x09,
    hex: '0x09',
    label: 'Tuner 1',
    shortLabel: 'Tuner 1',
    category: 'Video / Legacy',
  },
  {
    code: 0x0a,
    hex: '0x0A',
    label: 'Tuner 2',
    shortLabel: 'Tuner 2',
    category: 'Video / Legacy',
  },
  {
    code: 0x0b,
    hex: '0x0B',
    label: 'Tuner 3',
    shortLabel: 'Tuner 3',
    category: 'Video / Legacy',
  },
  {
    code: 0x0c,
    hex: '0x0C',
    label: 'Component Video 1 (YPbPr)',
    shortLabel: 'Component 1',
    category: 'Video / Legacy',
  },
  {
    code: 0x0d,
    hex: '0x0D',
    label: 'Component Video 2',
    shortLabel: 'Component 2',
    category: 'Video / Legacy',
  },
  {
    code: 0x0e,
    hex: '0x0E',
    label: 'Component Video 3',
    shortLabel: 'Component 3',
    category: 'Video / Legacy',
  },

  // Vendor / Custom quirks
  {
    code: 0x15,
    hex: '0x15',
    label: 'Vendor Input 0x15 (DP 3 / Thunderbolt)',
    shortLabel: 'Vendor 0x15',
    category: 'Vendor / Custom',
    vendorHint: 'Used on select Samsung / ASUS / Philips displays',
  },
  {
    code: 0x16,
    hex: '0x16',
    label: 'Vendor Input 0x16 (HDMI 3 / USB-C Alt)',
    shortLabel: 'Vendor 0x16',
    category: 'Vendor / Custom',
  },
  {
    code: 0x17,
    hex: '0x17',
    label: 'Vendor Input 0x17',
    shortLabel: 'Vendor 0x17',
    category: 'Vendor / Custom',
  },
  {
    code: 0x18,
    hex: '0x18',
    label: 'Vendor Input 0x18',
    shortLabel: 'Vendor 0x18',
    category: 'Vendor / Custom',
  },
  {
    code: 0x0111,
    hex: '0x0111',
    label: 'High-Byte HDMI 1 (0x0111)',
    shortLabel: 'HDMI 1 (Hi)',
    category: 'Vendor / Custom',
    vendorHint: 'Some Dell / LG firmware versions require 16-bit 0x01xx codes',
  },
  {
    code: 0x0112,
    hex: '0x0112',
    label: 'High-Byte HDMI 2 (0x0112)',
    shortLabel: 'HDMI 2 (Hi)',
    category: 'Vendor / Custom',
    vendorHint: 'Some Dell / LG firmware versions require 16-bit 0x01xx codes',
  },
  {
    code: 0x010f,
    hex: '0x010F',
    label: 'High-Byte DisplayPort 1 (0x010F)',
    shortLabel: 'DP 1 (Hi)',
    category: 'Vendor / Custom',
    vendorHint: '16-bit high-byte DisplayPort variant',
  },
];

export const INPUT_CATEGORIES: InputCategory[] = [
  'DisplayPort',
  'HDMI',
  'USB-C / Thunderbolt',
  'DVI',
  'VGA / Analog',
  'Video / Legacy',
  'Vendor / Custom',
];

const catalogByCode = new Map<number, InputSourceOption>(
  INPUT_CATALOG.map((item) => [item.code, item]),
);

export function formatHex(value: number, minWidth = 2): string {
  const hex = Math.max(0, Math.floor(value)).toString(16).toUpperCase().padStart(minWidth, '0');
  return `0x${hex}`;
}

export function parseHexInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: number;
  if (/^0x[0-9a-f]+$/i.test(trimmed)) {
    parsed = Number.parseInt(trimmed.slice(2), 16);
  } else if (/^[0-9]+$/.test(trimmed)) {
    parsed = Number.parseInt(trimmed, 10);
  } else if (/^[0-9a-f]+$/i.test(trimmed)) {
    parsed = Number.parseInt(trimmed, 16);
  } else {
    return null;
  }

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 0xffff) {
    return null;
  }
  return parsed;
}

export function getInputOption(code: number): InputSourceOption {
  const found = catalogByCode.get(code);
  if (found) return found;

  const lowByte = code & 0xff;
  if (code > 0xff && catalogByCode.has(lowByte)) {
    const base = catalogByCode.get(lowByte)!;
    return {
      code,
      hex: formatHex(code, 4),
      label: `${base.label} (${formatHex(code, 4)})`,
      shortLabel: base.shortLabel,
      category: 'Vendor / Custom',
    };
  }

  return {
    code,
    hex: formatHex(code),
    label: `Custom Input (${formatHex(code)})`,
    shortLabel: formatHex(code),
    category: 'Vendor / Custom',
  };
}

export function getInputsByCategory(): Record<InputCategory, InputSourceOption[]> {
  const grouped: Record<InputCategory, InputSourceOption[]> = {
    DisplayPort: [],
    HDMI: [],
    'USB-C / Thunderbolt': [],
    DVI: [],
    'VGA / Analog': [],
    'Video / Legacy': [],
    'Vendor / Custom': [],
  };

  for (const item of INPUT_CATALOG) {
    grouped[item.category].push(item);
  }
  return grouped;
}

/**
 * Extracts supported VCP 0x60 input codes from a raw MCCS capabilities string,
 * e.g. "(prot(monitor)type(lcd)vcp(02 10 12 60(0F 11 12 1B) D6(01 04)))".
 */
export function parseCapabilitiesInputs(capabilities: string): number[] {
  if (!capabilities) return [];

  const vcpMatch = capabilities.match(/\bvcp\s*\(/i);
  if (!vcpMatch || vcpMatch.index === undefined) return [];

  let i = vcpMatch.index + vcpMatch[0].length;
  let depth = 1;
  const n = capabilities.length;
  const codes: number[] = [];

  while (i < n && depth > 0) {
    while (i < n && /\s/.test(capabilities[i])) i++;
    if (i >= n) break;

    if (capabilities[i] === ')') {
      depth--;
      i++;
      continue;
    }

    const tokenStart = i;
    while (i < n && !/[\s()]/.test(capabilities[i])) i++;
    const token = capabilities.slice(tokenStart, i);

    if (i < n && capabilities[i] === '(') {
      i++;
      const innerStart = i;
      let innerDepth = 1;
      while (i < n && innerDepth > 0) {
        if (capabilities[i] === '(') innerDepth++;
        else if (capabilities[i] === ')') innerDepth--;
        i++;
      }

      if (token.toLowerCase() === '60') {
        const inner = capabilities.slice(innerStart, Math.max(innerStart, i - 1));
        for (const part of inner.trim().split(/\s+/)) {
          if (!part) continue;
          const val = Number.parseInt(part, 16);
          if (Number.isFinite(val) && !codes.includes(val)) {
            codes.push(val);
          }
        }
        break;
      }
    }
  }

  return codes;
}

export function getNextCycleIndex(
  steps: { inputCode: number }[],
  currentInput: number | null,
  lastStepIndex?: number,
): number {
  if (steps.length === 0) return 0;
  if (currentInput !== null) {
    const matchedIdx = steps.findIndex(
      (s) => s.inputCode === currentInput || (s.inputCode & 0xff) === (currentInput & 0xff),
    );
    if (matchedIdx >= 0) {
      return (matchedIdx + 1) % steps.length;
    }
  }
  if (typeof lastStepIndex === 'number' && lastStepIndex >= 0) {
    return (lastStepIndex + 1) % steps.length;
  }
  return 0;
}
