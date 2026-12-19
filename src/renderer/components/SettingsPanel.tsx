import React, { useState } from 'react';
import { ArrowDownToLine, Bell, Download, ExternalLink, RefreshCw, RotateCw, Upload } from 'lucide-react';
import { AppRuntimeInfo } from '../../shared/ipc';
import { AppConfig, UpdateState } from '../../shared/types';
import { describeUpdateError, formatBytes } from '../../shared/update';

interface SettingsPanelProps {
  config: AppConfig;
  appInfo: AppRuntimeInfo;
  updateState: UpdateState;
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onTestOsd: () => Promise<void>;
  onCheckForUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onOpenReleasePage: () => Promise<void>;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  config,
  appInfo,
  updateState,
  onSaveConfig,
  onTestOsd,
  onCheckForUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onOpenReleasePage,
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

  const editionLabel = appInfo.edition === 'tauri' ? 'Tauri' : 'Electron';
  const checkedAtLabel = updateState.checkedAt
    ? new Date(updateState.checkedAt).toLocaleString()
    : null;

  const updateSummary = (() => {
    switch (updateState.status) {
      case 'checking':
        return 'Checking GitHub Releases for a newer version…';
      case 'up-to-date':
        return `You are running the latest version (v${appInfo.version}).`;
      case 'available':
        return `Version v${updateState.latestVersion} is available.${
          updateState.assetName ? ` Package: ${updateState.assetName}` : ''
        }`;
      case 'downloading':
        return `Downloading v${updateState.latestVersion}… ${updateState.progress ?? 0}%${
          updateState.totalBytes > 0
            ? ` (${formatBytes(updateState.downloadedBytes)} / ${formatBytes(updateState.totalBytes)})`
            : ''
        }`;
      case 'downloaded':
        return `Version v${updateState.latestVersion} is downloaded and ready to install.`;
      case 'installing':
        return `Installing v${updateState.latestVersion} and restarting…`;
      case 'error':
        return describeUpdateError(updateState) ?? 'Update check failed: Unknown error';
      default:
        return 'Click "Check for Updates" to check GitHub Releases.';
    }
  })();

  // A failed download or install keeps the update on offer, so the error is shown next to
  // the summary and the action button turns into a retry.
  const offerError =
    updateState.status === 'available' || updateState.status === 'downloaded'
      ? describeUpdateError(updateState)
      : null;

  return (
    <div className="card-grid">
      <div className="card">
        <div className="card-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Software Updates</div>
            <div className="row-sub">
              Current version: <strong>v{appInfo.version}</strong> ({editionLabel} edition)
              {checkedAtLabel ? ` · Last checked ${checkedAtLabel}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void onCheckForUpdates()}
              disabled={
                updateState.status === 'checking' ||
                updateState.status === 'downloading' ||
                updateState.status === 'installing'
              }
            >
              <RefreshCw
                size={13}
                className={updateState.status === 'checking' ? 'spin' : ''}
              />
              {updateState.status === 'checking' ? 'Checking…' : 'Check for Updates'}
            </button>
            {updateState.status === 'available' && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void onDownloadUpdate()}
              >
                <ArrowDownToLine size={13} />
                {!updateState.downloadUrl
                  ? 'Open Release'
                  : updateState.errorPhase === 'download'
                    ? 'Retry Download'
                    : 'Download Update'}
              </button>
            )}
            {updateState.status === 'downloaded' && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void onInstallUpdate()}
              >
                <RotateCw size={13} />
                {updateState.errorPhase === 'install' ? 'Retry Install' : 'Install & Restart'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void onOpenReleasePage()}
            >
              <ExternalLink size={13} /> Releases
            </button>
          </div>
        </div>

        <div
          className={`banner ${
            updateState.status === 'error' ? 'banner-error' : 'banner-info'
          }`}
          style={{ marginBottom: 12 }}
        >
          {updateSummary}
        </div>

        {offerError && (
          <div className="banner banner-error" style={{ marginBottom: 12 }}>
            {offerError}
          </div>
        )}

        {updateState.status === 'downloading' && (
          <div className="update-progress-track" style={{ marginBottom: 12 }}>
            <div
              className="update-progress-fill"
              style={{ width: `${updateState.progress ?? 0}%` }}
            />
          </div>
        )}

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 600 }}>Check for updates automatically</div>
            <div className="row-sub">
              Periodically checks GitHub Releases in the background on startup and every 6 hours.
            </div>
          </div>
          <input
            type="checkbox"
            checked={config.autoCheckUpdates}
            onChange={(e) => void onSaveConfig({ ...config, autoCheckUpdates: e.target.checked })}
          />
        </div>
      </div>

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
