//! Antigravity 2.x desktop Hub metadata discovery and read-only quota fetch.
//!
//! Scans `~/.gemini/antigravity/daemon/hub_*.json` for live local Hub instances
//! and queries `GetUserStatus` strictly over `127.0.0.1` loopback.

use chrono::{DateTime, Utc};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::core::{
    NamedRateWindow, ProviderDisplayDetail, ProviderError, ProviderFetchResult, RateWindow,
    UsageSnapshot,
};

use super::GET_USER_STATUS_PATH;
use super::legacy_status::{ModelFamily, canonical_model_id, classify_model};
use super::offline_reason::LiveFailure;

/// Local Hub metadata written by Antigravity 2.x desktop clients under
/// `~/.gemini/antigravity/daemon/hub_*.json`.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HubMetadata {
    pub pid: u32,
    #[serde(default)]
    pub https_port: Option<u16>,
    #[serde(default)]
    pub http_port: Option<u16>,
    #[serde(default)]
    pub ls_version: Option<String>,
    #[serde(default)]
    pub csrf_token: Option<String>,
}

impl HubMetadata {
    fn csrf_token_str(&self) -> Option<&str> {
        self.csrf_token
            .as_deref()
            .map(str::trim)
            .filter(|token| !token.is_empty())
    }

    fn candidate_endpoints(&self) -> Vec<HubEndpoint> {
        let mut endpoints = Vec::new();
        if let Some(port) = self.https_port.filter(|&port| port > 0)
            && let Ok(endpoint) = build_loopback_endpoint("https", port, GET_USER_STATUS_PATH)
        {
            endpoints.push(endpoint);
        }
        if let Some(port) = self.http_port.filter(|&port| port > 0)
            && let Ok(endpoint) = build_loopback_endpoint("http", port, GET_USER_STATUS_PATH)
        {
            endpoints.push(endpoint);
        }
        endpoints
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct HubEndpoint {
    pub scheme: &'static str,
    pub port: u16,
    pub url: reqwest::Url,
}

/// Validate that a URL points strictly to a non-zero `127.0.0.1` loopback port
/// over HTTP or HTTPS so CSRF tokens can never be sent off-host.
pub(crate) fn validate_loopback_url(raw: &str) -> Result<reqwest::Url, ProviderError> {
    let url = reqwest::Url::parse(raw)
        .map_err(|error| ProviderError::Other(format!("Invalid Antigravity Hub URL: {error}")))?;
    if !matches!(url.scheme(), "https" | "http") {
        return Err(ProviderError::Other(format!(
            "Refusing unsupported Antigravity Hub URL scheme: {}",
            url.scheme()
        )));
    }
    if url.host_str() != Some("127.0.0.1") {
        return Err(ProviderError::Other(
            "Refusing non-loopback Antigravity Hub endpoint".to_string(),
        ));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(ProviderError::Other(
            "Refusing Antigravity Hub URL with embedded credentials".to_string(),
        ));
    }
    let Some(port) = url.port() else {
        return Err(ProviderError::Other(
            "Refusing Antigravity Hub URL without an explicit non-zero port".to_string(),
        ));
    };
    if port == 0 {
        return Err(ProviderError::Other(
            "Refusing Antigravity Hub URL with port 0".to_string(),
        ));
    }
    Ok(url)
}

pub(crate) fn build_loopback_endpoint(
    scheme: &'static str,
    port: u16,
    path: &str,
) -> Result<HubEndpoint, ProviderError> {
    if !matches!(scheme, "https" | "http") {
        return Err(ProviderError::Other(format!(
            "Refusing unsupported Antigravity Hub scheme: {scheme}"
        )));
    }
    if port == 0 {
        return Err(ProviderError::Other(
            "Refusing Antigravity Hub port 0".to_string(),
        ));
    }
    if !path.starts_with('/') {
        return Err(ProviderError::Other(
            "Antigravity Hub endpoint path must start with '/'".to_string(),
        ));
    }
    let raw = format!("{scheme}://127.0.0.1:{port}{path}");
    let url = validate_loopback_url(&raw)?;
    Ok(HubEndpoint { scheme, port, url })
}

pub(crate) fn parse_hub_metadata(raw: &str) -> Option<HubMetadata> {
    let mut parsed: HubMetadata = serde_json::from_str(raw).ok()?;
    if parsed.pid == 0 {
        return None;
    }
    let token = parsed.csrf_token_str()?.to_string();
    parsed.csrf_token = Some(token);
    parsed.https_port = parsed.https_port.filter(|&port| port > 0);
    parsed.http_port = parsed.http_port.filter(|&port| port > 0);
    if parsed.https_port.is_none() && parsed.http_port.is_none() {
        return None;
    }
    parsed.ls_version = parsed
        .ls_version
        .as_deref()
        .map(str::trim)
        .filter(|version| !version.is_empty())
        .map(str::to_string);
    Some(parsed)
}

fn default_daemon_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".gemini").join("antigravity").join("daemon"))
}

