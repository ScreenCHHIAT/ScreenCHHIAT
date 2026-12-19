import React from 'react';
import { Keyboard, Layers, ListFilter, Monitor, Repeat, Settings } from 'lucide-react';

export type NavTab = 'monitors' | 'hotkeys' | 'automation' | 'catalog' | 'settings';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  monitorCount: number;
  hotkeyCount: number;
  automationCount: number;
  version: string;
  platform: string;
  mockMode: boolean;
  updateAvailableVersion?: string | null;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  monitorCount,
  hotkeyCount,
  automationCount,
  version,
  platform,
  mockMode,
  updateAvailableVersion,
}) => {
  const items: { id: NavTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'monitors', label: 'Monitors', icon: <Monitor size={17} />, badge: monitorCount },
    { id: 'hotkeys', label: 'Input Hotkeys', icon: <Keyboard size={17} />, badge: hotkeyCount },
    { id: 'automation', label: 'Cycles & Scenes', icon: <Repeat size={17} />, badge: automationCount },
    { id: 'catalog', label: 'Input Catalog', icon: <ListFilter size={17} /> },
    { id: 'settings', label: 'Settings', icon: <Settings size={17} /> },
  ];
  const platformName = platform === 'darwin'
    ? 'macOS'
    : platform === 'win32'
      ? 'Windows'
      : platform === 'linux'
        ? 'Linux'
        : platform;

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-icon">
          <Layers size={18} />
        </div>
        <div>
          <div className="brand-title">ScreenCHHIAT</div>
          <div className="brand-sub">Screen Cross-platform Hotkey Hub Input Action Toggle</div>
        </div>
      </div>

      <nav className="nav-list">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => onSelectTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {typeof item.badge === 'number' && <span className="nav-badge">{item.badge}</span>}
            {item.id === 'settings' && updateAvailableVersion && (
              <span className="nav-update-dot" title={`Update v${updateAvailableVersion} available`} />
            )}
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-version-row">
          <span>
            <strong>v{version}</strong> · {platformName}
          </span>
          {updateAvailableVersion && (
            <button
              type="button"
              className="update-pill"
              onClick={() => onSelectTab('settings')}
              title={`Version v${updateAvailableVersion} is available`}
            >
              v{updateAvailableVersion}
            </button>
          )}
        </div>
        <div className="muted">
          {mockMode ? 'Demo DDC Mode (MOCK_DDC=1)' : 'Native DDC/CI Active'}
        </div>
      </div>
    </aside>
  );
};
