import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_VCP_INPUT_CODE, formatHex } from '../../shared/inputs';
import { AppConfig, HotkeyBinding, HotkeyStatus, MonitorInfo } from '../../shared/types';
import { HotkeyRecorder } from './HotkeyRecorder';
import { InputPicker } from './InputPicker';

interface HotkeyManagerProps {
  config: AppConfig;
  monitors: MonitorInfo[];
  statuses: HotkeyStatus[];
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onTestSwitch: (monitorId: string, inputCode: number, vcpCode: number, label: string) => Promise<void>;
}

export const HotkeyManager: React.FC<HotkeyManagerProps> = ({
  config,
  monitors,
  statuses,
  onSaveConfig,
  onTestSwitch,
}) => {
  const firstMon = monitors[0]?.id ?? '';
  const [monitorId, setMonitorId] = useState(firstMon);
  const [inputSel, setInputSel] = useState({
    vcpCode: DEFAULT_VCP_INPUT_CODE,
    inputCode: 0x11,
    label: 'HDMI 1',
  });
  const [accelerator, setAccelerator] = useState('');
  const [label, setLabel] = useState('');

  const effectiveMonId = monitorId || firstMon;
  const selectedMonitor = monitors.find((m) => m.id === effectiveMonId);
  const statusMap = new Map(statuses.map((s) => [s.id, s]));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveMonId || !accelerator.trim()) return;

    const binding: HotkeyBinding = {
      id: `hk-${Date.now()}`,
      label: label.trim() || `${selectedMonitor?.name ?? 'Monitor'} → ${inputSel.label}`,
      accelerator: accelerator.trim(),
      monitorId: effectiveMonId,
      vcpCode: inputSel.vcpCode,
      inputCode: inputSel.inputCode,
      inputLabel: inputSel.label,
      enabled: true,
    };

    await onSaveConfig({
      ...config,
      hotkeys: [...config.hotkeys, binding],
    });
    setAccelerator('');
    setLabel('');
  };

  const toggleEnabled = async (id: string) => {
    await onSaveConfig({
      ...config,
      hotkeys: config.hotkeys.map((h) => (h.id === id ? { ...h, enabled: !h.enabled } : h)),
    });
  };

  const removeHotkey = async (id: string) => {
    await onSaveConfig({
      ...config,
      hotkeys: config.hotkeys.filter((h) => h.id !== id),
    });
  };

  return (
    <div className="card-grid">
      <form className="card" onSubmit={(e) => void handleAdd(e)}>
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Add Per-Input Global Hotkey</div>
            <div className="row-sub">Assign any global shortcut to jump straight to a specific input source.</div>
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>Monitor</label>
            <select
              className="select"
              value={effectiveMonId}
              onChange={(e) => setMonitorId(e.target.value)}
            >
              {monitors.length === 0 && <option value="">No monitors detected</option>}
              {monitors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Target Input</label>
            <InputPicker
              supportedInputs={selectedMonitor?.supportedInputs}
              vcpCode={inputSel.vcpCode}
              inputCode={inputSel.inputCode}
              onChange={setInputSel}
            />
          </div>

          <div className="field">
            <label>Global Shortcut</label>
            <HotkeyRecorder value={accelerator} onChange={setAccelerator} />
          </div>

          <div className="field">
            <label>Custom Label (optional)</label>
            <input
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Work MacBook"
            />
          </div>
        </div>

        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!effectiveMonId || !accelerator.trim()}
          >
            <Plus size={15} />
            Add Hotkey
          </button>
        </div>
      </form>

      <div className="card">
        <div className="card-header">
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            Configured Hotkeys ({config.hotkeys.length})
          </div>
        </div>

        {config.hotkeys.length === 0 ? (
          <div className="muted">No per-input hotkeys yet. Create one above!</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {config.hotkeys.map((hk) => {
              const st = statusMap.get(hk.id);
              const monName = monitors.find((m) => m.id === hk.monitorId)?.name ?? hk.monitorId;
              return (
                <div className="row-item" key={hk.id}>
                  <div className="row-meta">
                    <div className="row-title">
                      <span className="kbd">{hk.accelerator}</span>
                      <span>{hk.label}</span>
                      {hk.enabled && st && (
                        st.registered ? (
                          <span className="pill pill-success">
                            <CheckCircle2 size={11} /> Active
                          </span>
                        ) : (
                          <span className="pill pill-danger" title={st.error}>
                            <AlertTriangle size={11} /> {st.error ?? 'Conflict'}
                          </span>
                        )
                      )}
                    </div>
                    <div className="row-sub">
                      {monName} → {hk.inputLabel} (VCP {formatHex(hk.vcpCode)} = {formatHex(hk.inputCode)})
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        void onTestSwitch(hk.monitorId, hk.inputCode, hk.vcpCode, hk.inputLabel)
                      }
                      title="Test switch now"
                    >
                      <Play size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void toggleEnabled(hk.id)}
                    >
                      {hk.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void removeHotkey(hk.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