pub(crate) fn discover_hub_instances_in(
    daemon_dir: &Path,
    is_alive: impl Fn(u32) -> bool,
) -> Vec<HubMetadata> {
    let Ok(entries) = std::fs::read_dir(daemon_dir) else {
        return Vec::new();
    };
    let mut found: Vec<(SystemTime, String, HubMetadata)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if !(file_name.starts_with("hub_") && file_name.ends_with(".json")) {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Some(metadata) = parse_hub_metadata(&raw) else {
            continue;
        };
        if !is_alive(metadata.pid) {
            continue;
        }
        let modified = entry
            .metadata()
            .and_then(|meta| meta.modified())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        found.push((modified, file_name.to_string(), metadata));
    }
    found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    found.into_iter().map(|(_, _, meta)| meta).collect()
}

fn discover_live_hub_instances() -> Vec<HubMetadata> {
    let Some(dir) = default_daemon_dir() else {
        return Vec::new();
    };
    discover_hub_instances_in(&dir, process_is_alive)
}

#[cfg(windows)]
fn process_is_alive(pid: u32) -> bool {
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, WaitForSingleObject,
    };

    if pid == 0 {
        return false;
    }

    // SAFETY: OpenProcess returns a handle owned by this function and closed below.
    match unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            false,
            pid,
        )
    } {
        Ok(handle) => {
            // SAFETY: `handle` is a valid process handle.
            let exited = unsafe { WaitForSingleObject(handle, 0) } == WAIT_OBJECT_0;
            // SAFETY: closing the handle returned by OpenProcess exactly once.
            drop(unsafe { CloseHandle(handle) });
            !exited
        }
        Err(_) => false,
    }
}

#[cfg(not(windows))]
fn process_is_alive(pid: u32) -> bool {
    pid > 0
}

