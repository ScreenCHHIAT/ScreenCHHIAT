import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  app: { getVersion: () => '1.2.1', isPackaged: true },
  shell: {
    openExternal: vi.fn(async () => undefined),
    openPath: vi.fn(async () => ''),
    showItemInFolder: vi.fn(),
  },
  spawn: vi.fn(),
}));

vi.mock('electron', () => ({ app: mocks.app, shell: mocks.shell }));
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: mocks.spawn,
}));

import { UpdateService } from '../src/main/updater';
import { GITHUB_RELEASES_API_URL } from '../src/shared/update';
import { UpdateState } from '../src/shared/types';

const VERSION = `99.0.0-test.${process.pid}`;
const DOWNLOAD_DIR = path.join(os.tmpdir(), 'screenchhiat-updates', VERSION);
const PACKAGE_BYTES = Buffer.from('pretend this is an installer');
const PACKAGE_SHA256 = createHash('sha256').update(PACKAGE_BYTES).digest('hex');
const RELEASE_BASE = `https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v${VERSION}`;
const MAC_ASSET = `ScreenCHHIAT-Electron-${VERSION}-arm64.zip`;
const WIN_ASSET = `ScreenCHHIAT-Electron-Setup-${VERSION}.exe`;

function releasePayload(overrides: { digest?: string | null; downloadBase?: string } = {}) {
  const digest = overrides.digest === undefined ? `sha256:${PACKAGE_SHA256}` : overrides.digest;
  const base = overrides.downloadBase ?? RELEASE_BASE;
  return {
    tag_name: `v${VERSION}`,
    html_url: `https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/tag/v${VERSION}`,
    body: 'notes',
    assets: [MAC_ASSET, WIN_ASSET].map((name) => ({
      name,
      browser_download_url: `${base}/${name}`,
      size: PACKAGE_BYTES.length,
      digest,
    })),
  };
}

function jsonResponse(payload: unknown) {
  return { ok: true, status: 200, json: async () => payload };
}

function downloadResponse(bytes: Buffer, finalUrl = 'https://release-assets.githubusercontent.com/asset') {
  return {
    ok: true,
    status: 200,
    url: finalUrl,
    headers: new Headers({ 'content-length': String(bytes.length) }),
    body: new Response(new Uint8Array(bytes)).body,
  };
}

function setPlatform(platform: NodeJS.Platform, arch: string) {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  Object.defineProperty(process, 'arch', { value: arch, configurable: true });
}

function createService() {
  const states: UpdateState[] = [];
  const onQuit = vi.fn();
  const service = new UpdateService({
    onStateChange: (state) => states.push(state),
    onQuitForUpdate: onQuit,
  });
  return { service, states, onQuit };
}

