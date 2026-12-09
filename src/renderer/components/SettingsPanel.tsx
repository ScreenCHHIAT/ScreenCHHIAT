import React, { useState } from 'react';
import { Bell, Download, Upload } from 'lucide-react';
import { AppConfig } from '../../shared/types';

interface SettingsPanelProps {
  config: AppConfig;
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onTestOsd: () => Promise<void>;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  config,
  onSaveConfig,
  onTestOsd,
}) => {
  const [importText, setImportText] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const handleExport = async () => {
    const json = await window.api.exportConfig();
    setImportText(json);
    try {
      await navigator.clipboard.writeText(json);
      setImportStatus('Configuration JSON copied to clipboard and loaded below.');
    } catch {
      setImportStatus('Configuration JSON loaded below.');
    }
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    const res = await window.api.importConfig(importText);
    if (res.ok) {
      setImportStatus('Configuration imported and applied successfully.');
    } else {
      setImportStatus(`Import failed: ${res.error}`);
    }
  };

  return (
    <div className="card-grid">
      <div className="card">
        <div className="card-header">
          <div style={{ fontWeight: 700, fontSize: 15 }}>Startup & Behavior</div>
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 600 }}>Launch automatically at OS login</div>
            <div className="row-sub">
              Enabled by default on macOS and Windows so your input hotkeys work immediately after boot.
            </div>
          </div>
          <input
            type="checkbox"
            checked={config.launchAtStartup}
            onChange={(e) => void onSaveConfig({ ...config, launchAtStartup: e.target.checked })}
          />
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 600 }}>Start minimized to Menu Bar / System Tray</div>
            <div className="row-sub">
              Keeps the utility quiet in the background on startup; click the tray icon anytime to open settings.
            </div>
          </div>
          <input
            type="checkbox"
            checked={config.startMinimized}
            onChange={(e) => void onSaveConfig({ ...config, startMinimized: e.target.checked })}
          />
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 600 }}>Show On-Screen OSD Toast on input switch</div>
            <div className="row-sub">
              Displays a click-through floating pill confirming the target monitor and input source.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button type="button" className="btn btn-sm" onClick={() => void onTestOsd()}>
              <Bell size={13} /> Test OSD
            </button>
            <input
              type="checkbox"
              checked={config.showOsd}
              onChange={(e) => void onSaveConfig({ ...config, showOsd: e.target.checked })}
            />
          </div>
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 600 }}>OSD Display Duration ({config.osdDurationMs} ms)</div>
            <div className="row-sub">How long the toast stays visible after switching inputs.</div>
          </div>
          <input
            type="range"
            min={800}
            max={5000}
            step={200}
            value={config.osdDurationMs}
            onChange={(e) =>
              void onSaveConfig({ ...config, osdDurationMs: Number.parseInt(e.target.value, 10) })
            }
          />
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 600 }}>DDC/CI Retry Count & Delay</div>
            <div className="row-sub">
              Helps with monitors that wake up slowly or drop initial I2C packets.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select
              className="select"
              style={{ width: 96 }}
              value={config.ddcRetries}
              onChange={(e) =>
                void onSaveConfig({ ...config, ddcRetries: Number.parseInt(e.target.value, 10) })
              }
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'try' : 'tries'}
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 110 }}
              value={config.ddcRetryDelayMs}
              onChange={(e) =>
                void onSaveConfig({
                  ...config,
                  ddcRetryDelayMs: Number.parseInt(e.target.value, 10),
                })
              }
            >
              {[80, 120, 150, 250, 400].map((ms) => (
                <option key={ms} value={ms}>
                  {ms} ms
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Backup & Restore Configuration</div>
            <div className="row-sub">Export or import your hotkeys, cycles, and scenes as JSON.</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={() => void handleExport()}>
              <Download size={13} /> Export JSON
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void handleImport()}>
              <Upload size={13} /> Import JSON
            </button>
          </div>
        </div>

        {importStatus && <div className="banner banner-info">{importStatus}</div>}

        <textarea
          className="textarea"
          rows={8}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder="Click Export JSON to view your config, or paste JSON here to import…"
          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
        />
      </div>
    </div>
  );
};
