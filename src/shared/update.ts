import { AppEdition, UpdateState } from './types';

export const GITHUB_REPO_SLUG = 'ScreenCHHIAT/ScreenCHHIAT';
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_SLUG}/releases`;

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  /** Published by GitHub as `sha256:<hex>`. */
  digest?: string | null;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string | null;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAsset[];
}

export interface ReleaseTargetEnv {
  edition: AppEdition;
  platform: string;
  arch: string;
}

export function createInitialUpdateState(currentVersion: string): UpdateState {
  return {
    status: 'idle',
    currentVersion: normalizeVersion(currentVersion),
    latestVersion: null,
    releaseNotes: null,
    releaseUrl: null,
    assetName: null,
    assetSha256: null,
    downloadUrl: null,
    downloadedPath: null,
    progress: null,
    downloadedBytes: 0,
    totalBytes: 0,
    checkedAt: null,
    error: null,
    errorPhase: null,
  };
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

interface ParsedSemver {
  core: [number, number, number];
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeVersion(raw).split('+')[0];
  if (!cleaned) return null;
  const dashIdx = cleaned.indexOf('-');
  const corePart = dashIdx === -1 ? cleaned : cleaned.slice(0, dashIdx);
  const prePart = dashIdx === -1 ? '' : cleaned.slice(dashIdx + 1);
  const nums = corePart.split('.');
  if (nums.length === 0 || nums.length > 3) return null;
  const parsed: number[] = [];
  for (const part of nums) {
    if (!/^\d+$/.test(part)) return null;
    parsed.push(Number.parseInt(part, 10));
  }
  while (parsed.length < 3) parsed.push(0);
  const prerelease = prePart ? prePart.split('.').filter(Boolean) : [];
  return {
    core: [parsed[0], parsed[1], parsed[2]],
    prerelease,
  };
}

/**
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    const na = normalizeVersion(a);
    const nb = normalizeVersion(b);
    return na === nb ? 0 : na > nb ? 1 : -1;
  }

  for (let i = 0; i < 3; i += 1) {
    if (pa.core[i] !== pb.core[i]) {
      return pa.core[i] > pb.core[i] ? 1 : -1;
    }
  }

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const sa = pa.prerelease[i];
    const sb = pb.prerelease[i];
    if (sa === undefined) return -1;
    if (sb === undefined) return 1;
    if (sa === sb) continue;
    const na = /^\d+$/.test(sa) ? Number.parseInt(sa, 10) : null;
    const nb = /^\d+$/.test(sb) ? Number.parseInt(sb, 10) : null;
    if (na !== null && nb !== null) return na > nb ? 1 : -1;
    if (na !== null) return -1;
    if (nb !== null) return 1;
    return sa > sb ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(current: string, candidate: string): boolean {
  return compareVersions(candidate, current) > 0;
}

export function selectReleaseAsset(
  assets: GitHubReleaseAsset[],
  env: ReleaseTargetEnv,
): GitHubReleaseAsset | null {
  const normalized = assets.filter(
    (a) => typeof a?.name === 'string' && typeof a?.browser_download_url === 'string',
  );
  const arch = env.arch === 'aarch64' ? 'arm64' : env.arch === 'x86_64' ? 'x64' : env.arch;

  const findBy = (predicate: (lowerName: string) => boolean): GitHubReleaseAsset | null =>
    normalized.find((a) => predicate(a.name.toLowerCase())) ?? null;

  if (env.platform === 'darwin') {
    if (env.edition === 'electron') {
      // Prefer .zip for clean in-place .app extraction on macOS, fall back to .dmg
      return (
        findBy((n) => n.includes('electron') && n.includes(arch) && n.endsWith('.zip')) ??
        findBy((n) => n.includes('electron') && n.includes(arch) && n.endsWith('.dmg')) ??
        findBy((n) => n.includes('electron') && n.includes('universal') && n.endsWith('.zip')) ??
        findBy((n) => n.includes('electron') && n.includes('universal') && n.endsWith('.dmg'))
      );
    }
    // Tauri macOS edition
    return (
      findBy((n) => n.includes('tauri') && n.includes('universal') && n.endsWith('.zip')) ??
      findBy((n) => n.includes('tauri') && n.includes(arch) && n.endsWith('.zip')) ??
      findBy((n) => n.includes('tauri') && n.includes('universal') && n.endsWith('.dmg')) ??
      findBy((n) => n.includes('tauri') && n.includes(arch) && n.endsWith('.dmg'))
    );
  }

  if (env.platform === 'win32') {
    if (env.edition === 'electron') {
      // Only the NSIS installer (ScreenCHHIAT-Electron-Setup-<ver>.exe) can update an installed
      // copy. Never fall back to another .exe: it may be the portable build, which would run
      // from the download folder and leave the installed app untouched.
      return findBy((n) => n.includes('electron') && n.includes('setup') && n.endsWith('.exe'));
    }
    // Tauri Windows NSIS installer: ScreenCHHIAT_<ver>_x64-setup.exe
    return (
      findBy((n) => !n.includes('electron') && n.endsWith('-setup.exe')) ??
      findBy((n) => n.includes('tauri') && n.endsWith('.exe'))
    );
  }

  return null;
}

export function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parsePlainHttpsUrl(url: string | null | undefined): URL | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** A page on github.com, the only site the app opens in the browser for updates. */
export function isTrustedReleasePageUrl(url: string | null | undefined): url is string {
  return parsePlainHttpsUrl(url)?.hostname === 'github.com';
}

/** A release asset of this project's own GitHub repository. */
export function isTrustedDownloadUrl(url: string | null | undefined): url is string {
  const parsed = parsePlainHttpsUrl(url);
  return (
    parsed?.hostname === 'github.com' &&
    parsed.pathname.startsWith(`/${GITHUB_REPO_SLUG}/releases/download/`)
  );
}

/** Hosts a release download may be served from after GitHub's redirects. */
export function isTrustedDownloadHost(url: string | null | undefined): boolean {
  const host = parsePlainHttpsUrl(url)?.hostname;
  return host === 'github.com' || Boolean(host?.endsWith('.githubusercontent.com'));
}

/** Extracts the hex hash from a GitHub asset digest (`sha256:<64 hex chars>`). */
export function parseSha256Digest(digest: string | null | undefined): string | null {
  const match = /^sha256:([0-9a-f]{64})$/i.exec(digest?.trim() ?? '');
  return match ? match[1].toLowerCase() : null;
}

export function describeUpdateError(
  state: Pick<UpdateState, 'error' | 'errorPhase'>,
): string | null {
  if (!state.error) return null;
  const prefix =
    state.errorPhase === 'download'
      ? 'Download failed'
      : state.errorPhase === 'install'
        ? 'Install failed'
        : 'Update check failed';
  return `${prefix}: ${state.error}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}
