//! Gemini provider implementation
//!
//! Supports two quota channels:
//! 1. Official Google Gemini Windows desktop app (`%APPDATA%\gemini`) and web
//!    session (`https://gemini.google.com/usage` via `GEMINI_WEB_GRAPHQL`),
//!    reporting independent 5-hour and 7-day Gemini app usage pools.
//! 2. Legacy/developer Gemini CLI OAuth (`~/.gemini/oauth_creds.json` via
//!    Google Cloud Code `retrieveUserQuota`) as fallback or explicit `cli` mode.

mod api;
mod desktop_web;

use async_trait::async_trait;
use std::time::Duration;

use crate::core::{
    FetchContext, Provider, ProviderError, ProviderFetchResult, ProviderId, ProviderMetadata,
    SourceMode, UsageSnapshot,
};

pub use api::GeminiApi;

/// Gemini provider for fetching AI usage limits
pub struct GeminiProvider {
    metadata: ProviderMetadata,
    api: GeminiApi,
    web_client: reqwest::Client,
}

impl GeminiProvider {
    pub fn new() -> Self {
        let web_client = crate::core::credentialed_http_client_builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            metadata: ProviderMetadata {
                id: ProviderId::Gemini,
                display_name: "Gemini",
                session_label: "Session",
                weekly_label: "Weekly",
                supports_opus: false,
                supports_credits: false,
                default_enabled: true,
                is_primary: false,
                dashboard_url: Some(desktop_web::GEMINI_USAGE_DASHBOARD_URL),
                status_page_url: Some("https://status.cloud.google.com"),
                tertiary_label_key: None,
            },
            api: GeminiApi::new(),
            web_client,
        }
    }

    async fn fetch_cli_usage(&self, ctx: &FetchContext) -> Result<ProviderFetchResult, ProviderError> {
        let (primary, model_specific, email, plan) = self.api.fetch_quota(ctx).await?;
        let mut usage = UsageSnapshot::new(primary);
        if let Some(ms) = model_specific {
            usage = usage.with_model_specific(ms);
        }
        if let Some(e) = email {
            usage = usage.with_email(e);
        }
        usage = usage.with_login_method(plan.unwrap_or_else(|| "Gemini CLI".to_string()));
        Ok(ProviderFetchResult::new(usage, "cli"))
    }
}

impl Default for GeminiProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl Provider for GeminiProvider {
    fn id(&self) -> ProviderId {
        ProviderId::Gemini
    }

    fn metadata(&self) -> &ProviderMetadata {
        &self.metadata
    }

    fn owns_browser_cookie_resolution(&self) -> bool {
        true
    }

    fn cookie_source_scopes_session_only(&self) -> bool {
        true
    }

    async fn fetch_usage(&self, ctx: &FetchContext) -> Result<ProviderFetchResult, ProviderError> {
        match ctx.source_mode {
            SourceMode::Cli => self.fetch_cli_usage(ctx).await,
            SourceMode::Web => match desktop_web::fetch_gemini_web_usage(&self.web_client, ctx).await? {
                Some(result) => Ok(result),
                None => Err(ProviderError::AuthRequired),
            },
            _ => {
                // Default Auto mode: prefer the Gemini desktop app / web usage
                // pools (`gemini.google.com/usage`) first, then fall back to
                // Gemini CLI OAuth credentials if installed.
                match desktop_web::fetch_gemini_web_usage(&self.web_client, ctx).await {
                    Ok(Some(result)) => return Ok(result),
                    Ok(None) => {}
                    Err(web_err) => {
                        if let Ok(cli_result) = self.fetch_cli_usage(ctx).await {
                            return Ok(cli_result);
                        }
                        return Err(web_err);
                    }
                }

                match self.fetch_cli_usage(ctx).await {
                    Ok(cli_result) => Ok(cli_result),
                    Err(ProviderError::NotInstalled(_)) => Err(ProviderError::AuthRequired),
                    Err(other) => Err(other),
                }
            }
        }
    }

    fn available_sources(&self) -> Vec<SourceMode> {
        vec![SourceMode::Auto, SourceMode::Web, SourceMode::Cli]
    }

    fn supports_cli(&self) -> bool {
        true
    }
}
