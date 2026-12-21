import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_VCP_INPUT_CODE, formatHex } from '../../shared/inputs';
import {
  AppConfig,
  HotkeyStatus,
  MonitorInfo,
  ScenePreset,
  SceneTarget,
} from '../../shared/types';
import { HotkeyRecorder } from './HotkeyRecorder';
import { InputPicker } from './InputPicker';

interface SceneManagerProps {
  config: AppConfig;
  monitors: MonitorInfo[];
  statuses: HotkeyStatus[];
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onTriggerScene: (sceneId: string) => Promise<void>;
}

export const SceneManager: React.FC<SceneManagerProps> = ({
  config,
  monitors,
  statuses,
  onSaveConfig,
  onTriggerScene,
}) => {
  const [name, setName] = useState('Work Mode (All Monitors)');
  const [accelerator, setAccelerator] = useState('');
  const [draftTargets, setDraftTargets] = useState<Record<string, SceneTarget>>(() => {
    const initial: Record<string, SceneTarget> = {};
    for (const m of monitors) {
      initial[m.id] = {
        monitorId: m.id,
        vcpCode: DEFAULT_VCP_INPUT_CODE,
        inputCode: m.supportedInputs[0] ?? 0x0f,
        inputLabel: 'DisplayPort 1',
      };
    }
    return initial;
  });

  const statusMap = new Map(statuses.map((s) => [s.id, s]));

  const handleToggleMonitorTarget = (mon: MonitorInfo, included: boolean) => {
    setDraftTargets((prev) => {
      const next = { ...prev };
      if (!included) {
        delete next[mon.id];
      } else {
        next[mon.id] = {
          monitorId: mon.id,
          vcpCode: DEFAULT_VCP_INPUT_CODE,
          inputCode: mon.supportedInputs[0] ?? 0x0f,
          inputLabel: 'DisplayPort 1',
        };
      }
      return next;
    });
  };

  const handleTargetInputChange = (
    monId: string,
    sel: { vcpCode: number; inputCode: number; label: string },
  ) => {
    setDraftTargets((prev) => ({
      ...prev,
      [monId]: {
        monitorId: monId,
        vcpCode: sel.vcpCode,
        inputCode: sel.inputCode,
        inputLabel: sel.label,
      },
    }));
  };

  const handleCreateScene = async (e: React.FormEvent) => {
    e.preventDefault();
    const targets = Object.values(draftTargets);
    if (!accelerator.trim() || targets.length === 0) return;

    const scene: ScenePreset = {
      id: `scene-${Date.now()}`,
      name: name.trim() || 'Desk Scene',
      accelerator: accelerator.trim(),
      targets,
      enabled: true,
    };

    await onSaveConfig({
      ...config,
      scenes: [...config.scenes, scene],
    });
    setAccelerator('');
  };

  const deleteScene = async (id: string) => {
    await onSaveConfig({
      ...config,
      scenes: config.scenes.filter((s) => s.id !== id),
    });
  };

  return (
    <div className="card-grid" style={{ marginTop: 18 }}>
      <form className="card" onSubmit={(e) => void handleCreateScene(e)}>
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Create Multi-Monitor Scene Preset</div>
            <div className="row-sub">
              Switch multiple monitors at once with a single keyboard shortcut (e.g. All Work / All Gaming).
            </div>
          </div>
        </div>

        <div className="form-grid" style={{ marginBottom: 14 }}>
          <div className="field">
            <label>Scene Name</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Gaming Setup"
            />
          </div>
          <div className="field">
            <label>Global Shortcut</label>
            <HotkeyRecorder value={accelerator} onChange={setAccelerator} />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {monitors.map((mon) => {
            const target = draftTargets[mon.id];
            const included = Boolean(target);
            return (
              <div className="row-item" key={mon.id} style={{ alignItems: 'flex-start' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', paddingTop: 6 }}>
                  <input
                    type="checkbox"
                    checked={included}
                    onChange={(e) => handleToggleMonitorTarget(mon, e.target.checked)}
                  />
                  <span style={{ fontWeight: 600 }}>{mon.name}</span>
                </label>

                {included && target && (
                  <div style={{ flex: '1 1 220px', maxWidth: 320, minWidth: 0 }}>
                    <InputPicker
                      supportedInputs={mon.supportedInputs}
                      vcpCode={target.vcpCode}
                      inputCode={target.inputCode}
                      onChange={(sel) => handleTargetInputChange(mon.id, sel)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!accelerator.trim() || Object.keys(draftTargets).length === 0}
          >
            <Plus size={15} /> Create Scene Preset
          </button>
        </div>
      </form>

      <div className="card">
        <div className="card-header">
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            Multi-Monitor Scenes ({config.scenes.length})
          </div>
        </div>

        {config.scenes.length === 0 ? (
          <div className="muted">No scenes yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {config.scenes.map((scene) => {
              const st = statusMap.get(scene.id);
              return (
                <div className="row-item" key={scene.id}>
                  <div className="row-meta">
                    <div className="row-title">
                      <span className="kbd">{scene.accelerator}</span>
                      <span>{scene.name}</span>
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
                      {scene.targets
                        .map((t) => {
                          const monName = monitors.find((m) => m.id === t.monitorId)?.name ?? t.monitorId;
                          return `${monName} → ${t.inputLabel} (${formatHex(t.inputCode)})`;
                        })
                        .join(' · ')}
                    </div>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void onTriggerScene(scene.id)}
                      title="Run scene now"
                    >
                      <Play size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void deleteScene(scene.id)}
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
