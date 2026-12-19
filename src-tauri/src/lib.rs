mod updater;

use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::PathBuf,
    process::{Command, Stdio},
    sync::{Arc, Mutex, RwLock},
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindowBuilder,
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Monitor {
    index: u32,
    id: String,
    name: String,
    device_name: String,
    is_primary: bool,
    ddc_supported: bool,
    current_input: Option<u32>,
    capabilities: String,
    supported_inputs: Vec<u32>,
    brightness: Option<Range>,
    saved_brightness: Option<u32>,
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
struct Range {
    current: u32,
    max: u32,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BrightnessResult {
    ok: bool,
    monitor_id: String,
    monitor_name: String,
    percent: i32,
    error: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SwitchResult {
    ok: bool,
    monitor_id: String,
    monitor_name: String,
    input_code: u32,
    input_label: String,
    error: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BuiltinDisplay {
    id: String,
    name: String,
    current: u32,
    max: u32,
    saved_brightness: Option<u32>,
}
#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct HotkeyBinding {
    id: String,
    label: String,
    accelerator: String,
    monitor_id: String,
    vcp_code: u32,
    input_code: u32,
    input_label: String,
    enabled: bool,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CycleStep {
    vcp_code: u32,
    input_code: u32,
    label: String,
}
#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct CycleGroup {
    id: String,
    name: String,
    monitor_id: String,
    accelerator: String,
    steps: Vec<CycleStep>,
    enabled: bool,
    last_step_index: Option<usize>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SceneTarget {
    monitor_id: String,
    vcp_code: u32,
    input_code: u32,
    input_label: String,
}
#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ScenePreset {
    id: String,
    name: String,
    accelerator: String,
    targets: Vec<SceneTarget>,
    enabled: bool,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HotkeyStatus {
    id: String,
    accelerator: String,
    registered: bool,
    error: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct AppConfig {
    launch_at_startup: bool,
    start_minimized: bool,
    show_osd: bool,
    osd_duration_ms: u64,
    auto_check_updates: bool,
    ddc_retries: u32,
    ddc_retry_delay_ms: u64,
    favorite_inputs: Vec<u32>,
    monitor_aliases: HashMap<String, String>,
    brightness_preferences: HashMap<String, u32>,
    hotkeys: Vec<HotkeyBinding>,
    cycles: Vec<CycleGroup>,
    scenes: Vec<ScenePreset>,
}
impl Default for AppConfig {
    fn default() -> Self {
        Self {
            launch_at_startup: true,
            start_minimized: true,
            show_osd: true,
            osd_duration_ms: 2200,
            auto_check_updates: true,
            ddc_retries: 2,
            ddc_retry_delay_ms: 150,
            favorite_inputs: vec![0x0f, 0x10, 0x11, 0x12, 0x1b],
            monitor_aliases: HashMap::new(),
            brightness_preferences: HashMap::new(),
            hotkeys: vec![],
            cycles: vec![],
            scenes: vec![],
        }
    }
}
fn sanitize_config(mut config: AppConfig) -> AppConfig {
    let defaults = AppConfig::default();
    if !(500..=8000).contains(&config.osd_duration_ms) {
        config.osd_duration_ms = defaults.osd_duration_ms;
    }
    if !(1..=5).contains(&config.ddc_retries) {
        config.ddc_retries = defaults.ddc_retries;
    }
    if !(30..=1000).contains(&config.ddc_retry_delay_ms) {
        config.ddc_retry_delay_ms = defaults.ddc_retry_delay_ms;
    }
    config
        .brightness_preferences
        .retain(|_, value| *value <= 100);
    config
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OsdPayload {
    title: String,
    subtitle: String,
    badge: Option<String>,
    status: String,
    duration_ms: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    platform: String,
    edition: String,
    is_packaged: bool,
    mock_mode: bool,
}

struct AppState {
    config: Mutex<AppConfig>,
    /// Serialises every change to the config (in memory and on disk). Commands run on
    /// background threads, so a read-modify-write must not interleave with another save.
    config_io: Mutex<()>,
    monitors: Mutex<Vec<Monitor>>,
    statuses: Mutex<Vec<HotkeyStatus>>,
    shortcut_actions: Mutex<HashMap<u32, String>>,
    /// DDC/CI access. Operations on one monitor hold this shared plus that monitor's lock
    /// (see `with_monitor`); a full refresh (`list_monitors`) holds it exclusively, because it
    /// talks to every monitor and then replaces the whole cached list.
    ddc_bus: RwLock<()>,
    monitor_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    updater: Arc<updater::UpdaterState>,
    mock: bool,
    config_path: PathBuf,
}

fn read_config(state: &AppState) -> AppConfig {
    state.config.lock().unwrap().clone()
}
fn monitor_lock(state: &AppState, monitor_id: &str) -> Arc<Mutex<()>> {
    state
        .monitor_locks
        .lock()
        .unwrap()
        .entry(monitor_id.to_string())
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}
/// Runs `f` with exclusive DDC/CI access to one monitor, and never during a full refresh.
/// Update `state.monitors` for that monitor inside `f`, so a refresh cannot overwrite the new
/// value with one it read earlier. Do not call `list_monitors` or `with_monitor` from `f`.
fn with_monitor<T>(state: &AppState, monitor_id: &str, f: impl FnOnce() -> T) -> T {
    let _bus = state.ddc_bus.read().unwrap();
    let lock = monitor_lock(state, monitor_id);
    let _guard = lock.lock().unwrap();
    f()
}
/// Replaces the whole config, e.g. with what the settings UI sent.
fn write_config(state: &AppState, config: AppConfig) -> Result<AppConfig, String> {
    let _io = state.config_io.lock().unwrap();
    persist_config(state, config)
}
/// Changes part of the config. The lock is held across read, modify and write, so a change
/// made on one thread cannot be undone by another thread saving an older copy.
fn update_config(
    state: &AppState,
    mutate: impl FnOnce(&mut AppConfig),
) -> Result<AppConfig, String> {
    let _io = state.config_io.lock().unwrap();
    let mut config = read_config(state);
    mutate(&mut config);
    persist_config(state, config)
}
/// Callers must hold `state.config_io`.
fn persist_config(state: &AppState, config: AppConfig) -> Result<AppConfig, String> {
    let config = sanitize_config(config);
    fs::create_dir_all(state.config_path.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(
        &state.config_path,
        serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let auto_check_changed = {
        let mut current = state.config.lock().unwrap();
        let changed = current.auto_check_updates != config.auto_check_updates;
        *current = config.clone();
        changed
    };
    if auto_check_changed {
        state.updater.wake_auto_check();
    }
    Ok(config)
}
fn helper_path(app: &AppHandle) -> Option<PathBuf> {
    let name = if cfg!(target_os = "windows") {
        "ddc-win.exe"
    } else {
        "ddc-mac"
    };
    let mut candidates = vec![];
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("bin").join(name));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("native").join("bin").join(name));
        candidates.push(cwd.join("..").join("native").join("bin").join(name));
    }
    candidates.into_iter().find(|path| path.exists())
}
const HELPER_TIMEOUT: Duration = Duration::from_secs(12);

fn run_command_with_timeout(mut cmd: Command, timeout: Duration) -> Result<String, String> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let stdout_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stdout_pipe {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let stderr_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stderr_pipe {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => break status,
            None if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = stdout_thread.join();
                let _ = stderr_thread.join();
                return Err("Native DDC helper timed out".into());
            }
            None => std::thread::sleep(Duration::from_millis(15)),
        }
    };

    let stdout = stdout_thread.join().unwrap_or_default();
    let stderr = stderr_thread.join().unwrap_or_default();
    if !status.success() && stdout.is_empty() {
        return Err(String::from_utf8_lossy(&stderr).to_string());
    }
    Ok(String::from_utf8_lossy(&stdout).trim().to_string())
}

fn run_helper(app: &AppHandle, args: &[String]) -> Result<String, String> {
    let path = helper_path(app).ok_or("Native DDC helper is not available")?;
    let mut cmd = Command::new(path);
    cmd.args(args);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    run_command_with_timeout(cmd, HELPER_TIMEOUT)
}
fn mock_monitors() -> Vec<Monitor> {
    vec![
        Monitor {
            index: 0,
            id: "mock-asus-pg32ucdm".into(),
            name: "ASUS ROG Swift OLED PG32UCDM (Demo)".into(),
            device_name: "DISPLAY1".into(),
            is_primary: true,
            ddc_supported: true,
            current_input: Some(0x0f),
            capabilities: "(prot(monitor)type(lcd)vcp(10 12 60(0F 11 12 1A) D6(01 04)))".into(),
            supported_inputs: vec![0x0f, 0x11, 0x12, 0x1a],
            brightness: Some(Range {
                current: 65,
                max: 100,
            }),
            saved_brightness: None,
        },
        Monitor {
            index: 1,
            id: "mock-benq-pd3225u".into(),
            name: "BenQ PD3225U (Demo)".into(),
            device_name: "DISPLAY2".into(),
            is_primary: false,
            ddc_supported: true,
            current_input: Some(0x11),
            capabilities: "(prot(monitor)type(lcd)vcp(10 12 60(0F 11 12 1B) D6(01 04)))".into(),
            supported_inputs: vec![0x0f, 0x11, 0x12, 0x1b],
            brightness: Some(Range {
                current: 65,
                max: 100,
            }),
            saved_brightness: None,
        },
    ]
}
/// Replaces the cached monitor list with what `probe` reports.
/// Exclusive: no per-monitor read or write runs while every monitor is probed, and none can
/// slip in between probing a monitor and storing the new list. `probe` must not call
/// `with_monitor` or `list_monitors`.
fn replace_monitors(
    state: &AppState,
    probe: impl FnOnce() -> Result<Vec<Monitor>, String>,
) -> Result<Vec<Monitor>, String> {
    let _bus = state.ddc_bus.write().unwrap();
    let monitors = probe()?;
    *state.monitors.lock().unwrap() = monitors.clone();
    Ok(monitors)
}
fn list_monitors(app: &AppHandle, state: &AppState) -> Result<Vec<Monitor>, String> {
    replace_monitors(state, || {
        let mut monitors = if state.mock {
            let cached = state.monitors.lock().unwrap().clone();
            if cached.is_empty() {
                mock_monitors()
            } else {
                cached
            }
        } else if cfg!(target_os = "linux") {
            list_linux_monitors()?
        } else {
            serde_json::from_str(&run_helper(app, &["list".into()])?).map_err(|e| e.to_string())?
        };
        let config = read_config(state);
        for monitor in &mut monitors {
            if let Some(alias) = config
                .monitor_aliases
                .get(&monitor.id)
                .filter(|s| !s.trim().is_empty())
            {
                monitor.name = alias.trim().to_string();
            }
            monitor.saved_brightness = config.brightness_preferences.get(&monitor.id).copied();
            monitor.brightness = get_range(app, state, monitor, 0x10);
            if monitor.current_input.is_none() {
                monitor.current_input = get_vcp(app, state, monitor, 0x60);
            }
        }
        Ok(monitors)
    })
}
#[cfg(target_os = "linux")]
fn list_linux_monitors() -> Result<Vec<Monitor>, String> {
    let output = Command::new("ddcutil")
        .args(["detect", "--brief"])
        .output()
        .map_err(|e| format!("ddcutil unavailable: {e}"))?;
    let text = String::from_utf8_lossy(&output.stdout);
    let mut result = vec![];
    for block in text.split("Display ").skip(1) {
        let num = block
            .lines()
            .next()
            .and_then(|s| s.trim().parse::<u32>().ok())
            .unwrap_or(result.len() as u32 + 1);
        let line = |prefix: &str| {
            block
                .lines()
                .find_map(|l| l.trim().strip_prefix(prefix))
                .unwrap_or("")
                .trim()
        };
        let bus = line("I2C bus:");
        let model = line("Model:");
        let vendor = line("Mfg id:");
        let serial = line("Serial number:");
        let identity = if bus.is_empty() {
            format!("{vendor}-{model}-{serial}-{num}")
        } else {
            bus.to_string()
        };
        let id = format!(
            "linux-{}",
            identity
                .to_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                    c
                } else {
                    '-'
                })
                .collect::<String>()
        );
        result.push(Monitor {
            index: num,
            id,
            name: if model.is_empty() {
                format!("External Display {num}")
            } else {
                model.into()
            },
            device_name: if bus.is_empty() {
                format!("ddcutil display {num}")
            } else {
                bus.into()
            },
            is_primary: false,
            ddc_supported: true,
            current_input: None,
            capabilities: String::new(),
            supported_inputs: vec![],
            brightness: None,
            saved_brightness: None,
        });
    }
    Ok(result)
}
#[cfg(not(target_os = "linux"))]
fn list_linux_monitors() -> Result<Vec<Monitor>, String> {
    Ok(vec![])
}
fn get_range(app: &AppHandle, state: &AppState, monitor: &Monitor, code: u32) -> Option<Range> {
    if state.mock {
        return if code == 0x60 {
            monitor.current_input.map(|v| Range {
                current: v,
                max: 255,
            })
        } else if code == 0x10 {
            monitor.brightness.clone()
        } else {
            None
        };
    }
    if cfg!(target_os = "linux") {
        let out = Command::new("ddcutil")
            .args([
                "getvcp",
                &format!("0x{code:x}"),
                "--brief",
                "--display",
                &monitor.index.to_string(),
            ])
            .output()
            .ok()?;
        return parse_vcp_range(&String::from_utf8_lossy(&out.stdout));
    }
    let text = run_helper(
        app,
        &[
            "get".into(),
            monitor.index.to_string(),
            format!("0x{code:x}"),
        ],
    )
    .ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    if value["ok"] == true {
        Some(Range {
            current: value["current"].as_u64()? as u32,
            max: value["max"].as_u64()? as u32,
        })
    } else {
        None
    }
}
fn parse_vcp_range(text: &str) -> Option<Range> {
    if let Some(index) = text.find("current value =") {
        let current_text = &text[index + "current value =".len()..];
        let current = current_text
            .trim_start()
            .split(|c: char| !c.is_ascii_digit())
            .next()?
            .parse::<u32>()
            .ok()?;
        let max_text = text.split_once("max value =")?.1;
        let max = max_text
            .trim_start()
            .split(|c: char| !c.is_ascii_digit())
            .next()?
            .parse::<u32>()
            .ok()?;
        return Some(Range { current, max });
    }
    let tokens: Vec<&str> = text.split_whitespace().collect();
    let index = tokens.iter().position(|token| *token == "C")?;
    Some(Range {
        current: tokens.get(index + 1)?.parse().ok()?,
        max: tokens.get(index + 2)?.parse().ok()?,
    })
}
fn get_vcp(app: &AppHandle, state: &AppState, monitor: &Monitor, code: u32) -> Option<u32> {
    get_range(app, state, monitor, code).map(|v| v.current)
}
fn update_mock_monitor(
    monitors: &mut [Monitor],
    monitor_id: &str,
    code: u32,
    value: u32,
) -> Result<(), String> {
    let monitor = monitors
        .iter_mut()
        .find(|monitor| monitor.id == monitor_id)
        .ok_or_else(|| "Mock monitor not found".to_string())?;
    match code {
        0x60 => monitor.current_input = Some(value),
        0x10 => {
            monitor.brightness = Some(Range {
                current: value,
                max: 100,
            })
        }
        _ => {}
    }
    Ok(())
}
fn set_vcp(
    app: &AppHandle,
    state: &AppState,
    monitor: &Monitor,
    code: u32,
    value: u32,
) -> Result<(), String> {
    if state.mock {
        return update_mock_monitor(
            &mut state.monitors.lock().unwrap(),
            &monitor.id,
            code,
            value,
        );
    }
    if cfg!(target_os = "linux") {
        let config = read_config(state);
        let mut last_error = String::from("ddcutil could not set the monitor value");
        for attempt in 0..config.ddc_retries {
            match Command::new("ddcutil")
                .args([
                    "setvcp",
                    &format!("0x{code:x}"),
                    &value.to_string(),
                    "--display",
                    &monitor.index.to_string(),
                ])
                .output()
            {
                Ok(output) if output.status.success() => return Ok(()),
                Ok(output) => last_error = String::from_utf8_lossy(&output.stderr).to_string(),
                Err(error) => last_error = error.to_string(),
            }
            if attempt + 1 < config.ddc_retries {
                std::thread::sleep(std::time::Duration::from_millis(config.ddc_retry_delay_ms));
            }
        }
        return Err(last_error);
    }
    let config = read_config(state);
    let text = run_helper(
        app,
        &[
            "set".into(),
            monitor.index.to_string(),
            format!("0x{code:x}"),
            format!("0x{value:x}"),
            config.ddc_retries.to_string(),
            config.ddc_retry_delay_ms.to_string(),
        ],
    )?;
    let response: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if response["ok"] == true {
        Ok(())
    } else {
        Err(response["error"]
            .as_str()
            .unwrap_or("Monitor rejected the request")
            .into())
    }
}
fn label_for(code: u32) -> String {
    let label = match code {
        0x01 => "VGA 1 (D-Sub / Analog)",
        0x02 => "VGA 2 (Analog 2)",
        0x03 => "DVI 1",
        0x04 => "DVI 2",
        0x05 => "Composite Video 1",
        0x06 => "Composite Video 2",
        0x07 => "S-Video 1",
        0x08 => "S-Video 2",
        0x09 => "Tuner 1",
        0x0a => "Tuner 2",
        0x0b => "Tuner 3",
        0x0c => "Component Video 1 (YPbPr)",
        0x0d => "Component Video 2",
        0x0e => "Component Video 3",
        0x0f => "DisplayPort 1",
        0x10 => "DisplayPort 2",
        0x11 => "HDMI 1",
        0x12 => "HDMI 2",
        0x13 => "HDMI 3",
        0x14 => "DisplayPort 3 / HDMI 4 (Alt)",
        0x15 => "Vendor Input 0x15 (DP 3 / Thunderbolt)",
        0x16 => "Vendor Input 0x16 (HDMI 3 / USB-C Alt)",
        0x17 => "Vendor Input 0x17",
        0x18 => "Vendor Input 0x18",
        0x19 => "USB-C / Thunderbolt (LG / Samsung)",
        0x1a => "USB-C 2 (Alt)",
        0x1b => "USB-C (Standard / Dell / BenQ / Lenovo / HP)",
        0x1c => "USB-C (ASUS / MSI)",
        0xd0 => "LG USB-C 1 (Vendor 0xD0)",
        0xd1 => "LG USB-C 2 (Vendor 0xD1)",
        0xd2 => "LG Thunderbolt (Vendor 0xD2)",
        0x010f => "High-Byte DisplayPort 1 (0x010F)",
        0x0111 => "High-Byte HDMI 1 (0x0111)",
        0x0112 => "High-Byte HDMI 2 (0x0112)",
        _ if code > 0xff && matches!(code & 0xff, 0x0f..=0x1c) => {
            return format!("{} (0x{code:04X})", label_for(code & 0xff));
        }
        _ if code > 0xff => return format!("Custom Input (0x{code:04X})"),
        _ => return format!("Custom Input (0x{code:02X})"),
    };
    label.into()
}
fn short_label_for(code: u32) -> String {
    match code {
        0x0f => "DP 1".into(),
        0x10 => "DP 2".into(),
        0x11 => "HDMI 1".into(),
        0x12 => "HDMI 2".into(),
        0x13 => "HDMI 3".into(),
        0x14 => "DP 3 / HDMI 4".into(),
        0x1b => "USB-C".into(),
        0x19 => "USB-C (0x19)".into(),
        0x1a => "USB-C 2".into(),
        0x1c => "USB-C (0x1C)".into(),
        0xd0 => "LG USB-C 1".into(),
        0xd1 => "LG USB-C 2".into(),
        0xd2 => "LG TB".into(),
        0x010f => "DP 1 (Hi)".into(),
        0x0111 => "HDMI 1 (Hi)".into(),
        0x0112 => "HDMI 2 (Hi)".into(),
        _ if code > 0xff => short_label_for(code & 0xff),
        _ => label_for(code),
    }
}
fn is_safe_backlight_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains("..")
        && PathBuf::from(name)
            .file_name()
            .and_then(|part| part.to_str())
            == Some(name)
}
fn next_cycle_index(
    steps: &[CycleStep],
    current: Option<u32>,
    last: Option<usize>,
) -> Option<usize> {
    if steps.is_empty() {
        return None;
    }
    Some(
        steps
            .iter()
            .position(|step| Some(step.input_code) == current)
            .map(|index| (index + 1) % steps.len())
            .unwrap_or_else(|| (last.unwrap_or(steps.len() - 1) + 1) % steps.len()),
    )
}
fn show_osd(app: &AppHandle, payload: OsdPayload) {
    let win = if let Some(w) = app.get_webview_window("osd") {
        w
    } else {
        match WebviewWindowBuilder::new(app, "osd", WebviewUrl::App("osd.html".into()))
            .title("ScreenCHHIAT OSD")
            .inner_size(420.0, 104.0)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .visible(false)
            .shadow(false)
            .build()
        {
            Ok(w) => w,
            Err(e) => {
                eprintln!("OSD: {e}");
                return;
            }
        }
    };
    let _ = win.set_ignore_cursor_events(true);
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor();
        let position = monitor.position();
        let size = monitor.size();
        let x = position.x + ((size.width as f64 / scale - 420.0) / 2.0 * scale) as i32;
        let y = position.y + ((size.height as f64 / scale - 152.0) * scale) as i32;
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
    let _ = win.show();
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(120));
        if let Some(w) = app.get_webview_window("osd") {
            let _ = w.emit("osd:show", payload.clone());
        }
        std::thread::sleep(std::time::Duration::from_millis(
            payload.duration_ms.max(600),
        ));
        if let Some(w) = app.get_webview_window("osd") {
            let _ = w.hide();
        }
    });
}
fn emit_config(app: &AppHandle, state: &AppState) {
    let _ = app.emit("config:updated", read_config(state));
    let _ = app.emit(
        "hotkey:statuses-updated",
        state.statuses.lock().unwrap().clone(),
    );
}
fn refresh_and_emit(app: &AppHandle, state: &AppState) -> Result<Vec<Monitor>, String> {
    list_monitors(app, state)?;
    // Send what is cached now rather than this refresh's own result: another operation may
    // have finished in the meantime, and the UI should never be handed the older picture.
    let list = state.monitors.lock().unwrap().clone();
    let _ = app.emit("monitors:updated", list.clone());
    let _ = rebuild_tray(app, state);
    Ok(list)
}

