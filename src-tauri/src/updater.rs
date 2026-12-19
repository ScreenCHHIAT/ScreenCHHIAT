use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter};

pub const GITHUB_RELEASES_API_URL: &str =
    "https://api.github.com/repos/ScreenCHHIAT/ScreenCHHIAT/releases/latest";
pub const GITHUB_RELEASES_PAGE_URL: &str = "https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases";
const GITHUB_RELEASE_DOWNLOAD_PATH_PREFIX: &str = "/ScreenCHHIAT/ScreenCHHIAT/releases/download/";

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateState {
    pub status: String,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub release_url: Option<String>,
    pub asset_name: Option<String>,
    /// Lower-case hex SHA-256 published for the asset; the download is verified against it.
    pub asset_sha256: Option<String>,
    pub download_url: Option<String>,
    pub downloaded_path: Option<String>,
    pub progress: Option<u8>,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub checked_at: Option<String>,
    pub error: Option<String>,
    /// "check" | "download" | "install", set together with `error`. A failed download or
    /// install keeps the update on offer (status "available" / "downloaded") for a retry.
    pub error_phase: Option<String>,
}

#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Deserialize, Debug, Clone)]
pub struct GitHubReleaseAsset {
    pub name: String,
    pub browser_download_url: String,
    pub size: Option<u64>,
    /// Published by GitHub as `sha256:<hex>`.
    #[serde(default)]
    pub digest: Option<String>,
}

#[derive(Deserialize, Debug)]
struct GitHubReleasePayload {
    tag_name: Option<String>,
    body: Option<String>,
    html_url: Option<String>,
    assets: Option<Vec<GitHubReleaseAsset>>,
}

pub struct UpdaterState {
    pub state: Mutex<UpdateState>,
    check_lock: Mutex<()>,
    download_lock: Mutex<()>,
    /// The background thread that runs the automatic checks, once it has started.
    auto_check_thread: OnceLock<std::thread::Thread>,
}

/// Delay before the first automatic check after the app starts or the setting is turned on.
const AUTO_CHECK_INITIAL_DELAY: Duration = Duration::from_secs(8);
const AUTO_CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// Decides when the automatic update check runs, like the Electron edition does: a first
/// check shortly after the setting is (or starts out) on, then one every six hours, and none
/// while it is off.
pub struct AutoCheckSchedule {
    enabled: bool,
    next_due: Instant,
}

impl AutoCheckSchedule {
    pub fn new(now: Instant) -> Self {
        Self {
            enabled: false,
            next_due: now,
        }
    }

    /// Returns whether to check now, and how long to sleep before asking again. Ask again
    /// earlier whenever the setting changes (`UpdaterState::wake_auto_check`).
    pub fn tick(&mut self, enabled: bool, now: Instant) -> (bool, Duration) {
        if !enabled {
            self.enabled = false;
            return (false, AUTO_CHECK_INTERVAL);
        }
        if !self.enabled {
            self.enabled = true;
            self.next_due = now + AUTO_CHECK_INITIAL_DELAY;
        }
        if now >= self.next_due {
            self.next_due = now + AUTO_CHECK_INTERVAL;
            return (true, AUTO_CHECK_INTERVAL);
        }
        (false, self.next_due - now)
    }
}

impl UpdaterState {
    pub fn new(current_version: String) -> Self {
        Self {
            state: Mutex::new(UpdateState {
                status: "idle".into(),
                current_version: normalize_version(&current_version),
                latest_version: None,
                release_notes: None,
                release_url: None,
                asset_name: None,
                asset_sha256: None,
                download_url: None,
                downloaded_path: None,
                progress: None,
                downloaded_bytes: 0,
                total_bytes: 0,
                checked_at: None,
                error: None,
                error_phase: None,
            }),
            check_lock: Mutex::new(()),
            download_lock: Mutex::new(()),
            auto_check_thread: OnceLock::new(),
        }
    }

    /// Call from the thread that runs the automatic checks, before its first sleep.
    pub fn register_auto_check_thread(&self) {
        let _ = self.auto_check_thread.set(std::thread::current());
    }

    /// Makes the automatic-check thread re-read the setting now instead of at its next tick.
    pub fn wake_auto_check(&self) {
        if let Some(thread) = self.auto_check_thread.get() {
            thread.unpark();
        }
    }

