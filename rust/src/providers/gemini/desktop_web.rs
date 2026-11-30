//! Read-only Gemini desktop app (`com.google.gemini.windows`) & web session quota fetcher.
//!
//! Queries Google's `GEMINI_WEB_GRAPHQL` (`UsagePageQuery`) endpoint used by
//! `https://gemini.google.com/usage` and the official Windows Gemini desktop app
//! (`%APPDATA%\gemini\Network\Cookies`).
//!
//! Security & storage invariants:
//! - Opens the Chromium SQLite cookie database strictly read-only (`open_readonly_sqlite_connection`)
//!   with zero temporary file copies on C: drive and no WAL checkpoint side effects.
//! - Cookie values and DPAPI keys are never logged.

use chrono::{DateTime, Utc};
use reqwest::StatusCode;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::core::{
    DEFAULT_SQLITE_BUSY_TIMEOUT, FetchContext, ProviderError, ProviderFetchResult, RateWindow,
    UsageSnapshot, open_readonly_sqlite_connection,
};

pub(crate) const GEMINI_USAGE_DASHBOARD_URL: &str = "https://gemini.google.com/usage";

const GEMINI_WEB_GRAPHQL_ENDPOINT: &str =
    "https://gemini.google.com/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery";
const USAGE_PAGE_QUERY_SIGNATURE: &str = "2/dWbCvkVB0X16r9NPnxifeOAAqdCqMf0xeWvau9yPy7g=";
const USAGE_PAGE_VARIABLES: &str = r#"{"g1Request":{"entrypoints":["GEMINI_USAGE_SETTINGS_UPGRADE_BANNER"]},"workspaceRequest":{"recommendationsForSurfaceRequests":[]}}"#;
const DESKTOP_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";

const GEMINI_DESKTOP_DIR: &str = "gemini";
const LOCAL_STATE_FILE: &str = "Local State";
const CHROMIUM_EPOCH_OFFSET_MICROS: i64 = 11_644_473_600 * 1_000_000;

/// Read-only cookie loader for the official Google Gemini Windows desktop app (`%APPDATA%\gemini`).
pub(crate) struct GeminiDesktopCookies;

impl GeminiDesktopCookies {
    pub(crate) fn local_state_path(roaming_root: &Path) -> PathBuf {
        roaming_root.join(GEMINI_DESKTOP_DIR).join(LOCAL_STATE_FILE)
    }

    pub(crate) fn candidate_cookie_db_paths(roaming_root: &Path) -> [PathBuf; 2] {
        let app_dir = roaming_root.join(GEMINI_DESKTOP_DIR);
        [
            app_dir.join("Network").join("Cookies"),
            app_dir.join("Cookies"),
        ]
    }

    /// Load a `Cookie` header from the signed-in Gemini desktop app under `%APPDATA%\gemini`.
    pub(crate) fn load_cookie_header() -> Option<String> {
        let roaming_root = dirs::data_dir()?;
        Self::load_cookie_header_from(&roaming_root)
    }

    pub(crate) fn load_cookie_header_from(roaming_root: &Path) -> Option<String> {
        let db_path = Self::candidate_cookie_db_paths(roaming_root)
            .into_iter()
            .find(|path| path.is_file())?;

        let aes_key = crate::browser::cookies::CookieExtractor::get_chromium_encryption_key(
            &Self::local_state_path(roaming_root),
        )
        .inspect_err(|err| {
            tracing::debug!(
                error = %err,
                "Gemini desktop encryption key unavailable; falling back to plaintext cookie rows only"
            );
        })
        .ok();

        Self::read_cookie_header(&db_path, aes_key.as_deref(), current_chromium_micros())
    }

    fn read_cookie_header(
        database_path: &Path,
        aes_key: Option<&[u8]>,
        now_chromium_micros: i64,
    ) -> Option<String> {
        let conn = open_readonly_sqlite_connection(database_path, DEFAULT_SQLITE_BUSY_TIMEOUT)
            .inspect_err(|err| {
                tracing::debug!(error = %err, "Gemini desktop Cookies SQLite open failed");
            })
            .ok()?;

        let mut statement = conn
            .prepare(
                "SELECT name, value, encrypted_value, expires_utc
                 FROM cookies
                 WHERE host_key IN ('gemini.google.com', '.gemini.google.com', 'google.com', '.google.com')
                   AND (path = '/' OR path = '/usage' OR path = '/_')
                 ORDER BY
                   CASE WHEN host_key IN ('gemini.google.com', '.gemini.google.com') THEN 0 ELSE 1 END,
                   LENGTH(path) DESC,
                   last_access_utc DESC",
            )
            .ok()?;

        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Vec<u8>>(2)?,
                    row.get::<_, i64>(3)?,
                ))
            })
            .ok()?;

        let mut seen_names = HashSet::new();
        let mut pairs = Vec::new();

        for row in rows.flatten() {
            let (name, plain_value, encrypted_value, expires_utc) = row;
            let trimmed_name = name.trim();
            if trimmed_name.is_empty() {
                continue;
            }
            if expires_utc > 0 && expires_utc <= now_chromium_micros {
                continue;
            }
            if seen_names.contains(trimmed_name) {
                continue;
            }
            let Some(val) = decode_cookie_value(&plain_value, &encrypted_value, aes_key) else {
                continue;
            };
            if val
                .chars()
                .any(|ch| matches!(ch, '\r' | '\n' | '\0' | ';'))
            {
                continue;
            }
            seen_names.insert(trimmed_name.to_string());
            pairs.push(format!("{trimmed_name}={val}"));
        }

        if pairs.is_empty() {
            None
        } else {
            Some(pairs.join("; "))
        }
    }
}

