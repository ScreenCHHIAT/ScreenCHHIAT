import React, { useMemo, useState } from 'react';
import {
  DEFAULT_VCP_INPUT_CODE,
  formatHex,
  getInputOption,
  getInputsByCategory,
  INPUT_CATEGORIES,
  parseHexInput,
} from '../../shared/inputs';

interface InputPickerProps {
  supportedInputs?: number[];
  vcpCode: number;
  inputCode: number;
  onChange: (next: { vcpCode: number; inputCode: number; label: string }) => void;
}

export const InputPicker: React.FC<InputPickerProps> = ({
  supportedInputs = [],
  vcpCode,
  inputCode,
  onChange,
}) => {
  const [useCustomHex, setUseCustomHex] = useState(false);
  const [customVcpText, setCustomVcpText] = useState(formatHex(vcpCode));
  const [customValText, setCustomValText] = useState(formatHex(inputCode));

  const grouped = useMemo(() => getInputsByCategory(), []);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === '__custom__') {
      setUseCustomHex(true);
      return;
    }
    setUseCustomHex(false);
    const code = Number.parseInt(val, 10);
    const opt = getInputOption(code);
    onChange({
      vcpCode: opt.vcpCode ?? DEFAULT_VCP_INPUT_CODE,
      inputCode: code,
      label: opt.label,
    });
  };

  const applyCustom = (vcpRaw: string, valRaw: string) => {
    const parsedVcp = parseHexInput(vcpRaw);
    const parsedVal = parseHexInput(valRaw);
    if (parsedVcp !== null && parsedVal !== null) {
      const opt = getInputOption(parsedVal);
      onChange({
        vcpCode: parsedVcp,
        inputCode: parsedVal,
        label: opt.label,
      });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <select
        className="select"
        value={useCustomHex ? '__custom__' : String(inputCode)}
        onChange={handleSelectChange}
      >
        {supportedInputs.length > 0 && (
          <optgroup label="Detected on Monitor (VCP 0x60)">
            {supportedInputs.map((code) => {
              const opt = getInputOption(code);
              return (
                <option key={`det-${code}`} value={String(code)}>
                  ★ {opt.label} ({opt.hex})
                </option>
              );
            })}
          </optgroup>
        )}

        {INPUT_CATEGORIES.map((category) => (
          <optgroup key={category} label={category}>
            {grouped[category].map((opt) => (
              <option key={`${category}-${opt.code}`} value={String(opt.code)}>
                {opt.label} ({opt.hex})
              </option>
            ))}
          </optgroup>
        ))}
        <option value="__custom__">⚙ Custom VCP / Hex Code…</option>
      </select>

      {useCustomHex && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <input
            className="input"
            value={customVcpText}
            onChange={(e) => {
              setCustomVcpText(e.target.value);
              applyCustom(e.target.value, customValText);
            }}
            placeholder="VCP e.g. 0x60"
            title="VCP Code (usually 0x60)"
          />
          <input
            className="input"
            value={customValText}
            onChange={(e) => {
              setCustomValText(e.target.value);
              applyCustom(customVcpText, e.target.value);
            }}
            placeholder="Value e.g. 0x1B"
            title="Input value in hex (e.g. 0x1B or 0xD0)"
          />
        </div>
      )}
    </div>
  );
};