    pub fn snapshot(&self) -> UpdateState {
        self.state.lock().unwrap().clone()
    }

    pub fn available_version(&self) -> Option<String> {
        let st = self.state.lock().unwrap();
        if st.status == "available" || st.status == "downloaded" {
            st.latest_version.clone()
        } else {
            None
        }
    }

    fn update_and_emit<F>(&self, app: &AppHandle, mutate: F) -> UpdateState
    where
        F: FnOnce(&mut UpdateState),
    {
        let snapshot = {
            let mut st = self.state.lock().unwrap();
            mutate(&mut st);
            st.clone()
        };
        let _ = app.emit("update:state-updated", snapshot.clone());
        snapshot
    }

    /// A failed download: stay on "available" so the update is still offered and can be retried.
    fn fail_download(&self, app: &AppHandle, message: String) -> UpdateState {
        self.update_and_emit(app, |st| {
            st.status = "available".into();
            st.downloaded_path = None;
            st.progress = None;
            st.downloaded_bytes = 0;
            st.error = Some(message);
            st.error_phase = Some("download".into());
        })
    }

    /// A failed install: "downloaded" (retry the install) while the package is still on disk,
    /// otherwise back to "available" (download again).
    fn fail_install(&self, app: &AppHandle, file_path: &Path, message: String) -> InstallResult {
        let package_exists = file_path.exists();
        self.update_and_emit(app, |st| {
            if package_exists {
                st.status = "downloaded".into();
            } else {
                st.status = "available".into();
                st.downloaded_path = None;
                st.progress = None;
                st.downloaded_bytes = 0;
            }
            st.error = Some(message.clone());
            st.error_phase = Some("install".into());
        });
        InstallResult {
            ok: false,
            error: Some(message),
        }
    }
}

pub fn normalize_version(raw: &str) -> String {
    raw.trim().trim_start_matches(['v', 'V']).to_string()
}

fn parse_semver(raw: &str) -> Option<([u64; 3], Vec<String>)> {
    let cleaned = normalize_version(raw);
    let cleaned = cleaned.split('+').next().unwrap_or("");
    if cleaned.is_empty() {
        return None;
    }
    let (core_part, pre_part) = match cleaned.find('-') {
        Some(idx) => (&cleaned[..idx], &cleaned[idx + 1..]),
        None => (cleaned, ""),
    };
    let parts: Vec<&str> = core_part.split('.').collect();
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    let mut core = [0u64; 3];
    for (idx, part) in parts.iter().enumerate() {
        if part.is_empty() || !part.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        core[idx] = part.parse().ok()?;
    }
    let pre = if pre_part.is_empty() {
        vec![]
    } else {
        pre_part
            .split('.')
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .collect()
    };
    Some((core, pre))
}

pub fn compare_versions(a: &str, b: &str) -> i8 {
    let (Some((ca, pa)), Some((cb, pb))) = (parse_semver(a), parse_semver(b)) else {
        let na = normalize_version(a);
        let nb = normalize_version(b);
        return if na == nb {
            0
        } else if na > nb {
            1
        } else {
            -1
        };
    };

    for i in 0..3 {
        if ca[i] != cb[i] {
            return if ca[i] > cb[i] { 1 } else { -1 };
        }
    }

    if pa.is_empty() && pb.is_empty() {
        return 0;
    }
    if pa.is_empty() {
        return 1;
    }
    if pb.is_empty() {
        return -1;
    }

    let len = pa.len().max(pb.len());
    for i in 0..len {
        match (pa.get(i), pb.get(i)) {
            (None, Some(_)) => return -1,
            (Some(_), None) => return 1,
            (Some(sa), Some(sb)) if sa != sb => {
                let na = sa.parse::<u64>().ok();
                let nb = sb.parse::<u64>().ok();
                return match (na, nb) {
                    (Some(x), Some(y)) => {
                        if x > y {
                            1
                        } else {
                            -1
                        }
                    }
                    (Some(_), None) => -1,
                    (None, Some(_)) => 1,
                    (None, None) => {
                        if sa > sb {
                            1
                        } else {
                            -1
                        }
                    }
                };
            }
            _ => {}
        }
    }
    0
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    compare_versions(candidate, current) > 0
}