fn decode_cookie_value(
    plain_value: &str,
    encrypted_value: &[u8],
    aes_key: Option<&[u8]>,
) -> Option<String> {
    let trimmed = plain_value.trim();
    if !trimmed.is_empty() {
        return Some(trimmed.to_string());
    }
    let aes_key = aes_key?;
    if encrypted_value.is_empty() {
        return None;
    }
    crate::browser::cookies::CookieExtractor::decrypt_chromium_cookie(encrypted_value, aes_key)
        .ok()
        .map(|val| val.trim().to_string())
        .filter(|val| !val.is_empty())
}

fn current_chromium_micros() -> i64 {
    let unix_micros = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_micros()).unwrap_or(i64::MAX / 2))
        .unwrap_or(0);
    unix_micros.saturating_add(CHROMIUM_EPOCH_OFFSET_MICROS)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CandidateSource {
    ExplicitCookie,
    DesktopApp,
    Browser,
}

impl CandidateSource {
    const fn source_label(self) -> &'static str {
        match self {
            Self::ExplicitCookie => "Gemini 网页会话",
            Self::DesktopApp => "Gemini 桌面客户端",
            Self::Browser => "浏览器会话",
        }
    }
}

fn collect_cookie_candidates(ctx: &FetchContext) -> Vec<(CandidateSource, String)> {
    let mut candidates = Vec::new();

    if let Some(explicit) = ctx
        .manual_cookie_header
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let normalized = explicit
            .strip_prefix("Cookie:")
            .or_else(|| explicit.strip_prefix("cookie:"))
            .map_or(explicit, str::trim);
        if !normalized.is_empty() {
            candidates.push((CandidateSource::ExplicitCookie, normalized.to_string()));
            // An explicit manual/account cookie selection must not silently fall
            // back to a different ambient account.
            return candidates;
        }
    }

    if let Some(desktop_cookie) = GeminiDesktopCookies::load_cookie_header() {
        candidates.push((CandidateSource::DesktopApp, desktop_cookie));
    }

    if !ctx.manual_cookie_missing
        && let Ok(browser_cookie) = crate::browser::cookies::get_cookie_header("gemini.google.com")
        && !browser_cookie.trim().is_empty()
    {
        candidates.push((CandidateSource::Browser, browser_cookie));
    }

    candidates
}

pub(crate) async fn fetch_gemini_web_usage(
    client: &reqwest::Client,
    ctx: &FetchContext,
) -> Result<Option<ProviderFetchResult>, ProviderError> {
    let candidates = collect_cookie_candidates(ctx);
    if candidates.is_empty() {
        return Ok(None);
    }

    let url = reqwest::Url::parse_with_params(
        GEMINI_WEB_GRAPHQL_ENDPOINT,
        &[
            ("query_signature", USAGE_PAGE_QUERY_SIGNATURE),
            ("variables", USAGE_PAGE_VARIABLES),
        ],
    )
    .map_err(|err| ProviderError::Other(format!("Invalid Gemini GraphQL URL: {err}")))?;

    let timeout_secs = if ctx.web_timeout > 0 {
        ctx.web_timeout
    } else {
        15
    };

    let mut saw_auth_rejection = false;

    for (source, cookie_header) in candidates {
        let response = client
            .get(url.clone())
            .header("Accept", "application/json")
            .header("Referer", GEMINI_USAGE_DASHBOARD_URL)
            .header("User-Agent", DESKTOP_USER_AGENT)
            .header("Cookie", cookie_header)
            .timeout(Duration::from_secs(timeout_secs))
            .send()
            .await?;

        let status = response.status();
        let body = response.text().await?;

        match parse_usage_graphql_response(status, &body) {
            Ok(snapshot) => {
                return Ok(Some(ProviderFetchResult::new(
                    snapshot,
                    source.source_label(),
                )));
            }
            Err(ProviderError::AuthRequired) => {
                saw_auth_rejection = true;
            }
            Err(other_err) => return Err(other_err),
        }
    }

    if saw_auth_rejection {
        Err(ProviderError::AuthRequired)
    } else {
        Ok(None)
    }
}