#[tauri::command]
async fn get_monitors(app: AppHandle) -> Result<Vec<Monitor>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let cached = state.monitors.lock().unwrap().clone();
        if cached.is_empty() {
            list_monitors(&app, &state).unwrap_or_default()
        } else {
            cached
        }
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn refresh_monitors(app: AppHandle) -> Result<Vec<Monitor>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        refresh_and_emit(&app, &state)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn switch_input(
    app: AppHandle,
    monitor_id: String,
    input_code: u32,
    vcp_code: Option<u32>,
    input_label: Option<String>,
) -> Result<SwitchResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        switch_input_impl(
            &app,
            &state,
            monitor_id,
            input_code,
            vcp_code,
            input_label,
            true,
        )
    })
    .await
    .map_err(|e| e.to_string())
}
fn switch_input_impl(
    app: &AppHandle,
    state: &AppState,
    monitor_id: String,
    input_code: u32,
    vcp_code: Option<u32>,
    input_label: Option<String>,
    show_notification: bool,
) -> SwitchResult {
    let monitors = state.monitors.lock().unwrap().clone();
    let monitor = monitors
        .into_iter()
        .find(|m| m.id == monitor_id)
        .or_else(|| {
            list_monitors(&app, &state)
                .ok()?
                .into_iter()
                .find(|m| m.id == monitor_id)
        });
    let label = input_label
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| label_for(input_code));
    let Some(m) = monitor else {
        return SwitchResult {
            ok: false,
            monitor_id: monitor_id.clone(),
            monitor_name: monitor_id,
            input_code,
            input_label: label,
            error: Some("Monitor not connected".into()),
        };
    };
    let result = with_monitor(state, &m.id, || {
        let result = set_vcp(app, state, &m, vcp_code.unwrap_or(0x60), input_code);
        if result.is_ok() && vcp_code.unwrap_or(0x60) == 0x60 {
            if let Some(mm) = state
                .monitors
                .lock()
                .unwrap()
                .iter_mut()
                .find(|x| x.id == m.id)
            {
                mm.current_input = Some(input_code)
            }
        }
        result
    });
    let ok = result.is_ok();
    let error = result.err();
    let cfg = read_config(state);
    if show_notification && cfg.show_osd {
        show_osd(
            app,
            OsdPayload {
                title: if ok {
                    label.clone()
                } else {
                    "Input Switch Failed".into()
                },
                subtitle: if ok {
                    m.name.clone()
                } else {
                    error.clone().unwrap_or(m.name.clone())
                },
                badge: Some(if ok {
                    format!("0x{input_code:02X}")
                } else {
                    "ERR".into()
                }),
                status: if ok { "success" } else { "error" }.into(),
                duration_ms: cfg.osd_duration_ms,
            },
        );
    }
    let _ = refresh_and_emit(app, state);
    SwitchResult {
        ok,
        monitor_id: m.id,
        monitor_name: m.name,
        input_code,
        input_label: label,
        error,
    }
}
#[tauri::command]
async fn set_brightness(
    app: AppHandle,
    monitor_id: String,
    percent: i32,
) -> Result<BrightnessResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let monitor = state
            .monitors
            .lock()
            .unwrap()
            .iter()
            .find(|m| m.id == monitor_id)
            .cloned();
        let Some(m) = monitor else {
            return BrightnessResult {
                ok: false,
                monitor_id: monitor_id.clone(),
                monitor_name: monitor_id,
                percent,
                error: Some("Monitor not connected".into()),
            };
        };
        let Some(range) = m.brightness.clone() else {
            return BrightnessResult {
                ok: false,
                monitor_id: m.id,
                monitor_name: m.name,
                percent,
                error: Some("Brightness control is unsupported".into()),
            };
        };
        let bounded = percent.clamp(0, 100) as u32;
        let level = (bounded * range.max + 50) / 100;
        // The preference and the cached monitor are updated under the monitor lock too, so a
        // refresh running alongside cannot put the previous brightness back.
        let (result, actual) = with_monitor(&state, &m.id, || {
            let result = set_vcp(&app, &state, &m, 0x10, level);
            let updated_range = if result.is_ok() {
                get_range(&app, &state, &m, 0x10)
            } else {
                None
            };
            let actual = updated_range
                .as_ref()
                .map(|r| (r.current * 100 / r.max.max(1)) as u32)
                .unwrap_or(bounded);
            if result.is_ok() {
                let _ = update_config(&state, |cfg| {
                    cfg.brightness_preferences.insert(m.id.clone(), actual);
                });
                if let Some(monitor) = state
                    .monitors
                    .lock()
                    .unwrap()
                    .iter_mut()
                    .find(|x| x.id == m.id)
                {
                    monitor.brightness = updated_range.or(Some(Range {
                        current: level,
                        max: range.max,
                    }));
                    monitor.saved_brightness = Some(actual);
                }
            }
            (result, actual)
        });
        if result.is_ok() {
            let _ = app.emit("monitors:updated", state.monitors.lock().unwrap().clone());
            let _ = app.emit("config:updated", read_config(&state));
        }
        let ok = result.is_ok();
        BrightnessResult {
            ok,
            monitor_id: m.id,
            monitor_name: m.name,
            percent: if ok { actual as i32 } else { bounded as i32 },
            error: result.err(),
        }
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn get_builtin_displays(app: AppHandle) -> Result<Vec<BuiltinDisplay>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        builtin_list(&app, &state)
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn set_builtin_brightness(
    app: AppHandle,
    display_id: String,
    percent: i32,
) -> Result<BrightnessResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let value = percent.clamp(0, 100) as u32;
        #[cfg(target_os = "linux")]
        let result = {
            let name = display_id.strip_prefix("linux-backlight:").unwrap_or("");
            let device_name = PathBuf::from(name);
            let path = PathBuf::from("/sys/class/backlight").join(&device_name);
            if !is_safe_backlight_name(name) {
                Err("Unknown backlight device".into())
            } else {
                fs::read_to_string(path.join("max_brightness"))
                    .map_err(|e| e.to_string())
                    .and_then(|s| s.trim().parse::<u32>().map_err(|e| e.to_string()))
                    .and_then(|max| {
                        fs::write(
                            path.join("brightness"),
                            ((value * max + 50) / 100).to_string(),
                        )
                        .map_err(|e| e.to_string())
                    })
            }
        };
        #[cfg(not(target_os = "linux"))]
        let helper_result = run_helper(
            &app,
            &[
                "brightness-set".into(),
                display_id.clone(),
                value.to_string(),
            ],
        )
        .and_then(|s| {
            let v: serde_json::Value = serde_json::from_str(&s).map_err(|e| e.to_string())?;
            if v["ok"] == true {
                Ok(v["name"].as_str().unwrap_or(&display_id).to_string())
            } else {
                Err(v["error"]
                    .as_str()
                    .unwrap_or("Brightness control failed")
                    .into())
            }
        });
        #[cfg(target_os = "linux")]
        let helper_result = result.map(|()| display_id.clone());
        let result = helper_result;
        let name = result
            .as_ref()
            .cloned()
            .unwrap_or_else(|_| display_id.clone());
        if result.is_ok() {
            let _ = update_config(&state, |config| {
                config
                    .brightness_preferences
                    .insert(display_id.clone(), value);
            });
            let _ = app.emit("display:builtin-updated", builtin_list(&app, &state));
            let _ = app.emit("config:updated", read_config(&state));
        }
        BrightnessResult {
            ok: result.is_ok(),
            monitor_id: display_id,
            monitor_name: name,
            percent: value as i32,
            error: result.err(),
        }
    })
    .await
    .map_err(|e| e.to_string())
}
#[cfg(target_os = "linux")]
fn builtin_list(_app: &AppHandle, state: &AppState) -> Vec<BuiltinDisplay> {
    let Ok(entries) = fs::read_dir("/sys/class/backlight") else {
        return vec![];
    };
    entries
        .flatten()
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().to_string();
            let current = fs::read_to_string(e.path().join("brightness"))
                .ok()?
                .trim()
                .parse()
                .ok()?;
            let max = fs::read_to_string(e.path().join("max_brightness"))
                .ok()?
                .trim()
                .parse()
                .ok()?;
            Some(BuiltinDisplay {
                id: format!("linux-backlight:{id}"),
                name: id.clone(),
                current,
                max,
                saved_brightness: read_config(state)
                    .brightness_preferences
                    .get(&format!("linux-backlight:{id}"))
                    .copied(),
            })
        })
        .collect()
}
#[cfg(not(target_os = "linux"))]
fn builtin_list(app: &AppHandle, state: &AppState) -> Vec<BuiltinDisplay> {
    run_helper(app, &["brightness-list".into()])
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<BuiltinDisplay>>(&s).ok())
        .unwrap_or_default()
        .into_iter()
        .map(|mut d| {
            d.saved_brightness = read_config(state)
                .brightness_preferences
                .get(&d.id)
                .copied();
            d
        })
        .collect()
}

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> AppConfig {
    read_config(&state)
}
#[tauri::command]
fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    next: AppConfig,
) -> Result<serde_json::Value, String> {
    let cfg = write_config(&state, next)?;
    let statuses = register_shortcuts(&app, &state, &cfg);
    apply_autostart(&app, cfg.launch_at_startup);
    let _ = app.emit("config:updated", cfg.clone());
    let _ = app.emit("hotkey:statuses-updated", statuses.clone());
    let app_bg = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_bg.state::<AppState>();
        let _ = refresh_and_emit(&app_bg, &state);
    });
    Ok(serde_json::json!({"config":cfg,"hotkeyStatuses":statuses}))
}
#[tauri::command]
fn export_config(state: State<'_, AppState>) -> String {
    serde_json::to_string_pretty(&read_config(&state)).unwrap_or_else(|_| "{}".into())
}
#[tauri::command]
fn import_config(
    app: AppHandle,
    state: State<'_, AppState>,
    json_text: String,
) -> serde_json::Value {
    match serde_json::from_str::<AppConfig>(&json_text) {
        Ok(cfg) => match write_config(&state, cfg) {
            Ok(cfg) => {
                let statuses = register_shortcuts(&app, &state, &cfg);
                apply_autostart(&app, cfg.launch_at_startup);
                emit_config(&app, &state);
                let app_bg = app.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let state = app_bg.state::<AppState>();
                    let _ = refresh_and_emit(&app_bg, &state);
                });
                serde_json::json!({"ok":true,"config":cfg,"hotkeyStatuses":statuses})
            }
            Err(e) => serde_json::json!({"ok":false,"error":e}),
        },
        Err(e) => serde_json::json!({"ok":false,"error":e.to_string()}),
    }
}
#[tauri::command]
fn get_hotkey_statuses(state: State<'_, AppState>) -> Vec<HotkeyStatus> {
    state.statuses.lock().unwrap().clone()
}
#[tauri::command]
fn test_osd(app: AppHandle, state: State<'_, AppState>) {
    let c = read_config(&state);
    show_osd(
        &app,
        OsdPayload {
            title: "DisplayPort 1".into(),
            subtitle: "ScreenCHHIAT OSD Preview".into(),
            badge: Some("0x0F".into()),
            status: "info".into(),
            duration_ms: c.osd_duration_ms,
        },
    );
}
#[tauri::command]
fn get_app_info(app: AppHandle, state: State<'_, AppState>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: if cfg!(target_os = "macos") {
            "darwin"
        } else if cfg!(target_os = "windows") {
            "win32"
        } else {
            "linux"
        }
        .into(),
        edition: "tauri".into(),
        is_packaged: !cfg!(debug_assertions),
        mock_mode: state.mock,
    }
}
#[tauri::command]
fn get_update_state(state: State<'_, AppState>) -> updater::UpdateState {
    state.updater.snapshot()
}
#[tauri::command]
async fn check_for_updates(app: AppHandle) -> Result<updater::UpdateState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let next = updater::check_for_updates(&app, &state.updater);
        let _ = rebuild_tray(&app, &state);
        next
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn download_update(app: AppHandle) -> Result<updater::UpdateState, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let next = updater::download_update(&app, &state.updater);
        let _ = rebuild_tray(&app, &state);
        next
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<updater::InstallResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        updater::install_update(&app, &state.updater)
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
fn open_release_page(state: State<'_, AppState>) -> Result<(), String> {
    let snap = state.updater.snapshot();
    let url = snap
        .release_url
        .as_deref()
        .unwrap_or(updater::GITHUB_RELEASES_PAGE_URL);
    updater::open_external_url(url)
}
fn trigger_cycle_impl(app: &AppHandle, state: &AppState, cycle_id: String) -> Option<SwitchResult> {
    let cfg = read_config(state);
    let cycle = cfg.cycles.iter().find(|c| c.id == cycle_id)?.clone();
    if cycle.steps.is_empty() {
        return None;
    }
    let monitor = state
        .monitors
        .lock()
        .unwrap()
        .iter()
        .find(|m| m.id == cycle.monitor_id)
        .cloned();
    let current =
        monitor.and_then(|m| with_monitor(state, &m.id, || get_vcp(app, state, &m, 0x60)));
    let next = next_cycle_index(&cycle.steps, current, cycle.last_step_index)?;
    let step = &cycle.steps[next];
    let res = switch_input_impl(
        app,
        state,
        cycle.monitor_id.clone(),
        step.input_code,
        Some(step.vcp_code),
        Some(step.label.clone()),
        false,
    );
    if res.ok {
        let _ = update_config(state, |c| {
            if let Some(g) = c.cycles.iter_mut().find(|x| x.id == cycle_id) {
                g.last_step_index = Some(next)
            }
        });
        emit_config(app, state);
        let _ = rebuild_tray(app, state);
    }
    if cfg.show_osd {
        show_osd(
            app,
            OsdPayload {
                title: if res.ok {
                    step.label.clone()
                } else {
                    "Cycle Switch Failed".into()
                },
                subtitle: format!(
                    "{} · {} ({}/{})",
                    res.monitor_name,
                    cycle.name,
                    next + 1,
                    cycle.steps.len()
                ),
                badge: Some(if res.ok {
                    format!("0x{:02X}", step.input_code)
                } else {
                    "ERR".into()
                }),
                status: if res.ok { "success" } else { "error" }.into(),
                duration_ms: cfg.osd_duration_ms,
            },
        )
    }
    Some(res)
}