pub fn select_tauri_asset(
    assets: &[GitHubReleaseAsset],
    platform: &str,
    arch: &str,
) -> Option<GitHubReleaseAsset> {
    let norm_arch = match arch {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        other => other,
    };
    let find_by = |pred: &dyn Fn(&str) -> bool| -> Option<GitHubReleaseAsset> {
        assets
            .iter()
            .find(|a| pred(&a.name.to_ascii_lowercase()))
            .cloned()
    };

    if platform == "darwin" {
        return find_by(&|n| n.contains("tauri") && n.contains("universal") && n.ends_with(".zip"))
            .or_else(|| {
                find_by(&|n| n.contains("tauri") && n.contains(norm_arch) && n.ends_with(".zip"))
            })
            .or_else(|| {
                find_by(&|n| n.contains("tauri") && n.contains("universal") && n.ends_with(".dmg"))
            })
            .or_else(|| {
                find_by(&|n| n.contains("tauri") && n.contains(norm_arch) && n.ends_with(".dmg"))
            });
    }

    if platform == "win32" {
        return find_by(&|n| !n.contains("electron") && n.ends_with("-setup.exe"))
            .or_else(|| find_by(&|n| n.contains("tauri") && n.ends_with(".exe")));
    }

    None
}

fn is_safe_https_url(url: &str) -> bool {
    url.starts_with("https://")
}

/// The release endpoint can be redirected for local testing, but only in development builds:
/// a packaged app must never take its update source from the environment.
fn dev_update_url_override() -> Option<String> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var("SCREENCHHIAT_UPDATE_URL")
        .ok()
        .filter(|url| !url.trim().is_empty())
}

fn parse_plain_https_url(url: &str) -> Option<reqwest::Url> {
    let parsed = reqwest::Url::parse(url).ok()?;
    let plain = parsed.scheme() == "https"
        && parsed.username().is_empty()
        && parsed.password().is_none()
        && parsed.port().is_none();
    plain.then_some(parsed)
}

/// A page on github.com, the only site the app opens in the browser for updates.
pub fn is_trusted_release_page_url(url: &str) -> bool {
    parse_plain_https_url(url).is_some_and(|u| u.host_str() == Some("github.com"))
}

/// A release asset of this project's own GitHub repository.
pub fn is_trusted_download_url(url: &str) -> bool {
    parse_plain_https_url(url).is_some_and(|u| {
        u.host_str() == Some("github.com")
            && u.path().starts_with(GITHUB_RELEASE_DOWNLOAD_PATH_PREFIX)
    })
}

/// Hosts a release download may be served from after GitHub's redirects.
fn is_trusted_download_host(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|host| host == "github.com" || host.ends_with(".githubusercontent.com"))
}

/// Extracts the hex hash from a GitHub asset digest (`sha256:<64 hex chars>`).
pub fn parse_sha256_digest(digest: &str) -> Option<String> {
    let hex = digest.trim().to_ascii_lowercase();
    let hex = hex.strip_prefix("sha256:")?;
    (hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit())).then(|| hex.to_string())
}

fn iso_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    // Format as ISO-8601 UTC timestamp using civil-from-days algorithm
    let days = (secs / 86400) as i64;
    let sod = secs % 86400;
    let h = sod / 3600;
    let m = (sod % 3600) / 60;
    let s = sod % 60;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };
    format!("{year:04}-{month:02}-{d:02}T{h:02}:{m:02}:{s:02}Z")
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else {
        "linux"
    }
}

pub fn check_for_updates(app: &AppHandle, updater: &Arc<UpdaterState>) -> UpdateState {
    let _guard = updater.check_lock.lock().unwrap();
    // Snapshot before switching to "checking", so a finished download can be recognised below.
    let previous = updater.snapshot();
    if previous.status == "downloading" || previous.status == "installing" {
        return previous;
    }

    let current_version = normalize_version(&app.package_info().version.to_string());
    updater.update_and_emit(app, |st| {
        st.status = "checking".into();
        st.current_version = current_version.clone();
        st.error = None;
        st.error_phase = None;
    });

    match fetch_latest_release(&current_version) {
        Ok(payload) => apply_release(app, updater, &previous, current_version, payload),
        Err(message) => {
            // A failed check must not withdraw an update that is already on offer or downloaded.
            let keep_offer = previous.status == "available" || previous.status == "downloaded";
            updater.update_and_emit(app, |st| {
                st.status = if keep_offer {
                    previous.status.clone()
                } else {
                    "error".into()
                };
                st.checked_at = Some(iso_now());
                st.error = Some(message);
                st.error_phase = Some("check".into());
            })
        }
    }
}

