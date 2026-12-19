import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { app, shell } from 'electron';
import { UpdateState } from '../shared/types';
import {
  createInitialUpdateState,
  GITHUB_RELEASES_API_URL,
  GITHUB_RELEASES_PAGE_URL,
  GitHubReleasePayload,
  isNewerVersion,
  isSafeHttpUrl,
  isTrustedDownloadHost,
  isTrustedDownloadUrl,
  isTrustedReleasePageUrl,
  normalizeVersion,
  parseSha256Digest,
  selectReleaseAsset,
} from '../shared/update';

const execFileAsync = promisify(execFile);

const INITIAL_AUTO_CHECK_DELAY_MS = 8_000;
const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function resolveMacAppBundlePath(execPath: string): string | null {
  // A macOS path, so POSIX rules apply whichever platform this runs on (CI runs it on Windows).
  const normalized = path.posix.resolve(execPath);
  const marker = '/Contents/MacOS/';
  const idx = normalized.indexOf(marker);
  if (idx === -1) return null;
  const bundlePath = normalized.slice(0, idx);
  return bundlePath.endsWith('.app') ? bundlePath : null;
}

function findFirstAppBundle(dir: string): string | null {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.endsWith('.app')) {
      return path.join(dir, entry.name);
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const nested = findFirstAppBundle(path.join(dir, entry.name));
      if (nested) return nested;
    }
  }
  return null;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * The release endpoint can be redirected for local testing, but only in development builds:
 * a packaged app must never take its update source from the environment.
 */
function devUpdateUrlOverride(): string | null {
  if (app.isPackaged) return null;
  return process.env.SCREENCHHIAT_UPDATE_URL || null;
}