#[tauri::command]
async fn trigger_cycle(app: AppHandle, cycle_id: String) -> Result<Option<SwitchResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        trigger_cycle_impl(&app, &state, cycle_id)
    })
    .await
    .map_err(|e| e.to_string())
}

fn trigger_scene_impl(app: &AppHandle, state: &AppState, scene_id: String) -> Vec<SwitchResult> {
    let cfg = read_config(state);
    let Some(scene) = cfg.scenes.iter().find(|s| s.id == scene_id).cloned() else {
        return vec![];
    };
    let mut out = vec![];
    for target in scene.targets {
        out.push(switch_input_impl(
            app,
            state,
            target.monitor_id,
            target.input_code,
            Some(target.vcp_code),
            Some(target.input_label),
            false,
        ));
    }
    if cfg.show_osd {
        let all = out.iter().all(|r| r.ok);
        show_osd(
            app,
            OsdPayload {
                title: if all {
                    format!("Scene: {}", scene.name)
                } else {
                    format!("Scene Partial Failure: {}", scene.name)
                },
                subtitle: out
                    .iter()
                    .map(|r| {
                        format!(
                            "{}: {}",
                            r.monitor_name,
                            if r.ok {
                                r.input_label.clone()
                            } else {
                                "Failed".into()
                            }
                        )
                    })
                    .collect::<Vec<_>>()
                    .join(" · "),
                badge: Some(format!(
                    "{}/{}",
                    out.iter().filter(|r| r.ok).count(),
                    out.len()
                )),
                status: if all { "success" } else { "error" }.into(),
                duration_ms: cfg.osd_duration_ms,
            },
        );
    }
    out
}