fn fetch_latest_release(current_version: &str) -> Result<GitHubReleasePayload, String> {
    let api_url = dev_update_url_override().unwrap_or_else(|| GITHUB_RELEASES_API_URL.to_string());
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("ScreenCHHIAT/{current_version}"))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "GitHub Releases returned HTTP {}",
            response.status().as_u16()
        ));
    }
    let payload: GitHubReleasePayload = response
        .json()
        .map_err(|e| format!("Invalid release payload: {e}"))?;
    let has_tag = payload
        .tag_name
        .as_deref()
        .is_some_and(|tag| !normalize_version(tag).is_empty());
    if !has_tag {
        return Err("Latest release payload is missing tag_name".into());
    }
    Ok(payload)
}

fn apply_release(
    app: &AppHandle,
    updater: &Arc<UpdaterState>,
    previous: &UpdateState,
    current_version: String,
    payload: GitHubReleasePayload,
) -> UpdateState {
    let dev_override = dev_update_url_override().is_some();
    let latest_version = payload
        .tag_name
        .as_deref()
        .map(normalize_version)
        .unwrap_or_default();
    let release_url = payload
        .html_url
        .filter(|u| is_trusted_release_page_url(u) || (dev_override && is_safe_https_url(u)))
        .unwrap_or_else(|| GITHUB_RELEASES_PAGE_URL.to_string());
    let checked_at = iso_now();

    if !is_newer_version(&current_version, &latest_version) {
        return updater.update_and_emit(app, |st| {
            st.status = "up-to-date".into();
            st.current_version = current_version;
            st.latest_version = Some(latest_version);
            st.release_notes = payload.body;
            st.release_url = Some(release_url);
            st.asset_name = None;
            st.asset_sha256 = None;
            st.download_url = None;
            st.downloaded_path = None;
            st.progress = None;
            st.downloaded_bytes = 0;
            st.total_bytes = 0;
            st.checked_at = Some(checked_at);
            st.error = None;
            st.error_phase = None;
        });
    }

    let assets = payload.assets.unwrap_or_default();
    let asset = select_tauri_asset(&assets, current_platform(), std::env::consts::ARCH);
    let asset_name = asset.as_ref().map(|a| a.name.clone());
    let asset_sha256 = asset
        .as_ref()
        .and_then(|a| a.digest.as_deref())
        .and_then(parse_sha256_digest);
    let asset_size = asset.as_ref().and_then(|a| a.size).unwrap_or(0);
    // Only offer an in-app download for a package from this project's GitHub releases whose
    // published SHA-256 can be verified. Otherwise the UI opens the release page.
    let download_url = asset
        .as_ref()
        .map(|a| a.browser_download_url.clone())
        .filter(|u| {
            if dev_override {
                is_safe_https_url(u)
            } else {
                asset_sha256.is_some() && is_trusted_download_url(u)
            }
        });

    // Keep an already-downloaded file if it is exactly this version's package.
    let already_downloaded = download_url.is_some()
        && previous.latest_version.as_deref() == Some(latest_version.as_str())
        && previous.asset_name == asset_name
        && previous.asset_sha256 == asset_sha256
        && previous
            .downloaded_path
            .as_ref()
            .is_some_and(|p| Path::new(p).exists());

    updater.update_and_emit(app, |st| {
        st.current_version = current_version;
        st.latest_version = Some(latest_version);
        st.release_notes = payload.body;
        st.release_url = Some(release_url);
        st.asset_name = asset_name;
        st.asset_sha256 = asset_sha256;
        st.download_url = download_url;
        if already_downloaded {
            st.status = "downloaded".into();
            st.downloaded_path = previous.downloaded_path.clone();
            st.progress = Some(100);
            st.downloaded_bytes = previous.downloaded_bytes;
            st.total_bytes = previous.total_bytes;
        } else {
            st.status = "available".into();
            st.downloaded_path = None;
            st.progress = None;
            st.downloaded_bytes = 0;
            st.total_bytes = asset_size;
        }
        st.checked_at = Some(checked_at);
        st.error = None;
        st.error_phase = None;
    })
}

