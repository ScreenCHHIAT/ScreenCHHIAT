import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getVersion: () => '1.2.1',
    isPackaged: false,
  },
  shell: {
    openExternal: vi.fn(),
    openPath: vi.fn(),
    showItemInFolder: vi.fn(),
  },
}));

import {
  compareVersions,
  createInitialUpdateState,
  describeUpdateError,
  formatBytes,
  GitHubReleaseAsset,
  isNewerVersion,
  isSafeHttpUrl,
  isTrustedDownloadHost,
  isTrustedDownloadUrl,
  isTrustedReleasePageUrl,
  parseSha256Digest,
  selectReleaseAsset,
} from '../src/shared/update';
import { resolveMacAppBundlePath } from '../src/main/updater';

const SAMPLE_RELEASE_ASSETS: GitHubReleaseAsset[] = [
  {
    name: 'ScreenCHHIAT-Electron-1.3.0-arm64.dmg',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-1.3.0-arm64.dmg',
  },
  {
    name: 'ScreenCHHIAT-Electron-1.3.0-arm64.zip',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-1.3.0-arm64.zip',
  },
  {
    name: 'ScreenCHHIAT-Electron-1.3.0-x64.dmg',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-1.3.0-x64.dmg',
  },
  {
    name: 'ScreenCHHIAT-Electron-1.3.0-x64.zip',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-1.3.0-x64.zip',
  },
  {
    name: 'ScreenCHHIAT-Electron-Portable-1.3.0.exe',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-Portable-1.3.0.exe',
  },
  {
    name: 'ScreenCHHIAT-Electron-Setup-1.3.0.exe',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-Setup-1.3.0.exe',
  },
  {
    name: 'ScreenCHHIAT-Electron-Setup-1.3.0.exe.blockmap',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-Setup-1.3.0.exe.blockmap',
  },
  {
    name: 'ScreenCHHIAT-Tauri-1.3.0-universal.dmg',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Tauri-1.3.0-universal.dmg',
  },
  {
    name: 'ScreenCHHIAT_1.3.0_x64-setup.exe',
    browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT_1.3.0_x64-setup.exe',
  },
];

describe('Semver comparison', () => {
  it('compares major, minor, patch, and leading v prefixes accurately', () => {
    expect(compareVersions('v1.2.1', '1.2.1')).toBe(0);
    expect(compareVersions('1.2.2', '1.2.1')).toBe(1);
    expect(compareVersions('1.10.0', '1.2.9')).toBe(1);
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1);
    expect(compareVersions('1.2.0', '1.2.1')).toBe(-1);
  });

  it('orders prereleases below final releases', () => {
    expect(compareVersions('1.3.0-beta.1', '1.3.0')).toBe(-1);
    expect(compareVersions('1.3.0', '1.3.0-beta.1')).toBe(1);
    expect(compareVersions('1.3.0-beta.2', '1.3.0-beta.1')).toBe(1);
    expect(isNewerVersion('1.2.1', 'v1.3.0')).toBe(true);
    expect(isNewerVersion('1.3.0', 'v1.3.0')).toBe(false);
    expect(isNewerVersion('1.3.0', 'v1.2.9')).toBe(false);
  });
});