/** Starts a detached process and resolves once it is running; rejects if it cannot start. */
function spawnDetached(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export class UpdateService {
  private state: UpdateState;
  private readonly onStateChange: (state: UpdateState) => void;
  private readonly onQuitForUpdate: () => void;
  private initialTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private autoCheckEnabled: boolean | null = null;
  private checkInFlight: Promise<UpdateState> | null = null;
  private downloadInFlight: Promise<UpdateState> | null = null;

  constructor(opts: {
    onStateChange: (state: UpdateState) => void;
    onQuitForUpdate: () => void;
  }) {
    this.state = createInitialUpdateState(app.getVersion());
    this.onStateChange = opts.onStateChange;
    this.onQuitForUpdate = opts.onQuitForUpdate;
  }

  public getState(): UpdateState {
    return { ...this.state };
  }

  private setState(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.getState());
    return this.getState();
  }

  public setAutoCheckEnabled(enabled: boolean): void {
    // Called on every config save: only (re)arm the timers when the setting really changes.
    if (this.autoCheckEnabled === enabled) return;
    this.autoCheckEnabled = enabled;
    this.clearTimers();
    if (!enabled) return;

    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;
      void this.checkForUpdates();
    }, INITIAL_AUTO_CHECK_DELAY_MS);
    this.initialTimer.unref();

    this.intervalTimer = setInterval(() => {
      void this.checkForUpdates();
    }, AUTO_CHECK_INTERVAL_MS);
    this.intervalTimer.unref();
  }

  public dispose(): void {
    this.autoCheckEnabled = null;
    this.clearTimers();
  }

  private clearTimers(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  public async checkForUpdates(): Promise<UpdateState> {
    if (this.checkInFlight) return this.checkInFlight;
    if (this.state.status === 'downloading' || this.state.status === 'installing') {
      return this.getState();
    }

    this.checkInFlight = this.runCheck().finally(() => {
      this.checkInFlight = null;
    });
    return this.checkInFlight;
  }

  private async runCheck(): Promise<UpdateState> {
    const currentVersion = normalizeVersion(app.getVersion());
    // Snapshot before switching to 'checking', so a finished download can be recognised below.
    const previous = this.getState();
    this.setState({
      status: 'checking',
      currentVersion,
      error: null,
      errorPhase: null,
    });

    const overrideUrl = devUpdateUrlOverride();
    const apiUrl = overrideUrl ?? GITHUB_RELEASES_API_URL;
    try {
      const response = await fetch(apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `ScreenCHHIAT/${currentVersion}`,
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!response.ok) {
        throw new Error(`GitHub Releases returned HTTP ${response.status}`);
      }

      const payload = (await response.json()) as GitHubReleasePayload;
      const latestVersion = payload.tag_name ? normalizeVersion(payload.tag_name) : '';
      if (!latestVersion) {
        throw new Error('Latest release payload is missing tag_name');
      }

      const htmlUrl = payload.html_url;
      const releaseUrl =
        isTrustedReleasePageUrl(htmlUrl) || (overrideUrl !== null && isSafeHttpUrl(htmlUrl))
          ? htmlUrl
          : GITHUB_RELEASES_PAGE_URL;
      const checkedAt = new Date().toISOString();

      if (!isNewerVersion(currentVersion, latestVersion)) {
        return this.setState({
          status: 'up-to-date',
          currentVersion,
          latestVersion,
          releaseNotes: payload.body ?? null,
          releaseUrl,
          assetName: null,
          assetSha256: null,
          downloadUrl: null,
          downloadedPath: null,
          progress: null,
          downloadedBytes: 0,
          totalBytes: 0,
          checkedAt,
          error: null,
          errorPhase: null,
        });
      }

      const asset = selectReleaseAsset(payload.assets ?? [], {
        edition: 'electron',
        platform: process.platform,
        arch: process.arch,
      });
      const assetName = asset?.name ?? null;
      const assetSha256 = parseSha256Digest(asset?.digest);

      // Only offer an in-app download for a package from this project's GitHub releases
      // whose published SHA-256 can be verified. Otherwise the UI opens the release page.
      let downloadUrl: string | null = null;
      if (asset) {
        if (overrideUrl) {
          if (isSafeHttpUrl(asset.browser_download_url)) downloadUrl = asset.browser_download_url;
        } else if (assetSha256 && isTrustedDownloadUrl(asset.browser_download_url)) {
          downloadUrl = asset.browser_download_url;
        }
      }

      // Keep an already-downloaded file if it is exactly this version's package.
      const alreadyDownloaded =
        downloadUrl !== null &&
        previous.downloadedPath !== null &&
        previous.latestVersion === latestVersion &&
        previous.assetName === assetName &&
        previous.assetSha256 === assetSha256 &&
        fs.existsSync(previous.downloadedPath);

      return this.setState({
        status: alreadyDownloaded ? 'downloaded' : 'available',
        currentVersion,
        latestVersion,
        releaseNotes: payload.body ?? null,
        releaseUrl,
        assetName,
        assetSha256,
        downloadUrl,
        downloadedPath: alreadyDownloaded ? previous.downloadedPath : null,
        progress: alreadyDownloaded ? 100 : null,
        downloadedBytes: alreadyDownloaded ? previous.downloadedBytes : 0,
        totalBytes: alreadyDownloaded ? previous.totalBytes : (asset?.size ?? 0),
        checkedAt,
        error: null,
        errorPhase: null,
      });
    } catch (err) {
      // A failed check must not withdraw an update that is already on offer or downloaded.
      const keepOffer = previous.status === 'available' || previous.status === 'downloaded';
      return this.setState({
        status: keepOffer ? previous.status : 'error',
        checkedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : String(err),
        errorPhase: 'check',
      });
    }
  }

  public async downloadUpdate(): Promise<UpdateState> {
    if (this.downloadInFlight) return this.downloadInFlight;

    if (!this.state.downloadUrl || !this.state.assetName || !this.state.latestVersion) {
      if (this.state.releaseUrl && isSafeHttpUrl(this.state.releaseUrl)) {
        await shell.openExternal(this.state.releaseUrl);
      }
      return this.getState();
    }

    if (
      this.state.status === 'downloaded' &&
      this.state.downloadedPath &&
      fs.existsSync(this.state.downloadedPath)
    ) {
      return this.getState();
    }

    this.downloadInFlight = this.runDownload().finally(() => {
      this.downloadInFlight = null;
    });
    return this.downloadInFlight;
  }

  private async runDownload(): Promise<UpdateState> {
    const downloadUrl = this.state.downloadUrl;
    const assetName = this.state.assetName;
    const latestVersion = this.state.latestVersion;
    const expectedSha256 = this.state.assetSha256;
    if (!downloadUrl || !assetName || !latestVersion) {
      return this.getState();
    }
    const allowAnyHost = devUpdateUrlOverride() !== null;

    const safeFileName = path.basename(assetName);
    const targetDir = path.join(os.tmpdir(), 'screenchhiat-updates', latestVersion);
    const targetPath = path.join(targetDir, safeFileName);
    const partPath = `${targetPath}.part`;

    this.setState({
      status: 'downloading',
      progress: 0,
      downloadedBytes: 0,
      error: null,
      errorPhase: null,
    });

    try {
      if (!allowAnyHost && (!expectedSha256 || !isTrustedDownloadUrl(downloadUrl))) {
        throw new Error('The update package is not a verifiable ScreenCHHIAT release asset');
      }
      fs.mkdirSync(targetDir, { recursive: true });

      const response = await fetch(downloadUrl, {
        headers: {
          'User-Agent': `ScreenCHHIAT/${this.state.currentVersion}`,
        },
        redirect: 'follow',
      });

      if (!response.ok || !response.body) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }
      if (!allowAnyHost && !isTrustedDownloadHost(response.url)) {
        throw new Error('The download was redirected to an untrusted host');
      }

      const contentLength = Number.parseInt(response.headers.get('content-length') ?? '0', 10);
      const totalBytes =
        Number.isFinite(contentLength) && contentLength > 0
          ? contentLength
          : this.state.totalBytes;

      const writeStream = fs.createWriteStream(partPath);
      const nodeStream = Readable.fromWeb(
        response.body as unknown as import('node:stream/web').ReadableStream,
      );

      const hash = createHash('sha256');
      let downloadedBytes = 0;
      let lastEmitAt = 0;
      let lastPercent = -1;

      await new Promise<void>((resolve, reject) => {
        nodeStream.on('data', (chunk: Buffer) => {
          hash.update(chunk);
          downloadedBytes += chunk.length;
          const now = Date.now();
          const progress =
            totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : null;
          if (now - lastEmitAt >= 150 || (progress !== null && progress !== lastPercent)) {
            lastEmitAt = now;
            if (progress !== null) lastPercent = progress;
            this.setState({
              status: 'downloading',
              downloadedBytes,
              totalBytes,
              progress,
            });
          }
        });
        nodeStream.on('error', reject);
        writeStream.on('error', reject);
        writeStream.on('finish', resolve);
        nodeStream.pipe(writeStream);
      });

      if (downloadedBytes === 0) {
        throw new Error('Downloaded update file is empty');
      }
      if (contentLength > 0 && downloadedBytes !== contentLength) {
        throw new Error(
          `Incomplete download (${downloadedBytes} of ${contentLength} bytes received)`,
        );
      }
      if (expectedSha256 && hash.digest('hex') !== expectedSha256) {
        throw new Error('The downloaded file does not match the published SHA-256 checksum');
      }

      fs.renameSync(partPath, targetPath);

      return this.setState({
        status: 'downloaded',
        downloadedPath: targetPath,
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        progress: 100,
        error: null,
        errorPhase: null,
      });
    } catch (err) {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // Ignore cleanup failure
      }
      // Stay on 'available' so the update is still offered and the download can be retried.
      return this.setState({
        status: 'available',
        downloadedPath: null,
        progress: null,
        downloadedBytes: 0,
        error: err instanceof Error ? err.message : String(err),
        errorPhase: 'download',
      });
    }
  }

  public async installUpdate(): Promise<{ ok: boolean; error?: string }> {
    const filePath = this.state.downloadedPath;
    if (!filePath) {
      if (this.state.releaseUrl && isSafeHttpUrl(this.state.releaseUrl)) {
        await shell.openExternal(this.state.releaseUrl);
        return { ok: true };
      }
      return { ok: false, error: 'No downloaded update package found.' };
    }
    if (!fs.existsSync(filePath)) {
      return this.failInstall(filePath, 'The downloaded update file no longer exists.');
    }

    this.setState({ status: 'installing', error: null, errorPhase: null });

    try {
      if (process.platform === 'win32') {
        // Quit only once the installer is known to be running. spawn() reports failures
        // asynchronously, so wait for it instead of assuming success.
        try {
          await spawnDetached(filePath, []);
        } catch (spawnErr) {
          // CreateProcess cannot start an installer that needs elevation; the shell can.
          const shellError = await shell.openPath(filePath);
          if (shellError) {
            const reason = spawnErr instanceof Error ? spawnErr.message : String(spawnErr);
            throw new Error(`Could not start the installer (${reason})`);
          }
        }
        setTimeout(() => this.onQuitForUpdate(), 300);
        return { ok: true };
      }

      if (process.platform === 'darwin') {
        const currentBundle = resolveMacAppBundlePath(process.execPath);
        if (!currentBundle || !app.isPackaged) {
          shell.showItemInFolder(filePath);
          this.setState({ status: 'downloaded' });
          return {
            ok: true,
          };
        }

        // Check whether parent directory (e.g. /Applications) is writable
        try {
          fs.accessSync(path.dirname(currentBundle), fs.constants.W_OK);
        } catch {
          await shell.openPath(filePath);
          this.setState({ status: 'downloaded' });
          return { ok: true };
        }

        const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenchhiat-stage-'));
        let extractedApp: string | null = null;

        if (filePath.toLowerCase().endsWith('.zip')) {
          await execFileAsync('ditto', ['-x', '-k', filePath, stagingDir]);
          extractedApp = findFirstAppBundle(stagingDir);
        } else if (filePath.toLowerCase().endsWith('.dmg')) {
          const mountDir = path.join(stagingDir, 'mnt');
          fs.mkdirSync(mountDir, { recursive: true });
          await execFileAsync('hdiutil', [
            'attach',
            '-nobrowse',
            '-quiet',
            '-mountpoint',
            mountDir,
            filePath,
          ]);
          try {
            const dmgApp = findFirstAppBundle(mountDir);
            if (dmgApp) {
              const copied = path.join(stagingDir, path.basename(dmgApp));
              await execFileAsync('ditto', [dmgApp, copied]);
              extractedApp = copied;
            }
          } finally {
            await execFileAsync('hdiutil', ['detach', '-quiet', mountDir]).catch(() => {});
          }
        }

        if (!extractedApp) {
          throw new Error('Could not locate ScreenCHHIAT.app inside the downloaded update.');
        }

        const scriptPath = path.join(stagingDir, 'apply-update.sh');
        const backupPath = `${currentBundle}.bak-${process.pid}`;
        const script = [
          '#!/usr/bin/env bash',
          'set -euo pipefail',
          `PID=${process.pid}`,
          'for _ in $(seq 1 100); do',
          '  if ! kill -0 "$PID" 2>/dev/null; then break; fi',
          '  sleep 0.2',
          'done',
          `TARGET=${shellQuote(currentBundle)}`,
          `SOURCE=${shellQuote(extractedApp)}`,
          `BACKUP=${shellQuote(backupPath)}`,
          `STAGING=${shellQuote(stagingDir)}`,
          'rm -rf "$BACKUP"',
          'mv "$TARGET" "$BACKUP"',
          'if mv "$SOURCE" "$TARGET"; then',
          '  rm -rf "$BACKUP"',
          '  open -n "$TARGET"',
          'else',
          '  mv "$BACKUP" "$TARGET" || true',
          'fi',
          'rm -rf "$STAGING"',
          '',
        ].join('\n');

        fs.writeFileSync(scriptPath, script, { mode: 0o700 });
        await spawnDetached('/bin/bash', [scriptPath]);
        setTimeout(() => this.onQuitForUpdate(), 250);
        return { ok: true };
      }

      if (this.state.releaseUrl && isSafeHttpUrl(this.state.releaseUrl)) {
        await shell.openExternal(this.state.releaseUrl);
      }
      this.setState({ status: 'downloaded' });
      return { ok: true };
    } catch (err) {
      return this.failInstall(filePath, err instanceof Error ? err.message : String(err));
    }
  }

  /**
   * Records a failed install while keeping the update on offer: 'downloaded' (retry the
   * install) while the package is still on disk, otherwise 'available' (download again).
   */
  private failInstall(filePath: string, message: string): { ok: false; error: string } {
    if (fs.existsSync(filePath)) {
      this.setState({ status: 'downloaded', error: message, errorPhase: 'install' });
    } else {
      this.setState({
        status: 'available',
        downloadedPath: null,
        progress: null,
        downloadedBytes: 0,
        error: message,
        errorPhase: 'install',
      });
    }
    return { ok: false, error: message };
  }

  public async openReleasePage(): Promise<void> {
    const url = isSafeHttpUrl(this.state.releaseUrl)
      ? this.state.releaseUrl
      : GITHUB_RELEASES_PAGE_URL;
    await shell.openExternal(url);
  }
}
