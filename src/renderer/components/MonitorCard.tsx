import React, { useEffect, useState } from 'react';
import { Check, Edit3, Monitor as MonitorIcon, Send } from 'lucide-react';
import { DEFAULT_VCP_INPUT_CODE, formatHex, getInputOption } from '../../shared/inputs';
import { MonitorInfo } from '../../shared/types';
import { InputPicker } from './InputPicker';

interface MonitorCardProps {
  monitor: MonitorInfo;
  favoriteInputs: number[];
  onSwitchInput: (monitorId: string, inputCode: number, vcpCode?: number, label?: string) => Promise<void>;
  onSetBrightness: (monitorId: string, percent: number) => Promise<void>;
  onRenameMonitor: (monitorId: string, newName: string) => Promise<void>;
}

export const MonitorCard: React.FC<MonitorCardProps> = ({
  monitor,
  favoriteInputs,
  onSetBrightness,
  onSwitchInput,
  onRenameMonitor,
}) => {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(monitor.name);
  const [brightnessDraft, setBrightnessDraft] = useState<number | null>(null);
  const [pickerState, setPickerState] = useState<{
    vcpCode: number;
    inputCode: number;
    label: string;
  }>({
    vcpCode: DEFAULT_VCP_INPUT_CODE,
    inputCode: monitor.supportedInputs[0] ?? 0x0f,
    label: getInputOption(monitor.supportedInputs[0] ?? 0x0f).label,
  });

  const quickCodes = Array.from(
    new Set([
      ...(monitor.supportedInputs || []),
      ...(monitor.supportedInputs.length === 0 ? favoriteInputs : []),
      ...(monitor.currentInput !== null ? [monitor.currentInput] : []),
    ]),
  );

  const currentOpt = monitor.currentInput !== null ? getInputOption(monitor.currentInput) : null;
  const brightnessPercent = monitor.brightness && monitor.brightness.max > 0
    ? Math.round((monitor.brightness.current / monitor.brightness.max) * 100)
    : null;
  const brightnessValue = brightnessDraft ?? brightnessPercent;
  const savedBrightness = monitor.savedBrightness;

  useEffect(() => {
    setBrightnessDraft(null);
  }, [monitor.id, monitor.brightness?.current, monitor.brightness?.max]);

  const saveName = async () => {
    setEditingName(false);
    await onRenameMonitor(monitor.id, draftName.trim());
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="monitor-title-row">
            <MonitorIcon size={18} color="#38bdf8" />
            {editingName ? (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flex: '0 1 300px', minWidth: 0 }}>
                <input
                  className="input"
                  style={{ flex: '1 1 0', minWidth: 0 }}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveName();
                    if (e.key === 'Escape') setEditingName(false);
                  }}
                  autoFocus
                />
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveName()}>
                  <Check size={13} />
                </button>
              </div>
            ) : (
              <>
                <span className="monitor-name">{monitor.name}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setDraftName(monitor.name);
                    setEditingName(true);
                  }}
                  title="Rename monitor alias"
                >
                  <Edit3 size={12} />
                </button>
              </>
            )}

            {monitor.isPrimary && <span className="pill pill-accent">Primary</span>}
            <span className={`pill ${monitor.ddcSupported ? 'pill-success' : 'pill-warning'}`}>
              {monitor.ddcSupported ? 'DDC/CI Ready' : 'DDC/CI Unverified'}
            </span>
          </div>
          <div className="row-sub" style={{ marginTop: 4 }}>
            Device: <code>{monitor.deviceName}</code> · ID: <code>{monitor.id}</code>
          </div>
        </div>

        <div style={{ textAlign: 'right' }}>
          <div className="muted" style={{ fontSize: 11 }}>Current Input</div>
          <div style={{ fontWeight: 700, color: '#7dd3fc' }}>
            {currentOpt ? `${currentOpt.shortLabel} (${formatHex(currentOpt.code)})` : 'Unknown'}
          </div>
        </div>
      </div>

      <div className="input-buttons">
        {quickCodes.map((code) => {
          const opt = getInputOption(code);
          const isCurrent = monitor.currentInput === code;
          return (
            <button
              key={code}
              type="button"
              className={`input-chip ${isCurrent ? 'active' : ''}`}
              onClick={() => void onSwitchInput(monitor.id, code, DEFAULT_VCP_INPUT_CODE, opt.label)}
              title={`Switch ${monitor.name} to ${opt.label} (${opt.hex})`}
            >
              <span>{opt.shortLabel}</span>
              <span className="hex-tag">{opt.hex}</span>
            </button>
          );
        })}
      </div>

      <section className="screen-controls" aria-label={`${monitor.name} screen controls`}>
        <div className="screen-control-heading">
          <strong>Brightness</strong>
          <span>{brightnessPercent === null ? 'Unavailable' : `${brightnessPercent}%`}</span>
        </div>
        {brightnessPercent === null ? (
          <div className="row-sub">
            This display does not report DDC/CI brightness support (VCP 0x10).
          </div>
        ) : (
          <>
            <input
              className="brightness-slider"
              type="range"
              min="0"
              max="100"
              value={brightnessValue ?? 0}
              aria-label={`${monitor.name} brightness`}
              onChange={(event) => setBrightnessDraft(Number(event.currentTarget.value))}
              onPointerUp={(event) => {
                void onSetBrightness(monitor.id, Number(event.currentTarget.value));
                setBrightnessDraft(null);
              }}
              onKeyUp={(event) => {
                if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                  void onSetBrightness(monitor.id, Number(event.currentTarget.value));
                  setBrightnessDraft(null);
                }
              }}
            />
            {savedBrightness !== undefined &&
              Math.abs(savedBrightness - brightnessPercent) > 1 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ marginTop: 8 }}
                  onClick={() => void onSetBrightness(monitor.id, savedBrightness)}
                >
                  Restore saved brightness ({savedBrightness}%)
                </button>
              )}
          </>
        )}
      </section>

      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 280px' }}>
          <InputPicker
            supportedInputs={monitor.supportedInputs}
            vcpCode={pickerState.vcpCode}
            inputCode={pickerState.inputCode}
            onChange={setPickerState}
          />
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() =>
            void onSwitchInput(
              monitor.id,
              pickerState.inputCode,
              pickerState.vcpCode,
              pickerState.label,
            )
          }
        >
          <Send size={14} />
          Switch Input
        </button>
      </div>
    </div>
  );
};