describe('UpdateService', () => {
  const realPlatform = process.platform;
  const realArch = process.arch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setPlatform('darwin', 'arm64');
    mocks.app.isPackaged = true;
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    delete process.env.SCREENCHHIAT_UPDATE_URL;
  });

  afterEach(() => {
    setPlatform(realPlatform, realArch);
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.clearAllMocks();
    delete process.env.SCREENCHHIAT_UPDATE_URL;
    fs.rmSync(DOWNLOAD_DIR, { recursive: true, force: true });
  });

  it('keeps a verified download across later checks, including failed ones', async () => {
    const { service, states } = createService();
    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload()));
    const available = await service.checkForUpdates();
    expect(available.status).toBe('available');
    expect(available.downloadUrl).toBe(`${RELEASE_BASE}/${MAC_ASSET}`);
    expect(available.assetSha256).toBe(PACKAGE_SHA256);

    fetchMock.mockResolvedValueOnce(downloadResponse(PACKAGE_BYTES));
    const downloaded = await service.downloadUpdate();
    expect(downloaded.status).toBe('downloaded');
    expect(fs.readFileSync(downloaded.downloadedPath!)).toEqual(PACKAGE_BYTES);

    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload()));
    const rechecked = await service.checkForUpdates();
    expect(states.some((s) => s.status === 'checking')).toBe(true);
    expect(rechecked.status).toBe('downloaded');
    expect(rechecked.downloadedPath).toBe(downloaded.downloadedPath);
    expect(rechecked.progress).toBe(100);

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const failedCheck = await service.checkForUpdates();
    expect(failedCheck.status).toBe('downloaded');
    expect(failedCheck.downloadedPath).toBe(downloaded.downloadedPath);
    expect(failedCheck.error).toBe('offline');
    expect(failedCheck.errorPhase).toBe('check');

    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload()));
    const recovered = await service.checkForUpdates();
    expect(recovered.status).toBe('downloaded');
    expect(recovered.error).toBeNull();
  });

  it('reports a failed check as an error when no update is on offer', async () => {
    const { service } = createService();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const state = await service.checkForUpdates();
    expect(state.status).toBe('error');
    expect(state.errorPhase).toBe('check');
  });

  it('rejects a download that does not match the published checksum and offers a retry', async () => {
    const { service } = createService();
    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload()));
    await service.checkForUpdates();

    fetchMock.mockResolvedValueOnce(downloadResponse(Buffer.from('tampered installer bytes!!!!')));
    const failed = await service.downloadUpdate();
    expect(failed.status).toBe('available');
    expect(failed.errorPhase).toBe('download');
    expect(failed.error).toMatch(/SHA-256/);
    expect(failed.downloadedPath).toBeNull();
    expect(failed.downloadUrl).toBe(`${RELEASE_BASE}/${MAC_ASSET}`);
    expect(fs.existsSync(DOWNLOAD_DIR) ? fs.readdirSync(DOWNLOAD_DIR) : []).toEqual([]);

    fetchMock.mockResolvedValueOnce(downloadResponse(PACKAGE_BYTES));
    const retried = await service.downloadUpdate();
    expect(retried.status).toBe('downloaded');
    expect(retried.error).toBeNull();
  });

  it('rejects a download redirected to an untrusted host', async () => {
    const { service } = createService();
    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload()));
    await service.checkForUpdates();
    fetchMock.mockResolvedValueOnce(downloadResponse(PACKAGE_BYTES, 'https://cdn.example.com/asset'));
    const failed = await service.downloadUpdate();
    expect(failed.status).toBe('available');
    expect(failed.error).toMatch(/untrusted host/);
  });

  it('does not offer in-app downloads from other hosts or without a checksum', async () => {
    const { service } = createService();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(releasePayload({ downloadBase: 'https://downloads.example.com/v9' })),
    );
    expect((await service.checkForUpdates()).downloadUrl).toBeNull();

    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload({ digest: null })));
    const noDigest = await service.checkForUpdates();
    expect(noDigest.status).toBe('available');
    expect(noDigest.downloadUrl).toBeNull();
  });

  it('honours SCREENCHHIAT_UPDATE_URL only in development builds', async () => {
    process.env.SCREENCHHIAT_UPDATE_URL = 'https://updates.example.com/latest.json';
    const packaged = createService();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(releasePayload({ downloadBase: 'https://updates.example.com/files' })),
    );
    const state = await packaged.service.checkForUpdates();
    expect(fetchMock.mock.calls[0][0]).toBe(GITHUB_RELEASES_API_URL);
    expect(state.downloadUrl).toBeNull();

    mocks.app.isPackaged = false;
    const dev = createService();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(releasePayload({ downloadBase: 'https://updates.example.com/files' })),
    );
    const devState = await dev.service.checkForUpdates();
    expect(fetchMock.mock.calls[1][0]).toBe('https://updates.example.com/latest.json');
    expect(devState.downloadUrl).toBe(`https://updates.example.com/files/${MAC_ASSET}`);
  });

  it('does not restart the auto-check timers when the setting is unchanged', async () => {
    vi.useFakeTimers();
    const { service } = createService();
    fetchMock.mockResolvedValue(jsonResponse({ tag_name: 'v1.2.1', assets: [] }));

    service.setAutoCheckEnabled(true);
    await vi.advanceTimersByTimeAsync(7_000);
    service.setAutoCheckEnabled(true); // e.g. an unrelated config save
    await vi.advanceTimersByTimeAsync(1_500);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    service.setAutoCheckEnabled(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    service.setAutoCheckEnabled(false);
    service.setAutoCheckEnabled(true);
    await vi.advanceTimersByTimeAsync(8_500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    service.dispose();
  });

  it('only quits on Windows once the installer has started', async () => {
    setPlatform('win32', 'x64');
    const { service, onQuit } = createService();
    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload()));
    await service.checkForUpdates();
    fetchMock.mockResolvedValueOnce(downloadResponse(PACKAGE_BYTES));
    const downloaded = await service.downloadUpdate();
    expect(path.basename(downloaded.downloadedPath!)).toBe(WIN_ASSET);

    vi.useFakeTimers();
    const fakeChild = (event: 'spawn' | 'error', payload?: Error) => {
      const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
      queueMicrotask(() => child.emit(event, payload));
      return child;
    };

    // Installer cannot be started at all: stay running and keep the package for a retry.
    mocks.spawn.mockImplementationOnce(() => fakeChild('error', new Error('spawn EACCES')));
    mocks.shell.openPath.mockResolvedValueOnce('Access is denied.');
    const failed = await service.installUpdate();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/EACCES/);
    expect(onQuit).not.toHaveBeenCalled();
    expect(service.getState().status).toBe('downloaded');
    expect(service.getState().errorPhase).toBe('install');

    // CreateProcess fails but the shell can launch it (elevation prompt): quit.
    mocks.spawn.mockImplementationOnce(() => fakeChild('error', new Error('spawn EACCES')));
    mocks.shell.openPath.mockResolvedValueOnce('');
    expect((await service.installUpdate()).ok).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onQuit).toHaveBeenCalledTimes(1);

    // Normal case.
    mocks.spawn.mockImplementationOnce(() => fakeChild('spawn'));
    expect((await service.installUpdate()).ok).toBe(true);
    expect(mocks.spawn).toHaveBeenLastCalledWith(downloaded.downloadedPath, [], {
      detached: true,
      stdio: 'ignore',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onQuit).toHaveBeenCalledTimes(2);

    // Package removed (e.g. by antivirus): offer the download again instead of quitting.
    fs.rmSync(downloaded.downloadedPath!);
    const missing = await service.installUpdate();
    expect(missing.ok).toBe(false);
    expect(service.getState().status).toBe('available');
    expect(service.getState().downloadedPath).toBeNull();
    expect(mocks.spawn).toHaveBeenCalledTimes(3);
  });
});
