import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_VCP_INPUT_CODE, formatHex } from '../../shared/inputs';
import {
  AppConfig,
  CycleGroup,
  CycleStep,
  HotkeyStatus,
  MonitorInfo,
} from '../../shared/types';
import { HotkeyRecorder } from './HotkeyRecorder';
import { InputPicker } from './InputPicker';

interface CycleManagerProps {
  config: AppConfig;
  monitors: MonitorInfo[];
  statuses: HotkeyStatus[];
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onTriggerCycle: (cycleId: string) => Promise<void>;
}

export const CycleManager: React.FC<CycleManagerProps> = ({
  config,
  monitors,
  statuses,
  onSaveConfig,
  onTriggerCycle,
}) => {
  const firstMon = monitors[0]?.id ?? '';
  const [name, setName] = useState('Mac / PC Toggle');
  const [monitorId, setMonitorId] = useState(firstMon);
  const [accelerator, setAccelerator] = useState('');
  const [steps, setSteps] = useState<CycleStep[]>([
    { vcpCode: DEFAULT_VCP_INPUT_CODE, inputCode: 0x0f, label: 'DisplayPort 1' },
    { vcpCode: DEFAULT_VCP_INPUT_CODE, inputCode: 0x11, label: 'HDMI 1' },
  ]);
  const [pendingStep, setPendingStep] = useState({
    vcpCode: DEFAULT_VCP_INPUT_CODE,
    inputCode: 0x1b,
    label: 'USB-C (Standard / Dell / BenQ / Lenovo / HP)',
  });

  const effectiveMonId = monitorId || firstMon;
  const selectedMonitor = monitors.find((m) => m.id === effectiveMonId);
  const statusMap = new Map(statuses.map((s) => [s.id, s]));

  const addStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        vcpCode: pendingStep.vcpCode,
        inputCode: pendingStep.inputCode,
        label: pendingStep.label,
      },
    ]);
  };

  const removeStep = (index: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCreateCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveMonId || !accelerator.trim() || steps.length < 2) return;

    const cycle: CycleGroup = {
      id: `cycle-${Date.now()}`,
      name: name.trim() || 'Input Cycle',
      monitorId: effectiveMonId,
      accelerator: accelerator.trim(),
      steps: [...steps],
      enabled: true,
    };

    await onSaveConfig({
      ...config,
      cycles: [...config.cycles, cycle],
    });
    setAccelerator('');
  };

  const deleteCycle = async (id: string) => {
    await onSaveConfig({
      ...config,
      cycles: config.cycles.filter((c) => c.id !== id),
    });
  };

  return (
    <div className="card-grid">
      <form className="card" onSubmit={(e) => void handleCreateCycle(e)}>
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Create Cycle / Toggle Hotkey</div>
            <div className="row-sub">
              Press one shortcut repeatedly to bounce between 2 or more inputs on a monitor.
            </div>
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>Cycle Name</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Mac <-> Gaming PC"
            />
          </div>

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
            <label>Global Shortcut</label>
            <HotkeyRecorder value={accelerator} onChange={setAccelerator} />
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8' }}>
            Cycle Sequence ({steps.length} steps)
          </label>
          <div className="step-chip-list">
            {steps.map((s, idx) => (
              <span className="step-chip" key={`${s.inputCode}-${idx}`}>
                <span>
                  {idx + 1}. {s.label} ({formatHex(s.inputCode)})
                </span>
                <button type="button" onClick={() => removeStep(idx)} title="Remove step">
                  ×
                </button>
              </span>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 260px' }}>
              <InputPicker
                supportedInputs={selectedMonitor?.supportedInputs}
                vcpCode={pendingStep.vcpCode}
                inputCode={pendingStep.inputCode}
                onChange={setPendingStep}
              />
            </div>
            <button type="button" className="btn" onClick={addStep}>
              <Plus size={14} /> Add Step
            </button>
          </div>
        </div>

        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!effectiveMonId || !accelerator.trim() || steps.length < 2}
          >
            <Plus size={15} /> Create Cycle Hotkey
          </button>
        </div>
      </form>

      <div className="card">
        <div className="card-header">
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            Active Cycle Groups ({config.cycles.length})
          </div>
        </div>

        {config.cycles.length === 0 ? (
          <div className="muted">No cycle groups yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {config.cycles.map((c) => {
              const st = statusMap.get(c.id);
              const monName = monitors.find((m) => m.id === c.monitorId)?.name ?? c.monitorId;
              return (
                <div className="row-item" key={c.id}>
                  <div className="row-meta">
                    <div className="row-title">
                      <span className="kbd">{c.accelerator}</span>
                      <span>{c.name}</span>
                      {st && (
                        st.registered ? (
                          <span className="pill pill-success">
                            <CheckCircle2 size={11} /> Active
                          </span>
                        ) : (
                          <span className="pill pill-danger" title={st.error}>
                            <AlertTriangle size={11} /> {st.error}
                          </span>
                        )
                      )}
                    </div>
                    <div className="row-sub">
                      {monName}: {c.steps.map((s) => `${s.label} (${formatHex(s.inputCode)})`).join(' → ')}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void onTriggerCycle(c.id)}
                      title="Test cycle next"
                    >
                      <Play size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void deleteCycle(c.id)}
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