pub fn download_update(app: &AppHandle, updater: &Arc<UpdaterState>) -> UpdateState {
    let _guard = updater.download_lock.lock().unwrap();
    let snap = updater.snapshot();

    if snap.status == "downloaded"
        && snap
            .downloaded_path
            .as_ref()
            .map(|p| Path::new(p).exists())
            .unwrap_or(false)
    {
        return snap;
    }

    let (Some(download_url), Some(asset_name), Some(latest_version)) = (
        snap.download_url.clone(),
        snap.asset_name.clone(),
        snap.latest_version.clone(),
    ) else {
        if let Some(url) = snap.release_url.as_deref() {
            let _ = open_external_url(url);
        }
        return snap;
    };

    updater.update_and_emit(app, |st| {
        st.status = "downloading".into();
        st.progress = Some(0);
        st.downloaded_bytes = 0;
        st.error = None;
        st.error_phase = None;
    });

    let safe_name = Path::new(&asset_name)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "update.bin".into());
    let target_dir = std::env::temp_dir()
        .join("screenchhiat-updates")
        .join(&latest_version);
    let target_path = target_dir.join(&safe_name);
    let part_path = target_dir.join(format!("{safe_name}.part"));

    let request = DownloadRequest {
        url: &download_url,
        expected_sha256: snap.asset_sha256.as_deref(),
        fallback_total_bytes: snap.total_bytes,
        user_agent: format!("ScreenCHHIAT/{}", snap.current_version),
        allow_any_host: dev_update_url_override().is_some(),
    };
    let result = fs::create_dir_all(&target_dir)
        .map_err(|e| e.to_string())
        .and_then(|()| {
            download_to_file(&request, &part_path, |downloaded, total_bytes, pct| {
                updater.update_and_emit(app, |st| {
                    st.status = "downloading".into();
                    st.downloaded_bytes = downloaded;
                    st.total_bytes = total_bytes;
                    st.progress = pct;
                });
            })
        })
        .and_then(|done| {
            fs::rename(&part_path, &target_path)
                .map(|()| done)
                .map_err(|e| e.to_string())
        });

    match result {
        Ok((downloaded, total_bytes)) => updater.update_and_emit(app, |st| {
            st.status = "downloaded".into();
            st.downloaded_path = Some(target_path.to_string_lossy().to_string());
            st.downloaded_bytes = downloaded;
            st.total_bytes = if total_bytes > 0 {
                total_bytes
            } else {
                downloaded
            };
            st.progress = Some(100);
            st.error = None;
            st.error_phase = None;
        }),
        Err(message) => {
            let _ = fs::remove_file(&part_path);
            updater.fail_download(app, message)
        }
    }
}

struct DownloadRequest<'a> {
    url: &'a str,
    expected_sha256: Option<&'a str>,
    fallback_total_bytes: u64,
    user_agent: String,
    allow_any_host: bool,
}