// ── Hub GetUserStatus response parsing ──────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HubUserStatusResponse {
    user_status: Option<HubUserStatus>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubUserStatus {
    email: Option<String>,
    plan_status: Option<HubPlanStatus>,
    user_tier: Option<HubUserTier>,
    cascade_model_config_data: Option<HubModelConfigData>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubUserTier {
    name: Option<String>,
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubPlanStatus {
    plan_info: Option<HubPlanInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubPlanInfo {
    plan_name: Option<String>,
    plan_display_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubModelConfigData {
    client_model_configs: Option<Vec<HubModelConfig>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubModelOrAlias {
    model: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubModelConfig {
    #[serde(default)]
    label: String,
    #[serde(default)]
    model_id: Option<String>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    model_or_alias: Option<HubModelOrAlias>,
    quota_info: Option<HubQuotaInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubQuotaInfo {
    remaining_fraction: Option<f64>,
    reset_time: Option<String>,
}

fn first_non_empty<'a>(values: impl IntoIterator<Item = Option<&'a str>>) -> Option<String> {
    values
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|value| !value.is_empty())
        .map(str::to_string)
}

fn hub_model_label(config: &HubModelConfig) -> &str {
    if !config.label.trim().is_empty() {
        &config.label
    } else if let Some(model_id) = config.model_id.as_deref().filter(|s| !s.trim().is_empty()) {
        model_id
    } else if let Some(alias) = config
        .model_or_alias
        .as_ref()
        .and_then(|item| item.model.as_deref())
        .filter(|s| !s.trim().is_empty())
    {
        alias
    } else {
        config.id.as_deref().unwrap_or_default()
    }
}

fn clean_model_label(label: &str) -> String {
    let mut out = label.trim().replace('_', " ");
    while out.contains("  ") {
        out = out.replace("  ", " ");
    }
    out
}

fn hub_model_window_id(config: &HubModelConfig) -> String {
    let raw = config
        .model_id
        .as_deref()
        .or_else(|| {
            config
                .model_or_alias
                .as_ref()
                .and_then(|item| item.model.as_deref())
        })
        .or(config.id.as_deref())
        .unwrap_or_else(|| hub_model_label(config));
    let raw = canonical_model_id(raw);
    let slug = raw
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() {
                ch.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    format!("model-{}", if slug.is_empty() { "unknown" } else { &slug })
}

fn is_noisy_summary_model(label: &str) -> bool {
    let lower = label.to_ascii_lowercase();
    lower.contains("image")
        || lower.contains("lite")
        || lower.contains("autocomplete")
        || lower.contains("completion")
        || lower.contains("internal")
}

fn hub_family_rank(family: ModelFamily) -> u8 {
    match family {
        ModelFamily::GeminiPro => 0,
        ModelFamily::GeminiFlash => 1,
        ModelFamily::Claude => 2,
        ModelFamily::ClaudeThinking => 3,
        ModelFamily::Other => 4,
    }
}

fn compare_hub_model_configs(a: &HubModelConfig, b: &HubModelConfig) -> std::cmp::Ordering {
    let a_label = hub_model_label(a);
    let b_label = hub_model_label(b);
    let a_known = a
        .quota_info
        .as_ref()
        .and_then(|q| q.remaining_fraction)
        .is_some_and(f64::is_finite);
    let b_known = b
        .quota_info
        .as_ref()
        .and_then(|q| q.remaining_fraction)
        .is_some_and(f64::is_finite);
    hub_family_rank(classify_model(a_label))
        .cmp(&hub_family_rank(classify_model(b_label)))
        .then_with(|| b_known.cmp(&a_known))
        .then_with(|| clean_model_label(a_label).cmp(&clean_model_label(b_label)))
}

fn best_hub_model<'a>(
    candidates: &[&'a HubModelConfig],
    family: ModelFamily,
) -> Option<&'a HubModelConfig> {
    candidates
        .iter()
        .copied()
        .filter(|config| classify_model(hub_model_label(config)) == family)
        .min_by(|a, b| compare_hub_model_configs(a, b))
}

fn parse_reset_time(raw: Option<&str>) -> (Option<DateTime<Utc>>, Option<String>) {
    let Some(trimmed) = raw.map(str::trim).filter(|value| !value.is_empty()) else {
        return (None, None);
    };
    let parsed = DateTime::parse_from_rfc3339(trimmed)
        .ok()
        .map(|dt| dt.with_timezone(&Utc));
    (parsed, Some(trimmed.to_string()))
}

fn rate_window_from_hub_quota(quota: &HubQuotaInfo) -> (RateWindow, bool) {
    let (resets_at, reset_description) = parse_reset_time(quota.reset_time.as_deref());
    match quota.remaining_fraction.filter(|value| value.is_finite()) {
        Some(remaining) => {
            let used_percent = (1.0 - remaining.clamp(0.0, 1.0)) * 100.0;
            (
                RateWindow::with_details(used_percent, None, resets_at, reset_description)
                    .with_usage_known(true),
                true,
            )
        }
        None => (
            RateWindow::with_details(0.0, None, resets_at, reset_description)
                .with_usage_known(false),
            false,
        ),
    }
}

fn resolve_hub_plan_name(status: &HubUserStatus) -> Option<String> {
    status
        .user_tier
        .as_ref()
        .and_then(|tier| first_non_empty([tier.name.as_deref(), tier.description.as_deref()]))
        .or_else(|| {
            status
                .plan_status
                .as_ref()
                .and_then(|plan_status| plan_status.plan_info.as_ref())
                .and_then(|plan| {
                    first_non_empty([plan.plan_display_name.as_deref(), plan.plan_name.as_deref()])
                })
        })
}

/// Parse Antigravity 2.x Hub `GetUserStatus` JSON into a [`ProviderFetchResult`].
///
/// Gemini models drive the primary/secondary summary windows (`Gemini Pro` ->
/// primary, `Gemini Flash` -> secondary or primary fallback); Claude, GPT-OSS,
/// and other model groups are retained as labeled extra windows with accurate
/// `usage_known` and `resets_at` metadata.
pub(crate) fn parse_hub_user_status(
    response: HubUserStatusResponse,
    meta: &HubMetadata,
    scheme: &str,
    port: u16,
) -> Result<ProviderFetchResult, ProviderError> {
    let user_status = response
        .user_status
        .ok_or_else(|| ProviderError::Parse("Missing userStatus in Hub response".to_string()))?;

    let model_configs = user_status
        .cascade_model_config_data
        .as_ref()
        .and_then(|data| data.client_model_configs.as_ref())
        .map(Vec::as_slice)
        .unwrap_or_default();

    let mut quota_configs = model_configs
        .iter()
        .filter(|config| config.quota_info.is_some())
        .filter(|config| !hub_model_label(config).trim().is_empty())
        .collect::<Vec<_>>();
    quota_configs.sort_by(|a, b| compare_hub_model_configs(a, b));

    let summary_candidates = quota_configs
        .iter()
        .copied()
        .filter(|config| !is_noisy_summary_model(hub_model_label(config)))
        .collect::<Vec<_>>();

    let gemini_pro = best_hub_model(&summary_candidates, ModelFamily::GeminiPro);
    let gemini_flash = best_hub_model(&summary_candidates, ModelFamily::GeminiFlash);

    let (primary_config, primary_label, secondary_config, secondary_label) =
        if let Some(pro) = gemini_pro {
            (
                Some(pro),
                Some("Gemini Pro".to_string()),
                gemini_flash,
                gemini_flash.map(|_| "Gemini Flash".to_string()),
            )
        } else if let Some(flash) = gemini_flash {
            (Some(flash), Some("Gemini Flash".to_string()), None, None)
        } else {
            let fallback = summary_candidates
                .first()
                .copied()
                .or_else(|| quota_configs.first().copied());
            let label = fallback.map(|cfg| clean_model_label(hub_model_label(cfg)));
            (fallback, label, None, None)
        };

    let primary_window = primary_config
        .and_then(|config| config.quota_info.as_ref())
        .map(|quota| rate_window_from_hub_quota(quota).0)
        .unwrap_or_else(|| RateWindow::new(0.0).with_usage_known(false));

    let mut snapshot = UsageSnapshot::new(primary_window);
    if let Some(label) = primary_label.filter(|value| !value.is_empty()) {
        snapshot = snapshot.with_primary_label(label);
    }

    if let Some(sec_window) = secondary_config
        .and_then(|config| config.quota_info.as_ref())
        .map(|quota| rate_window_from_hub_quota(quota).0)
    {
        snapshot = snapshot.with_secondary(sec_window);
        if let Some(label) = secondary_label.filter(|value| !value.is_empty()) {
            snapshot = snapshot.with_secondary_label(label);
        }
    }

    let selected = [primary_config, secondary_config];
    for config in quota_configs {
        if selected
            .iter()
            .flatten()
            .any(|picked| std::ptr::eq(*picked, config))
        {
            continue;
        }
        let Some(quota) = config.quota_info.as_ref() else {
            continue;
        };
        let title = clean_model_label(hub_model_label(config));
        if title.is_empty() {
            continue;
        }
        let (window, usage_known) = rate_window_from_hub_quota(quota);
        snapshot.extra_rate_windows.push(
            NamedRateWindow::new(hub_model_window_id(config), title, window)
                .with_usage_known(usage_known),
        );
    }

    if let Some(email) = first_non_empty([user_status.email.as_deref()]) {
        snapshot = snapshot.with_email(email);
    }
    if let Some(plan) = resolve_hub_plan_name(&user_status) {
        snapshot = snapshot.with_login_method(plan);
    }

    let source_label = format!("local-hub (pid {}, {}:{})", meta.pid, scheme, port);
    let detail_value = match meta.ls_version.as_deref() {
        Some(version) => format!("PID {} · {scheme}://127.0.0.1:{port} · v{version}", meta.pid),
        None => format!("PID {} · {scheme}://127.0.0.1:{port}", meta.pid),
    };

    let result = ProviderFetchResult::new(snapshot, source_label).with_display_detail(
        ProviderDisplayDetail::new("antigravity-hub-instance", "Hub Instance", detail_value),
    );
    Ok(result)
}

/// Attempt to fetch live usage from a running Antigravity 2.x desktop Hub via
/// `~/.gemini/antigravity/daemon/hub_*.json`.
///
/// Returns `Ok(None)` when no live Hub instance is available so callers can
/// fall back to legacy process discovery or report a clean not-running state.
pub(crate) async fn fetch_hub_user_status() -> Result<Option<ProviderFetchResult>, LiveFailure> {
    let instances = tokio::task::spawn_blocking(discover_live_hub_instances)
        .await
        .map_err(|error| {
            ProviderError::Other(format!(
                "Failed to join Antigravity Hub metadata discovery: {error}"
            ))
        })?;

    if instances.is_empty() {
        return Ok(None);
    }

    // SECURITY: TLS verification is disabled only for verified 127.0.0.1
    // loopback endpoints with redirects and outbound proxies disabled.
    let client = crate::core::credentialed_http_client_builder()
        .no_proxy()
        .timeout(Duration::from_secs(6))
        .danger_accept_invalid_certs(true)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| ProviderError::Other(error.to_string()))?;

    let mut auth_failure: Option<LiveFailure> = None;

    for meta in instances {
        let Some(csrf_token) = meta.csrf_token_str() else {
            continue;
        };
        let body = serde_json::json!({
            "metadata": {
                "ideName": "antigravity",
                "extensionName": "antigravity",
                "ideVersion": meta.ls_version.as_deref().unwrap_or("unknown"),
                "locale": "en"
            }
        });

        for endpoint in meta.candidate_endpoints() {
            let response = match client
                .post(endpoint.url.clone())
                .header("Content-Type", "application/json")
                .header("Connect-Protocol-Version", "1")
                .header("x-codeium-csrf-token", csrf_token)
                .json(&body)
                .send()
                .await
            {
                Ok(resp) => resp,
                Err(error) => {
                    tracing::debug!(
                        pid = meta.pid,
                        scheme = endpoint.scheme,
                        port = endpoint.port,
                        %error,
                        "Antigravity Hub loopback probe failed"
                    );
                    continue;
                }
            };

            let status = response.status();
            if status.is_success() {
                let bytes = response
                    .bytes()
                    .await
                    .map_err(|error| LiveFailure::request("Failed to read Hub response", &error))?;
                let parsed: HubUserStatusResponse = serde_json::from_slice(&bytes)
                    .map_err(|error| {
                        ProviderError::Parse(format!("Failed to parse Hub response: {error}"))
                    })?;
                let result = parse_hub_user_status(parsed, &meta, endpoint.scheme, endpoint.port)?;
                return Ok(Some(result));
            }

            if status == reqwest::StatusCode::UNAUTHORIZED
                || status == reqwest::StatusCode::FORBIDDEN
            {
                auth_failure = Some(LiveFailure::http_status(
                    status.as_u16(),
                    ProviderError::AuthRequired,
                ));
            } else {
                let text = response.text().await.unwrap_or_default();
                tracing::debug!(
                    pid = meta.pid,
                    scheme = endpoint.scheme,
                    port = endpoint.port,
                    status = status.as_u16(),
                    "Antigravity Hub returned non-success status: {}",
                    crate::core::sanitized_body(&text, 120)
                );
            }
        }
    }

    if let Some(failure) = auth_failure {
        return Err(failure);
    }

    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_meta() -> HubMetadata {
        HubMetadata {
            pid: 4242,
            https_port: Some(54321),
            http_port: Some(54322),
            ls_version: Some("2.0.11".to_string()),
            csrf_token: Some("test-csrf-token".to_string()),
        }
    }

    #[test]
    fn discover_hub_instances_filters_dead_pids_and_sorts_newest_first() {
        let dir = tempfile::tempdir().expect("tempdir");

        let stale = dir.path().join("hub_1001.json");
        std::fs::write(
            &stale,
            r#"{"pid":1001,"httpsPort":50001,"httpPort":50002,"lsVersion":"2.0.1","csrfToken":"tok-dead"}"#,
        )
        .expect("write stale");

        let older_live = dir.path().join("hub_2002.json");
        std::fs::write(
            &older_live,
            r#"{"pid":2002,"httpsPort":50011,"httpPort":50012,"lsVersion":"2.0.10","csrfToken":"tok-old"}"#,
        )
        .expect("write older_live");

        // Ensure a distinct file name and newer timestamp for the second live file.
        std::thread::sleep(Duration::from_millis(20));
        let newer_live = dir.path().join("hub_3003.json");
        std::fs::write(
            &newer_live,
            r#"{"pid":3003,"httpsPort":50021,"httpPort":0,"lsVersion":"2.0.11","csrfToken":"tok-new"}"#,
        )
        .expect("write newer_live");

        // Unrelated file and malformed hub file must be ignored.
        std::fs::write(dir.path().join("other.json"), r#"{"pid":4004}"#).expect("write other");
        std::fs::write(
            dir.path().join("hub_invalid.json"),
            r#"{"pid":4004,"httpsPort":0,"httpPort":0,"csrfToken":""}"#,
        )
        .expect("write invalid");

        let discovered = discover_hub_instances_in(dir.path(), |pid| pid == 2002 || pid == 3003);
        assert_eq!(discovered.len(), 2);
        assert_eq!(discovered[0].pid, 3003);
        assert_eq!(discovered[0].https_port, Some(50021));
        assert_eq!(discovered[0].http_port, None);
        assert_eq!(discovered[1].pid, 2002);
    }

    #[test]
    fn loopback_url_validation_rejects_non_loopback_hosts_and_zero_ports() {
        assert!(validate_loopback_url("https://127.0.0.1:54321/exa.test").is_ok());
        assert!(validate_loopback_url("http://127.0.0.1:54322/exa.test").is_ok());

        assert!(validate_loopback_url("https://example.com:54321/exa.test").is_err());
        assert!(validate_loopback_url("https://192.168.1.10:54321/exa.test").is_err());
        assert!(validate_loopback_url("https://localhost:54321/exa.test").is_err());
        assert!(validate_loopback_url("https://127.0.0.1:0/exa.test").is_err());
        assert!(validate_loopback_url("https://127.0.0.1/exa.test").is_err());
        assert!(validate_loopback_url("ftp://127.0.0.1:54321/exa.test").is_err());
        assert!(validate_loopback_url("https://user:pass@127.0.0.1:54321/exa.test").is_err());
        assert!(build_loopback_endpoint("https", 0, GET_USER_STATUS_PATH).is_err());
    }

    #[test]
    fn parse_hub_user_status_groups_gemini_primary_and_retains_claude_and_gpt_oss() {
        let json = serde_json::json!({
            "userStatus": {
                "email": "dev@example.com",
                "userTier": {
                    "name": "Google AI Pro"
                },
                "cascadeModelConfigData": {
                    "clientModelConfigs": [
                        {
                            "label": "Gemini 3 Pro (High)",
                            "modelId": "gemini-3-pro-high",
                            "quotaInfo": {
                                "remainingFraction": 0.0,
                                "resetTime": "2026-11-30T00:00:00Z"
                            }
                        },
                        {
                            "label": "Gemini 3 Flash",
                            "modelId": "gemini-3-flash",
                            "quotaInfo": {
                                "remainingFraction": 0.75,
                                "resetTime": "2026-11-30T02:00:00Z"
                            }
                        },
                        {
                            "label": "Claude 4.5 Sonnet",
                            "modelId": "claude-4.5-sonnet",
                            "quotaInfo": {
                                "remainingFraction": 0.4,
                                "resetTime": "2026-11-30T05:00:00Z"
                            }
                        },
                        {
                            "label": "GPT-OSS 120B",
                            "modelId": "gpt-oss-120b",
                            "quotaInfo": {
                                "remainingFraction": null,
                                "resetTime": "2026-11-30T06:00:00Z"
                            }
                        }
                    ]
                }
            }
        });

        let response: HubUserStatusResponse = serde_json::from_value(json).expect("valid json");
        let meta = sample_meta();
        let result = parse_hub_user_status(response, &meta, "https", 54321).expect("parsed");

        // Primary is Gemini Pro with real 0.0 remaining => 100.0% used, usage_known = true.
        assert_eq!(result.usage.primary_label.as_deref(), Some("Gemini Pro"));
        assert!((result.usage.primary.used_percent - 100.0).abs() < 0.01);
        assert!(result.usage.primary.usage_known());
        assert!(result.usage.primary.resets_at.is_some());

        // Secondary is Gemini Flash with 0.75 remaining => 25.0% used.
        assert_eq!(
            result.usage.secondary_label.as_deref(),
            Some("Gemini Flash")
        );
        let secondary = result.usage.secondary.as_ref().expect("secondary window");
        assert!((secondary.used_percent - 25.0).abs() < 0.01);
        assert!(secondary.usage_known());

        // Claude and GPT-OSS are preserved as extra windows.
        let claude = result
            .usage
            .extra_rate_windows
            .iter()
            .find(|w| w.title.contains("Claude"))
            .expect("claude extra window");
        assert!((claude.window.used_percent - 60.0).abs() < 0.01);
        assert!(claude.usage_known);

        // Missing remainingFraction (None) must NOT be treated as a known 0% reading.
        let gpt_oss = result
            .usage
            .extra_rate_windows
            .iter()
            .find(|w| w.title.contains("GPT-OSS"))
            .expect("gpt-oss extra window");
        assert!(!gpt_oss.usage_known);
        assert!(!gpt_oss.window.usage_known());
        assert!(gpt_oss.window.resets_at.is_some());

        // Source and display detail annotate Hub PID and port.
        assert!(result.source_label.contains("local-hub"));
        assert!(result.source_label.contains("4242"));
        assert!(result.source_label.contains("54321"));
        assert_eq!(result.usage.account_email.as_deref(), Some("dev@example.com"));
        assert_eq!(result.usage.login_method.as_deref(), Some("Google AI Pro"));
        assert!(
            result
                .display_details()
                .iter()
                .any(|d| d.value().contains("4242") && d.value().contains("127.0.0.1:54321"))
        );
    }

    #[test]
    fn parse_hub_user_status_handles_missing_remaining_fraction_on_primary_without_faking_zero() {
        let json = serde_json::json!({
            "userStatus": {
                "cascadeModelConfigData": {
                    "clientModelConfigs": [
                        {
                            "label": "Gemini 3 Pro",
                            "quotaInfo": {
                                "resetTime": "2026-11-30T00:00:00Z"
                            }
                        }
                    ]
                }
            }
        });

        let response: HubUserStatusResponse = serde_json::from_value(json).expect("valid json");
        let result = parse_hub_user_status(response, &sample_meta(), "http", 54322).expect("parsed");

        assert_eq!(result.usage.primary_label.as_deref(), Some("Gemini Pro"));
        assert!(!result.usage.primary.usage_known());
        assert!(result.usage.primary.resets_at.is_some());
        assert!(result.source_label.contains("http:54322"));
    }
}