#[tauri::command]
async fn trigger_scene(app: AppHandle, scene_id: String) -> Result<Vec<SwitchResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        trigger_scene_impl(&app, &state, scene_id)
    })
    .await
    .map_err(|e| e.to_string())
}

fn parse_shortcut(acc: &str) -> Result<tauri_plugin_global_shortcut::Shortcut, String> {
    let normalized = acc
        .split('+')
        .map(|part| {
            let trimmed = part.trim();
            if trimmed.eq_ignore_ascii_case("Return") {
                "Enter"
            } else {
                trimmed
            }
        })
        .collect::<Vec<_>>()
        .join("+");
    normalized
        .parse::<tauri_plugin_global_shortcut::Shortcut>()
        .map_err(|error| error.to_string())
}

fn register_shortcuts(app: &AppHandle, state: &AppState, cfg: &AppConfig) -> Vec<HotkeyStatus> {
    let _ = app.global_shortcut().unregister_all();
    state.shortcut_actions.lock().unwrap().clear();
    let mut statuses = vec![];
    let mut used = std::collections::HashSet::new();
    let mut all: Vec<(String, String)> = vec![];
    for h in &cfg.hotkeys {
        if h.enabled {
            all.push((h.id.clone(), h.accelerator.clone()))
        }
    }
    for c in &cfg.cycles {
        if c.enabled && !c.steps.is_empty() {
            all.push((c.id.clone(), c.accelerator.clone()))
        }
    }
    for s in &cfg.scenes {
        if s.enabled && !s.targets.is_empty() {
            all.push((s.id.clone(), s.accelerator.clone()))
        }
    }
    for (id, acc) in all {
        let norm = acc.to_lowercase();
        let error = if acc.trim().is_empty() {
            Some("Shortcut is empty".into())
        } else if !used.insert(norm) {
            Some("Duplicate shortcut already assigned in app".into())
        } else {
            match parse_shortcut(&acc) {
                Ok(shortcut) => match app.global_shortcut().register(shortcut.clone()) {
                    Ok(()) => {
                        state
                            .shortcut_actions
                            .lock()
                            .unwrap()
                            .insert(shortcut.id(), id.clone());
                        None
                    }
                    Err(error) => Some(error.to_string()),
                },
                Err(error) => Some(error),
            }
        };
        statuses.push(HotkeyStatus {
            id,
            accelerator: acc,
            registered: error.is_none(),
            error,
        });
    }
    *state.statuses.lock().unwrap() = statuses.clone();
    statuses
}
fn apply_autostart(app: &AppHandle, enabled: bool) {
    if cfg!(debug_assertions) {
        return;
    }
    let manager = app.autolaunch();
    if enabled {
        let _ = manager.enable();
    } else {
        let _ = manager.disable();
    }
}
fn execute_hotkey_action(app: AppHandle, action_id: String) {
    let state = app.state::<AppState>();
    let cfg = read_config(&state);
    if let Some(binding) = cfg
        .hotkeys
        .iter()
        .find(|item| item.enabled && item.id == action_id)
        .cloned()
    {
        let _ = switch_input_impl(
            &app,
            &state,
            binding.monitor_id,
            binding.input_code,
            Some(binding.vcp_code),
            Some(binding.input_label),
            true,
        );
        return;
    }
    if cfg
        .cycles
        .iter()
        .any(|item| item.enabled && item.id == action_id)
    {
        let _ = trigger_cycle_impl(&app, &state, action_id);
        return;
    }
    if cfg
        .scenes
        .iter()
        .any(|item| item.enabled && item.id == action_id)
    {
        let _ = trigger_scene_impl(&app, &state, action_id);
    }
}
fn handle_shortcut(
    app: &AppHandle,
    shortcut: &tauri_plugin_global_shortcut::Shortcut,
    event: tauri_plugin_global_shortcut::ShortcutEvent,
) {
    if event.state() == ShortcutState::Pressed {
        let state = app.state::<AppState>();
        if let Some(action_id) = state
            .shortcut_actions
            .lock()
            .unwrap()
            .get(&shortcut.id())
            .cloned()
        {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                execute_hotkey_action(app, action_id);
            });
        }
    }
}
fn show_main_window(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn rebuild_tray(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
    let config = read_config(state);
    let monitors = state.monitors.lock().unwrap().clone();
    let mut items: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = Vec::new();
    if monitors.is_empty() {
        items.push(Box::new(MenuItem::with_id(
            app,
            "no-monitors",
            "No DDC/CI Monitors Detected",
            false,
            None::<&str>,
        )?));
    } else {
        for monitor in monitors {
            let mut codes = monitor.supported_inputs.clone();
            codes.extend(config.favorite_inputs.iter().copied());
            if let Some(current) = monitor.current_input {
                codes.push(current);
            }
            codes.sort_unstable();
            codes.dedup();
            let mut choices: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = Vec::new();
            for code in codes {
                let option = label_for(code);
                let hotkey = config
                    .hotkeys
                    .iter()
                    .find(|h| h.enabled && h.monitor_id == monitor.id && h.input_code == code)
                    .map(|h| format!("  [{}]", h.accelerator))
                    .unwrap_or_default();
                let current = if monitor.current_input == Some(code) {
                    "✓ "
                } else {
                    ""
                };
                choices.push(Box::new(MenuItem::with_id(
                    app,
                    format!("input|{}|{code}", monitor.id),
                    format!("{current}{option} (0x{code:02X}){hotkey}"),
                    true,
                    None::<&str>,
                )?));
            }
            let current_label = monitor
                .current_input
                .map(short_label_for)
                .unwrap_or_else(|| "Unknown".into());
            let submenu = Submenu::with_items(
                app,
                format!("{} ({current_label})", monitor.name),
                true,
                &choices.iter().map(|v| v.as_ref()).collect::<Vec<_>>(),
            )?;
            items.push(Box::new(submenu));
        }
    }
    if !config.cycles.is_empty() {
        items.push(Box::new(PredefinedMenuItem::separator(app)?));
        let entries: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = config
            .cycles
            .iter()
            .map(|c| {
                MenuItem::with_id(
                    app,
                    format!("cycle|{}", c.id),
                    format!(
                        "{}{}",
                        c.name,
                        if c.accelerator.is_empty() {
                            String::new()
                        } else {
                            format!("  [{}]", c.accelerator)
                        }
                    ),
                    true,
                    None::<&str>,
                )
                .map(|v| Box::new(v) as Box<dyn IsMenuItem<tauri::Wry>>)
            })
            .collect::<tauri::Result<_>>()?;
        let submenu = Submenu::with_items(
            app,
            "Cycle Groups",
            true,
            &entries.iter().map(|v| v.as_ref()).collect::<Vec<_>>(),
        )?;
        items.push(Box::new(submenu));
    }
    if !config.scenes.is_empty() {
        items.push(Box::new(PredefinedMenuItem::separator(app)?));
        let entries: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = config
            .scenes
            .iter()
            .map(|s| {
                MenuItem::with_id(
                    app,
                    format!("scene|{}", s.id),
                    format!(
                        "{}{}",
                        s.name,
                        if s.accelerator.is_empty() {
                            String::new()
                        } else {
                            format!("  [{}]", s.accelerator)
                        }
                    ),
                    true,
                    None::<&str>,
                )
                .map(|v| Box::new(v) as Box<dyn IsMenuItem<tauri::Wry>>)
            })
            .collect::<tauri::Result<_>>()?;
        let submenu = Submenu::with_items(
            app,
            "Multi-Monitor Scenes",
            true,
            &entries.iter().map(|v| v.as_ref()).collect::<Vec<_>>(),
        )?;
        items.push(Box::new(submenu));
    }
    items.push(Box::new(PredefinedMenuItem::separator(app)?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "refresh",
        "Refresh Monitors",
        true,
        None::<&str>,
    )?));
    items.push(Box::new(CheckMenuItem::with_id(
        app,
        "startup",
        "Launch at Startup",
        true,
        config.launch_at_startup,
        None::<&str>,
    )?));
    let update_label = match state.updater.available_version() {
        Some(v) => format!("Update Available (v{v})…"),
        None => "Check for Updates…".into(),
    };
    items.push(Box::new(MenuItem::with_id(
        app,
        "check_updates",
        update_label,
        true,
        None::<&str>,
    )?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "open",
        "Screen Controls…",
        true,
        None::<&str>,
    )?));
    items.push(Box::new(PredefinedMenuItem::separator(app)?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "quit",
        "Quit ScreenCHHIAT",
        true,
        None::<&str>,
    )?));
    let refs: Vec<&dyn IsMenuItem<tauri::Wry>> = items.iter().map(|item| item.as_ref()).collect();
    let menu = Menu::with_items(app, &refs)?;
    if let Some(tray) = app.tray_by_id("screenchhiat") {
        tray.set_menu(Some(menu))?;
    }
    Ok(())
}

