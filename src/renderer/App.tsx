import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, ExternalLink, RefreshCw, RotateCw, X } from 'lucide-react';
import { AppRuntimeInfo } from '../shared/ipc';
import { AppConfig, BuiltinDisplayInfo, HotkeyStatus, MonitorInfo, UpdateState } from '../shared/types';
import { createInitialUpdateState, describeUpdateError, formatBytes } from '../shared/update';
import { CycleManager } from './components/CycleManager';
import { BuiltinDisplayCard } from './components/BuiltinDisplayCard';
import { HotkeyManager } from './components/HotkeyManager';
import { InputCatalogView } from './components/InputCatalogView';
import { MonitorCard } from './components/MonitorCard';
import { SceneManager } from './components/SceneManager';
import { SettingsPanel } from './components/SettingsPanel';
import { NavTab, Sidebar } from './components/Sidebar';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('monitors');
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [builtinDisplays, setBuiltinDisplays] = useState<BuiltinDisplayInfo[]>([]);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [statuses, setStatuses] = useState<HotkeyStatus[]>([]);
  const [appInfo, setAppInfo] = useState<AppRuntimeInfo>({
    version: '1.0.0',
    platform: 'win32',
    edition: 'electron',
    isPackaged: false,
    mockMode: false,
  });
  const [updateState, setUpdateState] = useState<UpdateState>(() => createInitialUpdateState('1.0.0'));
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const loadInitial = useCallback(async () => {
    if (!window.api) {
      setLoadError('Preload bridge (window.api) failed to initialize.');
      return;
    }
    try {
      const [mons, builtin, cfg, sts, info, upd] = await Promise.all([
        window.api.getMonitors(),
        window.api.getBuiltinDisplays(),
        window.api.getConfig(),
        window.api.getHotkeyStatuses(),
        window.api.getAppInfo(),
        window.api.getUpdateState(),
      ]);
      setMonitors(mons);
      setBuiltinDisplays(builtin);
      setConfig(cfg);
      setStatuses(sts);
      setAppInfo(info);
      setUpdateState(upd);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadInitial();
    if (!window.api) return;
    const offMons = window.api.onMonitorsUpdated(setMonitors);
    const offBuiltin = window.api.onBuiltinDisplaysUpdated(setBuiltinDisplays);
    const offCfg = window.api.onConfigUpdated(setConfig);
    const offSt = window.api.onHotkeyStatusesUpdated(setStatuses);
    const offUpd = window.api.onUpdateStateUpdated(setUpdateState);
    return () => {
      offMons();
      offBuiltin();
      offCfg();
      offSt();
      offUpd();
    };
  }, [loadInitial]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const [next, builtin] = await Promise.all([
        window.api.refreshMonitors(),
        window.api.getBuiltinDisplays(),
      ]);
      setMonitors(next);
      setBuiltinDisplays(builtin);
      setNotice({ type: 'info', text: `Detected ${next.length} monitor(s).` });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveConfig = async (next: AppConfig) => {
    const res = await window.api.saveConfig(next);
    setConfig(res.config);
    setStatuses(res.hotkeyStatuses);
  };

  const handleSwitchInput = async (
    monitorId: string,
    inputCode: number,
    vcpCode?: number,
    label?: string,
  ) => {
    const res = await window.api.switchInput(monitorId, inputCode, vcpCode, label);
    if (res.ok) {
      setNotice({ type: 'info', text: `Switched ${res.monitorName} to ${res.inputLabel}.` });
    } else {
      setNotice({
        type: 'error',
        text: `Failed to switch ${res.monitorName}: ${res.error ?? 'Unknown DDC/CI error'}`,
      });
    }
  };

  const handleSetBrightness = async (monitorId: string, percent: number) => {
    const result = await window.api.setBrightness(monitorId, percent);
    setNotice({
      type: result.ok ? 'info' : 'error',
      text: result.ok
        ? `Set ${result.monitorName} brightness to ${result.percent}%.`
        : `Could not set ${result.monitorName} brightness: ${result.error ?? 'Unknown error'}`,
    });
  };

  const handleSetBuiltinBrightness = async (displayId: string, percent: number) => {
    const result = await window.api.setBuiltinBrightness(displayId, percent);
    setNotice({
      type: result.ok ? 'info' : 'error',
      text: result.ok
        ? `Set ${result.monitorName} brightness to ${result.percent}%.`
        : `Could not set ${result.monitorName} brightness: ${result.error ?? 'Unknown error'}`,
    });
  };

  const handleCheckForUpdates = async () => {
    setDismissedVersion(null);
    const next = await window.api.checkForUpdates();
    setUpdateState(next);
  };

  const handleDownloadUpdate = async () => {
    const next = await window.api.downloadUpdate();
    setUpdateState(next);
  };

  const handleInstallUpdate = async () => {
    const res = await window.api.installUpdate();
    if (!res.ok) {
      setNotice({
        type: 'error',
        text: `Failed to install update: ${res.error ?? 'Unknown error'}`,
      });
    }
  };

  const handleOpenReleasePage = async () => {
    await window.api.openReleasePage();
  };

  const hasAvailableUpdate =
    updateState.status === 'available' ||
    updateState.status === 'downloading' ||
    updateState.status === 'downloaded' ||
    updateState.status === 'installing';

  const showUpdateBanner =
    hasAvailableUpdate &&
    (updateState.status !== 'available' || dismissedVersion !== updateState.latestVersion);

  // Failed downloads and installs keep the update on offer; say what went wrong in the banner.
  const updateOfferError =
    (updateState.status === 'available' && updateState.errorPhase === 'download') ||
    (updateState.status === 'downloaded' && updateState.errorPhase === 'install') ||
    (updateState.status === 'available' && updateState.errorPhase === 'install')
      ? describeUpdateError(updateState)
      : null;

  const handleRenameMonitor = async (monitorId: string, newName: string) => {
    if (!config) return;
    const aliases = { ...config.monitorAliases };
    if (newName) aliases[monitorId] = newName;
    else delete aliases[monitorId];
    await handleSaveConfig({ ...config, monitorAliases: aliases });
  };

  if (loadError) {
    return (
      <div style={{ padding: 36, color: '#fca5a5' }}>
        Failed to initialize ScreenCHHIAT: {loadError}
      </div>
    );
  }

  if (!config) {
    return (
      <div style={{ padding: 36, color: '#94a3b8' }}>
        Loading ScreenCHHIAT…
      </div>
    );
  }

  const pageMeta: Record<NavTab, { title: string; desc: string }> = {
    monitors: {
      title: 'Connected Displays',
      desc: 'Adjust built-in and external display brightness, and select DDC/CI monitor inputs.',
    },
    hotkeys: {
      title: 'Per-Input Global Hotkeys',
      desc: 'Jump directly to HDMI, DisplayPort, USB-C, or custom vendor VCP codes from anywhere.',
    },
    automation: {
      title: 'Cycle Groups & Multi-Monitor Scenes',
      desc: 'Toggle between inputs with one shortcut, or switch your entire desk setup in one keypress.',
    },
    catalog: {
      title: 'Input Source & Vendor Reference',
      desc: 'Full BetterDisplay-style MCCS VCP 0x60 catalog with Dell, LG, Samsung, ASUS, and BenQ quirks.',
    },
    settings: {
      title: 'App Settings',
      desc: 'Configure launch at OS startup, OSD toast feedback, DDC/CI retries, and config backups.',
    },
  };

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        monitorCount={monitors.length}
        hotkeyCount={config.hotkeys.length}
        automationCount={config.cycles.length + config.scenes.length}
        version={appInfo.version}
        platform={appInfo.platform}
        mockMode={appInfo.mockMode}
        updateAvailableVersion={hasAvailableUpdate ? updateState.latestVersion : null}
      />

      <main className="main-content">
        <header className="page-header">
          <div>
            <h1 className="page-title">{pageMeta[activeTab].title}</h1>
            <p className="page-desc">{pageMeta[activeTab].desc}</p>
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            {refreshing ? 'Scanning…' : 'Refresh Monitors'}
          </button>
        </header>

        {showUpdateBanner && (
          <div className="update-banner">
            <div className="update-banner-main">
              <div className="update-banner-text">
                <strong>
                  {updateState.status === 'downloaded'
                    ? `ScreenCHHIAT v${updateState.latestVersion} is ready to install`
                    : updateState.status === 'downloading'
                      ? `Downloading ScreenCHHIAT v${updateState.latestVersion}…`
                      : updateState.status === 'installing'
                        ? `Installing ScreenCHHIAT v${updateState.latestVersion}…`
                        : `ScreenCHHIAT v${updateState.latestVersion} is available`}
                </strong>
                <span className="row-sub">
                  {updateState.status === 'downloading'
                    ? `${updateState.progress ?? 0}%${
                        updateState.totalBytes > 0
                          ? ` (${formatBytes(updateState.downloadedBytes)} / ${formatBytes(updateState.totalBytes)})`
                          : ''
                      }`
                    : (updateOfferError ?? `Current version: v${appInfo.version}`)}
                </span>
              </div>
              <div className="update-banner-actions">
                {updateState.status === 'available' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void handleDownloadUpdate()}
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
                    onClick={() => void handleInstallUpdate()}
                  >
                    <RotateCw size={13} />
                    {updateState.errorPhase === 'install' ? 'Retry Install' : 'Install & Restart'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleOpenReleasePage()}
                >
                  <ExternalLink size={13} /> Notes
                </button>
                {updateState.status === 'available' && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-label="Dismiss update banner"
                    onClick={() => setDismissedVersion(updateState.latestVersion)}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
            {updateState.status === 'downloading' && (
              <div className="update-progress-track">
                <div
                  className="update-progress-fill"
                  style={{ width: `${updateState.progress ?? 0}%` }}
                />
              </div>
            )}
          </div>
        )}

        {notice && (
          <div className={`banner ${notice.type === 'error' ? 'banner-error' : 'banner-info'}`}>
            {notice.text}
          </div>
        )}

        {activeTab === 'monitors' && (
          <div className="card-grid">
            {builtinDisplays.map((display) => (
              <BuiltinDisplayCard
                key={display.id}
                display={display}
                onSetBrightness={handleSetBuiltinBrightness}
              />
            ))}
            {builtinDisplays.length === 0 && (
              <div className="card">
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Built-in Brightness Unavailable</div>
                <div className="row-sub">
                  No built-in display brightness API was detected. External displays may still support brightness through DDC/CI.
                </div>
              </div>
            )}
            {monitors.length === 0 ? (
              <div className="card">
                <div style={{ fontWeight: 700, marginBottom: 6 }}>No DDC/CI Monitors Found</div>
                <div className="row-sub">
                  {appInfo.platform === 'linux'
                    ? 'Install ddcutil, make sure your user can access the monitor I2C device, and enable DDC/CI in the monitor OSD.'
                    : 'Make sure DDC/CI is enabled in your monitor OSD and that it is connected over DisplayPort, HDMI, or USB-C Alt-Mode.'}
                </div>
              </div>
            ) : (
              monitors.map((mon) => (
                <MonitorCard
                  key={mon.id}
                  monitor={mon}
                  favoriteInputs={config.favoriteInputs}
                  onSetBrightness={handleSetBrightness}
                  onSwitchInput={handleSwitchInput}
                  onRenameMonitor={handleRenameMonitor}
                />
              ))
            )}
          </div>
        )}

        {activeTab === 'hotkeys' && (
          <HotkeyManager
            config={config}
            monitors={monitors}
            statuses={statuses}
            onSaveConfig={handleSaveConfig}
            onTestSwitch={(mId, inp, vcp, lbl) => handleSwitchInput(mId, inp, vcp, lbl)}
          />
        )}

        {activeTab === 'automation' && (
          <>
            <CycleManager
              config={config}
              monitors={monitors}
              statuses={statuses}
              onSaveConfig={handleSaveConfig}
              onTriggerCycle={async (id) => {
                await window.api.triggerCycle(id);
              }}
            />
            <SceneManager
              config={config}
              monitors={monitors}
              statuses={statuses}
              onSaveConfig={handleSaveConfig}
              onTriggerScene={async (id) => {
                await window.api.triggerScene(id);
              }}
            />
          </>
        )}

        {activeTab === 'catalog' && <InputCatalogView />}

        {activeTab === 'settings' && (
          <SettingsPanel
            config={config}
            appInfo={appInfo}
            updateState={updateState}
            onSaveConfig={handleSaveConfig}
            onTestOsd={() => window.api.testOsd()}
            onCheckForUpdates={handleCheckForUpdates}
            onDownloadUpdate={handleDownloadUpdate}
            onInstallUpdate={handleInstallUpdate}
            onOpenReleasePage={handleOpenReleasePage}
          />
        )}
      </main>
    </div>
  );
};