pub(crate) fn parse_usage_graphql_response(
    status: StatusCode,
    body: &str,
) -> Result<UsageSnapshot, ProviderError> {
    let trimmed = body.trim();
    if status == StatusCode::UNAUTHORIZED
        || status == StatusCode::FORBIDDEN
        || (status == StatusCode::OK && trimmed.starts_with('<'))
    {
        return Err(ProviderError::AuthRequired);
    }
    if status == StatusCode::TOO_MANY_REQUESTS {
        return Err(ProviderError::Other(
            "Gemini usage rate limited (HTTP 429)".to_string(),
        ));
    }
    if status.is_server_error() {
        return Err(ProviderError::Other(format!(
            "Gemini usage service temporarily unavailable (HTTP {})",
            status.as_u16()
        )));
    }
    if status != StatusCode::OK {
        return Err(ProviderError::Other(format!(
            "Gemini usage endpoint returned HTTP {}",
            status.as_u16()
        )));
    }

    let json_payload = trimmed
        .strip_prefix(")]}'")
        .map_or(trimmed, str::trim_start);

    let results: Vec<serde_json::Value> = serde_json::from_str(json_payload).map_err(|err| {
        ProviderError::Parse(format!("Invalid Gemini usage GraphQL payload: {err}"))
    })?;

    let data_obj = results
        .iter()
        .filter_map(|item| item.get("data")?.as_object())
        .find(|data| data.contains_key("viewer"))
        .ok_or_else(|| {
            ProviderError::Parse("Gemini usage response missing viewer field".to_string())
        })?;

    let Some(viewer_val) = data_obj.get("viewer") else {
        return Err(ProviderError::Parse(
            "Gemini usage response missing viewer field".to_string(),
        ));
    };
    if viewer_val.is_null() {
        return Err(ProviderError::AuthRequired);
    }

    let usage_info = viewer_val
        .get("rpcs")
        .and_then(|rpcs| rpcs.get("getUsageInfo"))
        .and_then(serde_json::Value::as_object)
        .ok_or_else(|| {
            ProviderError::Parse("Gemini usage response missing rpcs.getUsageInfo".to_string())
        })?;

    let pools = usage_info
        .get("pools")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| {
            ProviderError::Parse("Gemini usage response missing pools array".to_string())
        })?;

    let five_hourly = extract_pool_window(pools, "GXU_FIVE_HOURLY", 300);
    let weekly = extract_pool_window(pools, "GXU_WEEKLY", 10080);

    let mut snapshot = match (five_hourly, weekly) {
        (Some(primary), Some(secondary)) => UsageSnapshot::new(primary)
            .with_primary_label("5 小时会话窗口")
            .with_secondary(secondary)
            .with_secondary_label("7 天总配额"),
        (Some(primary), None) => UsageSnapshot::new(primary).with_primary_label("5 小时会话窗口"),
        (None, Some(weekly_only)) => {
            UsageSnapshot::new(weekly_only).with_primary_label("7 天总配额")
        }
        (None, None) => {
            return Err(ProviderError::Other(
                "当前 Google 账号未返回可用的 Gemini 配额窗口".to_string(),
            ));
        }
    };

    if let Some(plan) = usage_info
        .get("subscriptionTier")
        .and_then(serde_json::Value::as_str)
        .and_then(map_subscription_tier)
    {
        snapshot = snapshot.with_login_method(plan);
    }

    Ok(snapshot)
}

fn extract_pool_window(
    pools: &[serde_json::Value],
    pool_type: &str,
    window_minutes: u32,
) -> Option<RateWindow> {
    let pool = pools.iter().find(|entry| {
        entry
            .get("poolType")
            .and_then(serde_json::Value::as_str)
            .is_some_and(|kind| kind == pool_type)
    })?;

    let pct_fraction = pool
        .get("percentageUsed")
        .and_then(serde_json::Value::as_f64)?;
    if !pct_fraction.is_finite() || pct_fraction < 0.0 {
        return None;
    }

    let used_percent = (pct_fraction * 100.0).clamp(0.0, 100.0);
    let resets_at = pool
        .get("gxu")
        .and_then(|gxu| gxu.get("windowRefreshesAt"))
        .and_then(serde_json::Value::as_str)
        .and_then(parse_rfc3339_utc);

    Some(RateWindow::with_details(
        used_percent,
        Some(window_minutes),
        resets_at,
        None,
    ))
}

fn parse_rfc3339_utc(raw: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(raw.trim())
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}