/// Streams the package to `part_path`, verifying its origin and SHA-256.
/// Returns `(downloaded_bytes, total_bytes)`.
fn download_to_file(
    request: &DownloadRequest<'_>,
    part_path: &Path,
    mut on_progress: impl FnMut(u64, u64, Option<u8>),
) -> Result<(u64, u64), String> {
    let allow_any_host = request.allow_any_host;
    if !allow_any_host
        && (request.expected_sha256.is_none() || !is_trusted_download_url(request.url))
    {
        return Err("The update package is not a verifiable ScreenCHHIAT release asset".into());
    }

    let redirect_policy = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= 10 {
            attempt.error("too many redirects")
        } else if allow_any_host || is_trusted_download_host(attempt.url()) {
            attempt.follow()
        } else {
            attempt.error("the download was redirected to an untrusted host")
        }
    });
    let client = reqwest::blocking::Client::builder()
        .user_agent(request.user_agent.clone())
        .redirect(redirect_policy)
        .build()
        .map_err(|e| e.to_string())?;

    let mut response = client.get(request.url).send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "Server returned HTTP {}",
            response.status().as_u16()
        ));
    }

    let content_length = response.content_length().unwrap_or(0);
    let total_bytes = if content_length > 0 {
        content_length
    } else {
        request.fallback_total_bytes
    };

    let mut file = fs::File::create(part_path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    let mut last_pct: Option<u8> = None;

    loop {
        let n = response.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        hasher.update(&buf[..n]);
        downloaded += n as u64;
        let pct = if total_bytes > 0 {
            Some(((downloaded.saturating_mul(100)) / total_bytes).min(99) as u8)
        } else {
            None
        };
        if last_emit.elapsed() >= Duration::from_millis(150) || pct != last_pct {
            last_emit = Instant::now();
            last_pct = pct;
            on_progress(downloaded, total_bytes, pct);
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);

    if downloaded == 0 {
        return Err("Downloaded update file is empty".into());
    }
    if content_length > 0 && downloaded != content_length {
        return Err(format!(
            "Incomplete download ({downloaded} of {content_length} bytes received)"
        ));
    }
    if let Some(expected) = request.expected_sha256 {
        let actual: String = hasher
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        if !actual.eq_ignore_ascii_case(expected) {
            return Err("The downloaded file does not match the published SHA-256 checksum".into());
        }
    }
    Ok((downloaded, total_bytes))
}

pub fn resolve_mac_app_bundle(exe_path: &Path) -> Option<PathBuf> {
    let s = exe_path.to_string_lossy();
    let marker = "/Contents/MacOS/";
    let idx = s.find(marker)?;
    let bundle = PathBuf::from(&s[..idx]);
    if bundle.extension().and_then(|e| e.to_str()) == Some("app") {
        Some(bundle)
    } else {
        None
    }
}

#[cfg(target_os = "macos")]
fn find_first_app_bundle(dir: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    let mut subdirs = vec![];
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if path.extension().and_then(|e| e.to_str()) == Some("app") {
                return Some(path);
            }
            subdirs.push(path);
        }
    }
    for sub in subdirs {
        if let Some(found) = find_first_app_bundle(&sub) {
            return Some(found);
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn shell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

pub fn install_update(app: &AppHandle, updater: &Arc<UpdaterState>) -> InstallResult {
    let snap = updater.snapshot();
    let Some(file_path_str) = snap.downloaded_path.clone() else {
        if let Some(url) = snap.release_url.as_deref() {
            let _ = open_external_url(url);
            return InstallResult {
                ok: true,
                error: None,
            };
        }
        return InstallResult {
            ok: false,
            error: Some("No downloaded update package found.".into()),
        };
    };
    let file_path = PathBuf::from(&file_path_str);
    if !file_path.exists() {
        return updater.fail_install(
            app,
            &file_path,
            "The downloaded update file no longer exists.".into(),
        );
    }

    updater.update_and_emit(app, |st| {
        st.status = "installing".into();
        st.error = None;
        st.error_phase = None;
    });

    #[cfg(target_os = "windows")]
    {
        match Command::new(&file_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(_) => {
                let app_clone = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(300));
                    app_clone.exit(0);
                });
                return InstallResult {
                    ok: true,
                    error: None,
                };
            }
            Err(e) => {
                return updater.fail_install(
                    app,
                    &file_path,
                    format!("Could not start the installer ({e})"),
                );
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let current_exe = std::env::current_exe().ok();
        let current_bundle = current_exe.as_deref().and_then(resolve_mac_app_bundle);
        let can_replace = current_bundle
            .as_ref()
            .filter(|_| !cfg!(debug_assertions))
            .and_then(|b| b.parent())
            .map(|parent| {
                let probe = parent.join(format!(".screenchhiat-write-test-{}", std::process::id()));
                match fs::File::create(&probe) {
                    Ok(_) => {
                        let _ = fs::remove_file(&probe);
                        true
                    }
                    Err(_) => false,
                }
            })
            .unwrap_or(false);

        if !can_replace {
            let _ = Command::new("open").arg(&file_path).spawn();
            updater.update_and_emit(app, |st| {
                st.status = "downloaded".into();
            });
            return InstallResult {
                ok: true,
                error: None,
            };
        }

        let current_bundle = current_bundle.unwrap();
        let staging_dir =
            std::env::temp_dir().join(format!("screenchhiat-stage-{}", std::process::id()));
        let _ = fs::remove_dir_all(&staging_dir);
        if let Err(e) = fs::create_dir_all(&staging_dir) {
            return updater.fail_install(app, &file_path, e.to_string());
        }

        let lower = file_path_str.to_ascii_lowercase();
        let extracted_app: Option<PathBuf> = if lower.ends_with(".zip") {
            let ok = Command::new("ditto")
                .args(["-x", "-k", &file_path_str, &staging_dir.to_string_lossy()])
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if ok {
                find_first_app_bundle(&staging_dir)
            } else {
                None
            }
        } else if lower.ends_with(".dmg") {
            let mount_dir = staging_dir.join("mnt");
            let _ = fs::create_dir_all(&mount_dir);
            let attached = Command::new("hdiutil")
                .args([
                    "attach",
                    "-nobrowse",
                    "-quiet",
                    "-mountpoint",
                    &mount_dir.to_string_lossy(),
                    &file_path_str,
                ])
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            let copied = if attached {
                find_first_app_bundle(&mount_dir).and_then(|dmg_app| {
                    let dest = staging_dir.join(dmg_app.file_name()?);
                    let ok = Command::new("ditto")
                        .arg(&dmg_app)
                        .arg(&dest)
                        .status()
                        .map(|s| s.success())
                        .unwrap_or(false);
                    if ok { Some(dest) } else { None }
                })
            } else {
                None
            };
            if attached {
                let _ = Command::new("hdiutil")
                    .args(["detach", "-quiet", &mount_dir.to_string_lossy()])
                    .status();
            }
            copied
        } else {
            None
        };

        let Some(extracted_app) = extracted_app else {
            return updater.fail_install(
                app,
                &file_path,
                "Could not locate ScreenCHHIAT.app inside the downloaded update.".into(),
            );
        };

        let pid = std::process::id();
        let script_path = staging_dir.join("apply-update.sh");
        let backup_path = format!("{}.bak-{pid}", current_bundle.to_string_lossy());
        let script = format!(
            "#!/usr/bin/env bash\n\
             set -euo pipefail\n\
             PID={pid}\n\
             for _ in $(seq 1 100); do\n\
               if ! kill -0 \"$PID\" 2>/dev/null; then break; fi\n\
               sleep 0.2\n\
             done\n\
             TARGET={target}\n\
             SOURCE={source}\n\
             BACKUP={backup}\n\
             STAGING={staging}\n\
             rm -rf \"$BACKUP\"\n\
             mv \"$TARGET\" \"$BACKUP\"\n\
             if mv \"$SOURCE\" \"$TARGET\"; then\n\
               rm -rf \"$BACKUP\"\n\
               open -n \"$TARGET\"\n\
             else\n\
               mv \"$BACKUP\" \"$TARGET\" || true\n\
             fi\n\
             rm -rf \"$STAGING\"\n",
            target = shell_quote(&current_bundle.to_string_lossy()),
            source = shell_quote(&extracted_app.to_string_lossy()),
            backup = shell_quote(&backup_path),
            staging = shell_quote(&staging_dir.to_string_lossy()),
        );

        if let Err(e) = fs::write(&script_path, script) {
            return updater.fail_install(app, &file_path, e.to_string());
        }

        match Command::new("/bin/bash")
            .arg(&script_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(_) => {
                let app_clone = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(250));
                    app_clone.exit(0);
                });
                return InstallResult {
                    ok: true,
                    error: None,
                };
            }
            Err(e) => {
                return updater.fail_install(app, &file_path, e.to_string());
            }
        }
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        if let Some(url) = snap.release_url.as_deref() {
            let _ = open_external_url(url);
        }
        updater.update_and_emit(app, |st| {
            st.status = "downloaded".into();
        });
        InstallResult {
            ok: true,
            error: None,
        }
    }
}

/// Opens a release page in the default browser. Anything that is not a github.com page (or,
/// in development builds with the endpoint override, another https URL) falls back to the
/// project's Releases page, so text from a release payload never reaches a launcher unchecked.
pub fn open_external_url(url: &str) -> Result<(), String> {
    let allowed = is_trusted_release_page_url(url)
        || (dev_update_url_override().is_some() && is_safe_https_url(url));
    // Use the parsed, re-serialised URL: spaces, quotes and the like come out percent-encoded.
    let target = allowed
        .then(|| reqwest::Url::parse(url).ok())
        .flatten()
        .map(String::from)
        .unwrap_or_else(|| GITHUB_RELEASES_PAGE_URL.to_string());

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        // Hand the URL straight to the shell's URL handler. Going through `cmd /C start` would
        // let cmd.exe interpret characters such as `&` and flashes a console window.
        Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &target])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("xdg-open")
            .arg(&target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