pub fn run() {
    let shortcut_plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(handle_shortcut)
        .build();
    tauri::Builder::default()
        .plugin(shortcut_plugin)
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    #[cfg(target_os = "macos")]
                    let _ = window
                        .app_handle()
                        .set_activation_policy(tauri::ActivationPolicy::Accessory);
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            let path = dir.join("config.json");
            let config = fs::read(&path)
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
            let state = AppState {
                config: Mutex::new(config),
                config_io: Mutex::new(()),
                monitors: Mutex::new(vec![]),
                statuses: Mutex::new(vec![]),
                shortcut_actions: Mutex::new(HashMap::new()),
                ddc_bus: RwLock::new(()),
                monitor_locks: Mutex::new(HashMap::new()),
                updater: Arc::new(updater::UpdaterState::new(
                    app.package_info().version.to_string(),
                )),
                mock: std::env::var("MOCK_DDC").as_deref() == Ok("1"),
                config_path: path,
            };
            let cfg = read_config(&state);
            app.manage(state);
            let state = app.state::<AppState>();
            apply_autostart(app.handle(), cfg.launch_at_startup);
            register_shortcuts(app.handle(), &state, &cfg);
            if cfg.start_minimized && std::env::var_os("SCREENCHHIAT_TEST_SHOW_WINDOW").is_none() {
                #[cfg(target_os = "macos")]
                let _ = app
                    .handle()
                    .set_activation_policy(tauri::ActivationPolicy::Accessory);
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            let open = MenuItem::with_id(app, "open", "Screen Controls…", true, None::<&str>)?;
            let refresh =
                MenuItem::with_id(app, "refresh", "Refresh Monitors", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit ScreenCHHIAT", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &refresh, &quit])?;
            let tray_builder = TrayIconBuilder::with_id("screenchhiat");
            #[cfg(target_os = "macos")]
            let tray_builder =
                tray_builder.icon_templated(tauri::include_image!("../assets/trayTemplate@2x.png"));
            #[cfg(not(target_os = "macos"))]
            let tray_builder = tray_builder.icon(tauri::include_image!("../assets/tray.png"));
            tray_builder
                .tooltip("ScreenCHHIAT")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => {
                        show_main_window(app);
                    }
                    "refresh" => {
                        let app = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let s = app.state::<AppState>();
                            let _ = refresh_and_emit(&app, &s);
                        });
                    }
                    "startup" => {
                        let s = app.state::<AppState>();
                        let toggled = update_config(&s, |config| {
                            config.launch_at_startup = !config.launch_at_startup;
                        });
                        if let Ok(saved) = toggled {
                            apply_autostart(app, saved.launch_at_startup);
                            let _ = app.emit("config:updated", saved);
                            let _ = rebuild_tray(app, &s);
                        }
                    }
                    "check_updates" => {
                        show_main_window(app);
                        let app = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let s = app.state::<AppState>();
                            let _ = updater::check_for_updates(&app, &s.updater);
                            let _ = rebuild_tray(&app, &s);
                        });
                    }
                    "quit" => app.exit(0),
                    id => {
                        let parts: Vec<&str> = id.splitn(3, '|').collect();
                        match parts.as_slice() {
                            ["input", monitor_id, code] => {
                                if let Ok(code) = code.parse::<u32>() {
                                    let app = app.clone();
                                    let monitor_id = (*monitor_id).to_string();
                                    tauri::async_runtime::spawn_blocking(move || {
                                        let s = app.state::<AppState>();
                                        let _ = switch_input_impl(
                                            &app,
                                            &s,
                                            monitor_id,
                                            code,
                                            Some(0x60),
                                            Some(label_for(code)),
                                            true,
                                        );
                                    });
                                }
                            }
                            ["cycle", cycle_id] => {
                                let app = app.clone();
                                let id = (*cycle_id).to_string();
                                tauri::async_runtime::spawn_blocking(move || {
                                    let s = app.state::<AppState>();
                                    let _ = trigger_cycle_impl(&app, &s, id);
                                });
                            }
                            ["scene", scene_id] => {
                                let app = app.clone();
                                let id = (*scene_id).to_string();
                                tauri::async_runtime::spawn_blocking(move || {
                                    let s = app.state::<AppState>();
                                    let _ = trigger_scene_impl(&app, &s, id);
                                });
                            }
                            _ => {}
                        }
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;
            rebuild_tray(app.handle(), &state)?;
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                let state = app_handle.state::<AppState>();
                let _ = refresh_and_emit(&app_handle, &state);
            });
            let update_handle = app.handle().clone();
            std::thread::spawn(move || {
                let state = update_handle.state::<AppState>();
                state.updater.register_auto_check_thread();
                let mut schedule = updater::AutoCheckSchedule::new(Instant::now());
                loop {
                    let enabled = read_config(&state).auto_check_updates;
                    let (check_now, wait) = schedule.tick(enabled, Instant::now());
                    if check_now {
                        let _ = updater::check_for_updates(&update_handle, &state.updater);
                        let _ = rebuild_tray(&update_handle, &state);
                        continue;
                    }
                    // Woken early when the setting changes (see `persist_config`). A spurious
                    // wake-up only asks the schedule again.
                    std::thread::park_timeout(wait);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_monitors,
            refresh_monitors,
            switch_input,
            set_brightness,
            get_builtin_displays,
            set_builtin_brightness,
            trigger_cycle,
            trigger_scene,
            get_config,
            save_config,
            export_config,
            import_config,
            get_hotkey_statuses,
            test_osd,
            get_app_info,
            get_update_state,
            check_for_updates,
            download_update,
            install_update,
            open_release_page
        ])
        .run(tauri::generate_context!())
        .expect("error while running ScreenCHHIAT Tauri edition");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn step(code: u32) -> CycleStep {
        CycleStep {
            vcp_code: 0x60,
            input_code: code,
            label: label_for(code),
        }
    }

    #[test]
    fn config_defaults_match_electron_defaults() {
        let config = AppConfig::default();
        assert!(config.launch_at_startup);
        assert!(config.start_minimized);
        assert!(config.show_osd);
        assert!(config.auto_check_updates);
        assert_eq!(config.osd_duration_ms, 2200);
        assert_eq!(config.favorite_inputs, [0x0f, 0x10, 0x11, 0x12, 0x1b]);
    }

    #[test]
    fn config_import_accepts_partial_export_and_applies_defaults() {
        let config: AppConfig = serde_json::from_str(r#"{"showOsd":false}"#).unwrap();
        assert!(!config.show_osd);
        assert_eq!(config.ddc_retries, 2);
        assert_eq!(config.favorite_inputs.len(), 5);
    }

    #[test]
    fn config_sanitization_restores_invalid_limits() {
        let mut config = AppConfig::default();
        config.osd_duration_ms = 9999;
        config.ddc_retries = 0;
        config.ddc_retry_delay_ms = 0;
        config.brightness_preferences.insert("bad".into(), 140);
        let config = sanitize_config(config);
        assert_eq!(config.osd_duration_ms, 2200);
        assert_eq!(config.ddc_retries, 2);
        assert_eq!(config.ddc_retry_delay_ms, 150);
        assert!(!config.brightness_preferences.contains_key("bad"));
    }

    #[test]
    fn monitor_value_parser_handles_brief_and_detailed_ddcutil_output() {
        assert_eq!(
            parse_vcp_range("VCP 10 C 48 100"),
            Some(Range {
                current: 48,
                max: 100
            })
        );
        assert_eq!(
            parse_vcp_range("VCP code 0x10 (Brightness): current value = 48, max value = 100"),
            Some(Range {
                current: 48,
                max: 100
            })
        );
    }

    #[test]
    fn cycle_advances_from_current_or_last_step_and_wraps() {
        let steps = [step(0x0f), step(0x11), step(0x12)];
        assert_eq!(next_cycle_index(&steps, Some(0x11), None), Some(2));
        assert_eq!(next_cycle_index(&steps, Some(0x12), None), Some(0));
        assert_eq!(next_cycle_index(&steps, None, Some(0)), Some(1));
        assert_eq!(next_cycle_index(&[], None, None), None);
    }

    #[test]
    fn hotkey_recorder_accelerators_parse_in_tauri() {
        for acc in [
            "CommandOrControl+Alt+1",
            "Control+Alt+1",
            "CommandOrControl+Shift+A",
            "CommandOrControl+Alt+num1",
            "CommandOrControl+Up",
            "CommandOrControl+Enter",
            "CommandOrControl+Return",
            "Alt+-",
            "Alt+=",
            "Alt+[",
            "Alt+]",
            "Alt+\\",
            "Alt+;",
            "Alt+'",
            "Alt+,",
            "Alt+.",
            "Alt+/",
            "Alt+`",
            "F9",
        ] {
            assert!(
                parse_shortcut(acc).is_ok(),
                "expected accelerator `{acc}` to parse in Tauri"
            );
        }
    }

    #[test]
    fn tray_input_labels_cover_vendor_catalog_entries() {
        assert_eq!(label_for(0x14), "DisplayPort 3 / HDMI 4 (Alt)");
        assert_eq!(label_for(0xd1), "LG USB-C 2 (Vendor 0xD1)");
        assert_eq!(label_for(0x0112), "High-Byte HDMI 2 (0x0112)");
        assert_eq!(short_label_for(0x0112), "HDMI 2 (Hi)");
    }

    #[test]
    fn mock_ddc_updates_input_and_brightness_for_each_monitor() {
        let mut monitors = mock_monitors();
        update_mock_monitor(&mut monitors, "mock-asus-pg32ucdm", 0x60, 0x12).unwrap();
        update_mock_monitor(&mut monitors, "mock-asus-pg32ucdm", 0x10, 72).unwrap();
        assert_eq!(monitors[0].current_input, Some(0x12));
        assert_eq!(
            monitors[0].brightness.as_ref().map(|range| range.current),
            Some(72)
        );
        assert!(update_mock_monitor(&mut monitors, "missing", 0x60, 0x11).is_err());
    }

    #[test]
    fn linux_backlight_paths_reject_parent_and_nested_names() {
        assert!(is_safe_backlight_name("intel_backlight"));
        assert!(!is_safe_backlight_name(""));
        assert!(!is_safe_backlight_name(".."));
        assert!(!is_safe_backlight_name("../brightness"));
    }

    #[test]
    fn updater_semver_and_asset_selection_match_release_layout() {
        assert!(updater::is_newer_version("1.2.1", "v1.3.0"));
        assert!(updater::is_newer_version("1.2.1", "1.10.0"));
        assert!(!updater::is_newer_version("1.2.1", "v1.2.1"));
        assert!(!updater::is_newer_version("1.3.0", "1.3.0-rc.1"));

        let assets = vec![
            updater::GitHubReleaseAsset {
                name: "ScreenCHHIAT-Electron-Setup-1.3.0.exe".into(),
                browser_download_url: "https://example.com/electron.exe".into(),
                size: Some(100),
                digest: None,
            },
            updater::GitHubReleaseAsset {
                name: "ScreenCHHIAT_1.3.0_x64-setup.exe".into(),
                browser_download_url: "https://example.com/tauri-setup.exe".into(),
                size: Some(100),
                digest: None,
            },
            updater::GitHubReleaseAsset {
                name: "ScreenCHHIAT-Tauri-1.3.0-universal.dmg".into(),
                browser_download_url: "https://example.com/tauri.dmg".into(),
                size: Some(100),
                digest: None,
            },
        ];

        assert_eq!(
            updater::select_tauri_asset(&assets, "darwin", "aarch64").map(|a| a.name),
            Some("ScreenCHHIAT-Tauri-1.3.0-universal.dmg".into())
        );
        assert_eq!(
            updater::select_tauri_asset(&assets, "win32", "x86_64").map(|a| a.name),
            Some("ScreenCHHIAT_1.3.0_x64-setup.exe".into())
        );
        assert_eq!(
            updater::resolve_mac_app_bundle(std::path::Path::new(
                "/Applications/ScreenCHHIAT.app/Contents/MacOS/ScreenCHHIAT"
            )),
            Some(PathBuf::from("/Applications/ScreenCHHIAT.app"))
        );
    }

    #[test]
    fn auto_check_schedule_follows_the_setting() {
        let start = Instant::now();
        let secs = Duration::from_secs;
        let six_hours = secs(6 * 60 * 60);

        // On at startup: first check after 8 s, then every six hours.
        let mut schedule = updater::AutoCheckSchedule::new(start);
        assert_eq!(schedule.tick(true, start), (false, secs(8)));
        assert_eq!(schedule.tick(true, start + secs(3)), (false, secs(5)));
        assert_eq!(schedule.tick(true, start + secs(8)), (true, six_hours));
        assert_eq!(
            schedule.tick(true, start + secs(20)),
            (false, six_hours - secs(12))
        );
        assert_eq!(
            schedule.tick(true, start + secs(8) + six_hours),
            (true, six_hours)
        );

        // Turned off: nothing runs, however much time passes.
        let later = start + six_hours * 3;
        assert!(!schedule.tick(false, later).0);
        assert!(!schedule.tick(false, later + six_hours).0);

        // Turned back on: a check follows 8 s later, not at the old six-hour tick.
        let on_again = later + six_hours + secs(60);
        assert_eq!(schedule.tick(true, on_again), (false, secs(8)));
        assert_eq!(schedule.tick(true, on_again + secs(8)), (true, six_hours));

        // Off at startup: no check until the setting is turned on.
        let mut schedule = updater::AutoCheckSchedule::new(start);
        assert!(!schedule.tick(false, start + secs(8)).0);
        assert_eq!(schedule.tick(true, start + secs(30)), (false, secs(8)));
    }

    #[test]
    fn refresh_cannot_restore_a_value_changed_while_it_was_probing() {
        let state = Arc::new(AppState {
            config: Mutex::new(AppConfig::default()),
            config_io: Mutex::new(()),
            monitors: Mutex::new(mock_monitors()),
            statuses: Mutex::new(vec![]),
            shortcut_actions: Mutex::new(HashMap::new()),
            ddc_bus: RwLock::new(()),
            monitor_locks: Mutex::new(HashMap::new()),
            updater: Arc::new(updater::UpdaterState::new("1.0.0".into())),
            mock: true,
            config_path: std::env::temp_dir().join("screenchhiat-unused-config.json"),
        });
        let monitor_id = mock_monitors()[0].id.clone();
        let brightness = |state: &AppState| {
            state
                .monitors
                .lock()
                .unwrap()
                .iter()
                .find(|m| m.id == monitor_id)
                .and_then(|m| m.brightness.as_ref().map(|range| range.current))
        };

        for value in 1..=20u32 {
            // A refresh that has read every monitor and is still working when the write
            // below arrives.
            let (probing, started) = std::sync::mpsc::channel();
            let refresh = {
                let state = state.clone();
                std::thread::spawn(move || {
                    replace_monitors(&state, || {
                        let seen = state.monitors.lock().unwrap().clone();
                        probing.send(()).unwrap();
                        std::thread::sleep(Duration::from_millis(5));
                        Ok(seen)
                    })
                })
            };
            started.recv().unwrap();
            with_monitor(&state, &monitor_id, || {
                update_mock_monitor(
                    &mut state.monitors.lock().unwrap(),
                    &monitor_id,
                    0x10,
                    value,
                )
            })
            .unwrap();
            refresh.join().unwrap().unwrap();
            assert_eq!(
                brightness(&state),
                Some(value),
                "the refresh put an older value back"
            );
        }
    }

    #[test]
    fn concurrent_config_updates_do_not_lose_each_other() {
        let dir =
            std::env::temp_dir().join(format!("screenchhiat-config-test-{}", std::process::id()));
        let state = Arc::new(AppState {
            config: Mutex::new(AppConfig::default()),
            config_io: Mutex::new(()),
            monitors: Mutex::new(vec![]),
            statuses: Mutex::new(vec![]),
            shortcut_actions: Mutex::new(HashMap::new()),
            ddc_bus: RwLock::new(()),
            monitor_locks: Mutex::new(HashMap::new()),
            updater: Arc::new(updater::UpdaterState::new("1.0.0".into())),
            mock: true,
            config_path: dir.join("config.json"),
        });

        let threads: Vec<_> = (0..16u32)
            .map(|i| {
                let state = state.clone();
                std::thread::spawn(move || {
                    update_config(&state, |cfg| {
                        // Widen the read-modify-write window so a missing lock shows up.
                        std::thread::sleep(Duration::from_millis(2));
                        cfg.brightness_preferences.insert(format!("monitor-{i}"), i);
                    })
                    .unwrap();
                })
            })
            .collect();
        for thread in threads {
            thread.join().unwrap();
        }

        let on_disk: AppConfig =
            serde_json::from_slice(&fs::read(&state.config_path).unwrap()).unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(read_config(&state).brightness_preferences.len(), 16);
        assert_eq!(on_disk.brightness_preferences.len(), 16);
    }

    #[test]
    fn updater_only_trusts_github_release_urls_and_sha256_digests() {
        let asset = "https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v1.3.0/ScreenCHHIAT_1.3.0_x64-setup.exe";
        assert!(updater::is_trusted_download_url(asset));
        assert!(!updater::is_trusted_download_url(
            "https://github.com/someone/else/releases/download/v9/x.exe"
        ));
        assert!(!updater::is_trusted_download_url(
            "https://example.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v9/x.exe"
        ));
        assert!(!updater::is_trusted_download_url(
            "https://github.com@example.com/ScreenCHHIAT/ScreenCHHIAT/releases/download/v9/x.exe"
        ));
        assert!(!updater::is_trusted_download_url(
            &asset.replace("https:", "http:")
        ));

        assert!(updater::is_trusted_release_page_url(
            "https://github.com/ScreenCHHIAT/ScreenCHHIAT/releases/tag/v1.3.0"
        ));
        assert!(!updater::is_trusted_release_page_url(
            "https://example.com/&calc.exe"
        ));
        assert!(!updater::is_trusted_release_page_url("not a url"));

        let hex = "AB".repeat(32);
        assert_eq!(
            updater::parse_sha256_digest(&format!("sha256:{hex}")),
            Some(hex.to_lowercase())
        );
        assert_eq!(updater::parse_sha256_digest("sha256:abc"), None);
        assert_eq!(updater::parse_sha256_digest(&format!("sha512:{hex}")), None);
    }
}