fn map_subscription_tier(raw: &str) -> Option<&'static str> {
    match raw.trim() {
        "TIER1" => Some("Google AI Pro"),
        "TIER2" => Some("Google AI Ultra"),
        "TIER0" => Some("Gemini"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn create_cookie_db(path: &Path) -> Connection {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("create parent dir");
        }
        let conn = Connection::open(path).expect("open sqlite");
        conn.execute_batch(
            "CREATE TABLE cookies (
                host_key TEXT NOT NULL,
                name TEXT NOT NULL,
                value TEXT NOT NULL,
                encrypted_value BLOB NOT NULL DEFAULT X'',
                path TEXT NOT NULL DEFAULT '/',
                expires_utc INTEGER NOT NULL DEFAULT 0,
                last_access_utc INTEGER NOT NULL DEFAULT 0
            );",
        )
        .expect("create cookies schema");
        conn
    }

    #[test]
    fn loads_gemini_desktop_cookies_with_specific_host_precedence_and_wal_safety() {
        let temp = tempfile::tempdir().expect("tempdir");
        let db_path = temp
            .path()
            .join("gemini")
            .join("Network")
            .join("Cookies");
        let conn = create_cookie_db(&db_path);
        conn.execute_batch("PRAGMA journal_mode = WAL;")
            .expect("enable wal");

        let future_exp = current_chromium_micros() + 3_600_000_000;
        let past_exp = current_chromium_micros() - 3_600_000_000;

        conn.execute(
            "INSERT INTO cookies (host_key, name, value, path, expires_utc, last_access_utc)
             VALUES ('.google.com', '__Secure-1PSID', 'root-val', '/', ?1, 10)",
            [future_exp],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cookies (host_key, name, value, path, expires_utc, last_access_utc)
             VALUES ('gemini.google.com', '__Secure-1PSID', 'gemini-specific', '/', ?1, 5)",
            [future_exp],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cookies (host_key, name, value, path, expires_utc, last_access_utc)
             VALUES ('.google.com', 'EXPIRED_COOKIE', 'gone', '/', ?1, 20)",
            [past_exp],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO cookies (host_key, name, value, path, expires_utc, last_access_utc)
             VALUES ('.google.com', 'SID', 'session-only', '/', 0, 15)",
            [],
        )
        .unwrap();

        let wal_path = crate::core::sqlite_sidecar_path(&db_path, "-wal");
        assert!(wal_path.exists());

        let header = GeminiDesktopCookies::load_cookie_header_from(temp.path())
            .expect("should read cookie header");
        assert!(header.contains("__Secure-1PSID=gemini-specific"));
        assert!(header.contains("SID=session-only"));
        assert!(!header.contains("EXPIRED_COOKIE"));
        assert!(wal_path.exists(), "WAL file must remain untouched");
    }

    #[test]
    fn parses_xssi_prefixed_gemini_web_graphql_usage_pools() {
        let body = r#")]}'
[{"data":{"viewer":{"rpcs":{"getUsageInfo":{"subscriptionTier":"TIER1","pools":[{"poolType":"GXU_WEEKLY","percentageUsed":0.04890075,"gxu":{"windowRefreshesAt":"2026-11-30T07:10:39.589317Z"}},{"poolType":"GXU_FIVE_HOURLY","percentageUsed":0.2,"gxu":{"windowRefreshesAt":"2026-11-30T11:10:39.589129Z"}}],"useOverageAiCredits":false}}}}}]"#;

        let snapshot = parse_usage_graphql_response(StatusCode::OK, body)
            .expect("should parse Gemini GraphQL usage");

        assert_eq!(snapshot.primary_label.as_deref(), Some("5 小时会话窗口"));
        assert!((snapshot.primary.used_percent - 20.0).abs() < 1e-6);
        assert_eq!(snapshot.primary.window_minutes, Some(300));
        assert!(snapshot.primary.resets_at.is_some());

        let secondary = snapshot.secondary.expect("weekly window should be present");
        assert_eq!(snapshot.secondary_label.as_deref(), Some("7 天总配额"));
        assert!((secondary.used_percent - 4.890075).abs() < 1e-5);
        assert_eq!(secondary.window_minutes, Some(10080));
        assert!(secondary.resets_at.is_some());

        assert_eq!(snapshot.login_method.as_deref(), Some("Google AI Pro"));
    }

    #[test]
    fn treats_null_viewer_or_html_login_redirect_as_auth_required() {
        let null_viewer = r#")]}'
[{"data":{"viewer":null}}]"#;
        assert!(matches!(
            parse_usage_graphql_response(StatusCode::OK, null_viewer),
            Err(ProviderError::AuthRequired)
        ));

        let html = "<!DOCTYPE html><html><body>Sign in</body></html>";
        assert!(matches!(
            parse_usage_graphql_response(StatusCode::OK, html),
            Err(ProviderError::AuthRequired)
        ));
    }
}