describe('Release asset selection', () => {
  it('prefers Electron macOS zip for matching architecture', () => {
    const arm = selectReleaseAsset(SAMPLE_RELEASE_ASSETS, {
      edition: 'electron',
      platform: 'darwin',
      arch: 'arm64',
    });
    expect(arm?.name).toBe('ScreenCHHIAT-Electron-1.3.0-arm64.zip');

    const intel = selectReleaseAsset(SAMPLE_RELEASE_ASSETS, {
      edition: 'electron',
      platform: 'darwin',
      arch: 'x64',
    });
    expect(intel?.name).toBe('ScreenCHHIAT-Electron-1.3.0-x64.zip');
  });

  it('selects Electron Windows NSIS exe', () => {
    const win = selectReleaseAsset(SAMPLE_RELEASE_ASSETS, {
      edition: 'electron',
      platform: 'win32',
      arch: 'x64',
    });
    expect(win?.name).toBe('ScreenCHHIAT-Electron-Setup-1.3.0.exe');
  });

  it('never picks an Electron Windows exe that is not clearly the installer', () => {
    const ambiguous: GitHubReleaseAsset[] = [
      {
        name: 'ScreenCHHIAT-Electron-1.2.1.exe',
        browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.2.1/ScreenCHHIAT-Electron-1.2.1.exe',
      },
      {
        name: 'ScreenCHHIAT-Electron-Portable-1.3.0.exe',
        browser_download_url: 'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-Portable-1.3.0.exe',
      },
    ];
    expect(
      selectReleaseAsset(ambiguous, { edition: 'electron', platform: 'win32', arch: 'x64' }),
    ).toBeNull();
  });

  it('selects Tauri macOS universal dmg and Windows setup exe', () => {
    const mac = selectReleaseAsset(SAMPLE_RELEASE_ASSETS, {
      edition: 'tauri',
      platform: 'darwin',
      arch: 'arm64',
    });
    expect(mac?.name).toBe('ScreenCHHIAT-Tauri-1.3.0-universal.dmg');

    const win = selectReleaseAsset(SAMPLE_RELEASE_ASSETS, {
      edition: 'tauri',
      platform: 'win32',
      arch: 'x64',
    });
    expect(win?.name).toBe('ScreenCHHIAT_1.3.0_x64-setup.exe');
  });

  it('returns null on Linux where no prebuilt binary asset exists', () => {
    const linux = selectReleaseAsset(SAMPLE_RELEASE_ASSETS, {
      edition: 'electron',
      platform: 'linux',
      arch: 'x64',
    });
    expect(linux).toBeNull();
  });
});

describe('Update utilities', () => {
  it('validates https URLs only', () => {
    expect(isSafeHttpUrl('https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases')).toBe(true);
    expect(isSafeHttpUrl('http://example.com/file.exe')).toBe(false);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
  });

  it('only trusts release pages and downloads on GitHub', () => {
    const asset =
      'https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT-Electron-Setup-1.3.0.exe';
    expect(isTrustedDownloadUrl(asset)).toBe(true);
    expect(isTrustedDownloadUrl('https://github.com/someone/else/releases/download/v9/x.exe')).toBe(false);
    expect(isTrustedDownloadUrl('https://example.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v9/x.exe')).toBe(false);
    expect(isTrustedDownloadUrl(`https://github.com@example.com${new URL(asset).pathname}`)).toBe(false);
    expect(isTrustedDownloadUrl(asset.replace('https:', 'http:'))).toBe(false);

    expect(isTrustedReleasePageUrl('https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/tag/v1.3.0')).toBe(true);
    expect(isTrustedReleasePageUrl('https://example.com/&calc.exe')).toBe(false);
    expect(isTrustedReleasePageUrl(undefined)).toBe(false);

    expect(isTrustedDownloadHost('https://release-assets.githubusercontent.com/x?sig=1')).toBe(true);
    expect(isTrustedDownloadHost('https://objects.githubusercontent.com/x')).toBe(true);
    expect(isTrustedDownloadHost('https://githubusercontent.com.example.com/x')).toBe(false);
    expect(isTrustedDownloadHost('https://example.com/x')).toBe(false);
  });

  it('parses GitHub sha256 asset digests', () => {
    const hex = 'AB'.repeat(32);
    expect(parseSha256Digest(`sha256:${hex}`)).toBe(hex.toLowerCase());
    expect(parseSha256Digest('sha256:abc')).toBeNull();
    expect(parseSha256Digest(`sha512:${hex}`)).toBeNull();
    expect(parseSha256Digest(null)).toBeNull();
  });

  it('words errors by the step that failed', () => {
    const base = createInitialUpdateState('1.2.1');
    expect(describeUpdateError(base)).toBeNull();
    expect(describeUpdateError({ error: 'terminated', errorPhase: 'download' })).toBe(
      'Download failed: terminated',
    );
    expect(describeUpdateError({ error: 'EACCES', errorPhase: 'install' })).toBe(
      'Install failed: EACCES',
    );
    expect(describeUpdateError({ error: 'HTTP 403', errorPhase: 'check' })).toBe(
      'Update check failed: HTTP 403',
    );
  });

  it('resolves macOS .app bundle path from executable path', () => {
    expect(
      resolveMacAppBundlePath('/Applications/ScreenCHHIAT.app/Contents/MacOS/ScreenCHHIAT'),
    ).toBe('/Applications/ScreenCHHIAT.app');
    expect(resolveMacAppBundlePath('/usr/local/bin/electron')).toBeNull();
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(15 * 1024 * 1024)).toBe('15 MB');
  });
});
