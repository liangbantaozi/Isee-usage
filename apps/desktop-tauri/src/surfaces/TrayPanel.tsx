import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { BootstrapState, ProviderUsageSnapshot, ThemePreference } from "../types/bridge";

type ResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";
import { useProviders } from "../hooks/useProviders";
import { useSettings } from "../hooks/useSettings";
import { resolveTheme } from "../hooks/useTheme";
import {
  beginFlyoutGesture,
  codexAccountSwitch,
  dismissTrayPanel,
  endFlyoutGesture,
  getAppInfo,
  openExternalUrl,
  openProviderDashboard,
  revealTrayPanelWindow,
  setActiveTokenAccount,
  setFlyoutSize,
} from "../lib/tauri";
import { ColdySnowmanIcon } from "../components/ColdySnowmanIcon";
import { MultiAccountManager } from "../components/MultiAccountManager";
import { PanelScaleControl } from "../components/PanelScaleControl";
import {
  buildProviderRows,
  type IseeUsageProviderId,
  type ProviderRowViewModel,
  type VisualTone,
} from "../lib/iseeusageModel";

const RESIZE_HANDLES: ReadonlyArray<{
  direction: ResizeDirection;
  className: string;
  label: string;
}> = [
  { direction: "North", className: "coldy-resize-handle coldy-resize-handle--n", label: "上边框调整高度" },
  { direction: "South", className: "coldy-resize-handle coldy-resize-handle--s", label: "下边框调整高度" },
  { direction: "West", className: "coldy-resize-handle coldy-resize-handle--w", label: "左边框调整宽度" },
  { direction: "East", className: "coldy-resize-handle coldy-resize-handle--e", label: "右边框调整宽度" },
  { direction: "NorthWest", className: "coldy-resize-handle coldy-resize-handle--nw", label: "左上角调整尺寸" },
  { direction: "NorthEast", className: "coldy-resize-handle coldy-resize-handle--ne", label: "右上角调整尺寸" },
  { direction: "SouthWest", className: "coldy-resize-handle coldy-resize-handle--sw", label: "左下角调整尺寸" },
  { direction: "SouthEast", className: "coldy-resize-handle coldy-resize-handle--se", label: "右下角调整尺寸" },
];

const REFRESH_INTERVAL_OPTIONS = [
  { value: 60, label: "每 1 分钟" },
  { value: 300, label: "每 5 分钟" },
  { value: 900, label: "每 15 分钟" },
  { value: 0, label: "仅手动刷新" },
] as const;

function badgeClassFor(tone: VisualTone): string {
  if (tone === "warn") return "coldy-state-badge coldy-state-badge--warn";
  if (tone === "crit") return "coldy-state-badge coldy-state-badge--crit";
  return "coldy-state-badge coldy-state-badge--neutral";
}

function valueClassFor(tone: VisualTone): string {
  if (tone === "warn") return "coldy-remaining-value coldy-remaining-value--warn";
  if (tone === "crit") return "coldy-remaining-value coldy-remaining-value--crit";
  if (tone === "missing" || tone === "cached") {
    return "coldy-remaining-value coldy-remaining-value--muted";
  }
  return "coldy-remaining-value";
}

function resetClassFor(tone: VisualTone): string {
  if (tone === "warn") return "coldy-reset-text coldy-reset-text--warn";
  if (tone === "crit") return "coldy-reset-text coldy-reset-text--crit";
  if (tone === "missing" || tone === "cached") {
    return "coldy-reset-text coldy-reset-text--muted";
  }
  return "coldy-reset-text";
}

function ProgressBar({ pct, tone }: { pct: number | null; tone: VisualTone }) {
  if (pct === null) {
    return (
      <div
        className="coldy-progress-track coldy-progress-track--missing"
        aria-hidden="true"
        data-testid="progress-missing"
      />
    );
  }
  const clamped = Math.max(0, Math.min(100, pct));
  // 真实 0% 保留 4px 暖橘红微光刻度，与缺字段虚线轨道明显区分
  const width = clamped === 0 ? "4px" : `${clamped}%`;
  const fillClass =
    tone === "warn"
      ? "coldy-progress-fill coldy-progress-fill--warn"
      : tone === "crit"
        ? "coldy-progress-fill coldy-progress-fill--crit"
        : tone === "cached"
          ? "coldy-progress-fill coldy-progress-fill--cached"
          : "coldy-progress-fill";

  return (
    <div className="coldy-progress-track" aria-hidden="true">
      <div className={fillClass} style={{ width }} />
    </div>
  );
}

function formatClockHHMM(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export default function TrayPanel({ state }: { state: BootstrapState }) {
  const { settings, update } = useSettings(state.settings);
  const { providers, isRefreshing, refresh, lastRefresh } = useProviders({
    initialRefreshDelayMs: 60,
    refreshOnMount: true,
    forceRefreshOnMount: settings.refreshAllProvidersOnMenuOpen,
  });

  const [expandedId, setExpandedId] = useState<IseeUsageProviderId | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [dataDir, setDataDir] = useState<string>(".\\data\\");
  const [appVersion, setAppVersion] = useState<string>("0.3.4");
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>("等待刷新");

  const lastGoodMapRef = useRef<Map<string, ProviderUsageSnapshot>>(new Map());
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isUserResizingRef = useRef<boolean>(false);

  // Reveal detached flyout window on first paint.
  useEffect(() => {
    void revealTrayPanelWindow().catch(() => {});
  }, []);

  // Persist flyout logical size after user border drag-resizes and release gesture blur guard.
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }
    let timer: number | undefined;
    const onResize = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        timer = undefined;
        const win = getCurrentWindow();
        void Promise.all([win.innerSize(), win.scaleFactor()])
          .then(([phys, dpr]) => {
            const scale = dpr && dpr > 0 ? dpr : 1;
            const logicalW = Math.round(phys.width / scale);
            const logicalH = Math.round(phys.height / scale);
            if (logicalW >= 300 && logicalH >= 360) {
              void setFlyoutSize(logicalW, logicalH).catch(() => {});
            }
          })
          .catch(() => {})
          .finally(() => {
            if (isUserResizingRef.current) {
              isUserResizingRef.current = false;
              void endFlyoutGesture().catch(() => {});
            }
          });
      }, 250);
    };
    const onPointerUp = () => {
      if (isUserResizingRef.current) {
        isUserResizingRef.current = false;
        void endFlyoutGesture().catch(() => {});
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const handleResizePointerDown = useCallback(
    (direction: ResizeDirection) => (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      isUserResizingRef.current = true;
      void beginFlyoutGesture()
        .catch(() => {})
        .finally(() => {
          if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
            void getCurrentWindow()
              .startResizeDragging(direction)
              .catch(() => {});
          }
        });
    },
    [],
  );

  // Load read-only portable data dir & version for compact settings panel.
  useEffect(() => {
    let active = true;
    getAppInfo()
      .then((info) => {
        if (!active) return;
        if (info.dataDir) setDataDir(info.dataDir);
        if (info.version) setAppVersion(info.version);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Remember each provider's last known healthy snapshot so transient failures
  // can surface clearly as "缓存旧值" rather than blanking out.
  useEffect(() => {
    for (const snap of providers) {
      if (!snap.error && !snap.primary.isInformational) {
        lastGoodMapRef.current.set(snap.providerId, snap);
      }
    }
  }, [providers]);

  useEffect(() => {
    if (lastRefresh) {
      setLastUpdatedLabel(`刚刚更新 · ${formatClockHHMM(new Date())}`);
    } else if (providers.length > 0) {
      setLastUpdatedLabel(`已加载缓存 · ${formatClockHHMM(new Date())}`);
    }
  }, [lastRefresh, providers.length]);

  const rows = useMemo<ProviderRowViewModel[]>(
    () => buildProviderRows(providers, lastGoodMapRef.current),
    [providers],
  );

  const effectiveTheme = resolveTheme(settings.theme);

  const handleToggleTheme = useCallback(() => {
    const next: ThemePreference = effectiveTheme === "light" ? "dark" : "light";
    void update({ theme: next });
  }, [effectiveTheme, update]);

  const handleOpenOfficial = useCallback((row: ProviderRowViewModel) => {
    void openProviderDashboard(row.id).catch(() => {
      void openExternalUrl(row.officialUrl).catch(() => {});
    });
  }, []);

  const handleToggleRow = useCallback((id: IseeUsageProviderId, index: number) => {
    setSelectedIndex(index);
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  const handleSwitchAccount = useCallback(
    async (providerId: IseeUsageProviderId, accountId: string) => {
      try {
        if (providerId === "codex") {
          if (typeof codexAccountSwitch === "function") {
            await codexAccountSwitch(accountId);
          }
        } else if (typeof setActiveTokenAccount === "function") {
          await setActiveTokenAccount(providerId, accountId);
        }
        refresh();
      } catch {
        // Non-fatal: user can retry from settings panel.
      }
    },
    [refresh],
  );

  // Keyboard navigation: ↑ / ↓ select provider, Enter toggle details, Esc collapse or dismiss.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (expandedId !== null) {
          setExpandedId(null);
          return;
        }
        void dismissTrayPanel().catch(() => {});
        return;
      }

      if (settingsOpen) return;
      const activeTag = (document.activeElement?.tagName ?? "").toLowerCase();
      if (activeTag === "select" || activeTag === "input" || activeTag === "textarea") {
        return;
      }

      if (event.key === "ArrowDown") {
        event.preventDefault();
        const nextIdx = (selectedIndex + 1) % rows.length;
        setSelectedIndex(nextIdx);
        triggerRefs.current[nextIdx]?.focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        const nextIdx = (selectedIndex - 1 + rows.length) % rows.length;
        setSelectedIndex(nextIdx);
        triggerRefs.current[nextIdx]?.focus();
      } else if (event.key === "Enter") {
        const target = document.activeElement as HTMLElement | null;
        if (target && target.closest(".coldy-detail-actions, .coldy-header-actions")) {
          return;
        }
        const current = rows[selectedIndex];
        if (current) {
          event.preventDefault();
          setExpandedId((prev) => (prev === current.id ? null : current.id));
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expandedId, rows, selectedIndex, settingsOpen]);

  const issueCount = rows.filter(
    (r) => r.tone === "missing" || r.tone === "cached" || r.tone === "crit",
  ).length;

  const headerDotClass = isRefreshing
    ? "coldy-status-dot coldy-status-dot--spinning"
    : issueCount > 0
      ? "coldy-status-dot coldy-status-dot--warn"
      : "coldy-status-dot";

  const headerStatusText = isRefreshing
    ? `正在刷新 ${rows.length} 个平台…`
    : issueCount > 0
      ? `${lastUpdatedLabel} · ${issueCount} 项需关注`
      : lastUpdatedLabel;

  return (
    <section
      className="coldy-flyout"
      aria-label="IseeUsage 额度托盘面板"
      data-testid="iseeusage-tray-panel"
    >
      {/* 四边与四角缩放热区：按下前先武装防失焦保护，拖拽边框不会自动关闭 */}
      {RESIZE_HANDLES.map((handle) => (
        <div
          key={handle.direction}
          className={handle.className}
          aria-hidden="true"
          title={handle.label}
          data-testid={`flyout-resize-${handle.direction.toLowerCase()}`}
          onPointerDown={handleResizePointerDown(handle.direction)}
        />
      ))}

      {/* 顶部栏：雪人徽标 + IseeUsage + 刷新状态 + 手动刷新 + 浅/深色切换 + 精简设置 */}
      <header className="coldy-flyout__header">
        <div className="coldy-brand">
          <ColdySnowmanIcon className="coldy-brand__logo" />
          <div className="coldy-brand__meta">
            <div className="coldy-brand__name">IseeUsage</div>
            <div className="coldy-brand__status" role="status" aria-live="polite">
              <span className={headerDotClass} aria-hidden="true" />
              <span>{headerStatusText}</span>
            </div>
          </div>
        </div>

        <div className="coldy-header-actions">
          <button
            type="button"
            className={`coldy-icon-btn${isRefreshing ? " coldy-icon-btn--spin" : ""}`}
            onClick={refresh}
            title="立即刷新全部平台"
            aria-label="立即刷新全部平台"
            disabled={isRefreshing}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M13.2 6.6A5.4 5.4 0 0 0 3.5 4.8M2.8 9.4a5.4 5.4 0 0 0 9.7 1.8" />
              <path d="M13.5 3.6v3.1h-3.1M2.5 12.4V9.3h3.1" />
            </svg>
          </button>

          <button
            type="button"
            className="coldy-icon-btn"
            onClick={handleToggleTheme}
            title={
              effectiveTheme === "light"
                ? "切换到深色 · 冰岛黑沙滩"
                : "切换到浅色 · 冰川雪原"
            }
            aria-label="切换浅色或深色主题"
          >
            {effectiveTheme === "light" ? (
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.45"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12.9 9.8A5.2 5.2 0 0 1 6.2 3.1a5.4 5.4 0 1 0 6.7 6.7Z" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.45"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="2.6" />
                <path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M3.6 12.4l1-1M11.4 4.6l1-1" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="coldy-icon-btn"
            onClick={() => setSettingsOpen((prev) => !prev)}
            title="精简设置"
            aria-label="精简设置"
            aria-pressed={settingsOpen}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="8" cy="8" r="2.1" />
              <path d="M8 1.9v1.5M8 12.6v1.5M1.9 8h1.5M12.6 8h1.5M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M3.7 12.3l1.1-1.1M11.2 4.8l1.1-1.1" />
            </svg>
          </button>
        </div>
      </header>

      {/* 主体：4 平台首屏总览 或 精简设置内嵌视图 */}
      {settingsOpen ? (
        <div className="coldy-settings-view" data-testid="tray-inline-settings">
          <div className="coldy-settings-head">
            <button
              type="button"
              className="coldy-settings-back"
              onClick={() => setSettingsOpen(false)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M10 3.5L5.5 8L10 12.5" />
              </svg>
              返回额度总览
            </button>
            <span className="coldy-settings-title">精简设置</span>
          </div>

          <div className="coldy-settings-group">
            <div className="coldy-setting-row">
              <div>
                <div className="coldy-setting-row__title">后台刷新频率</div>
                <div className="coldy-setting-row__desc">仅刷新面板中的 {rows.length} 个平台</div>
              </div>
              <select
                className="coldy-setting-select"
                aria-label="后台刷新频率"
                value={String(settings.refreshIntervalSecs)}
                onChange={(e) => void update({ refreshIntervalSecs: Number(e.target.value) })}
              >
                {REFRESH_INTERVAL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="coldy-setting-row">
              <div>
                <div className="coldy-setting-row__title">外观主题</div>
                <div className="coldy-setting-row__desc">冰川雪原（浅）/ 冰岛黑沙滩（深）</div>
              </div>
              <select
                className="coldy-setting-select"
                aria-label="外观主题"
                value={settings.theme}
                onChange={(e) => void update({ theme: e.target.value as ThemePreference })}
              >
                <option value="light">浅色 · 冰川雪原</option>
                <option value="dark">深色 · 冰岛黑沙滩</option>
                <option value="auto">跟随系统</option>
              </select>
            </div>

            <div className="coldy-setting-row coldy-setting-row--stack">
              <div>
                <div className="coldy-setting-row__title">面板显示比例</div>
                <div className="coldy-setting-row__desc">
                  支持 100% ~ 200%，也可直接拖动托盘面板边缘调整窗口大小
                </div>
              </div>
              <PanelScaleControl
                value={settings.trayScalePercent}
                onChange={(nextPercent) => void update({ trayScalePercent: nextPercent })}
              />
            </div>

            <div className="coldy-setting-row">
              <div>
                <div className="coldy-setting-row__title">开机自启动</div>
                <div className="coldy-setting-row__desc">登录 Windows 后自动在系统托盘常驻</div>
              </div>
              <button
                type="button"
                className="coldy-switch-btn"
                role="switch"
                aria-checked={settings.startAtLogin}
                aria-label="开机自启动"
                onClick={() => void update({ startAtLogin: !settings.startAtLogin })}
              />
            </div>

            <div className="coldy-setting-row">
              <div>
                <div className="coldy-setting-row__title">便携数据目录</div>
                <div className="coldy-setting-row__desc">只读展示，运行缓存保存在程序同级目录</div>
              </div>
              <span className="coldy-path-code" title={dataDir}>
                {dataDir}
              </span>
            </div>
          </div>

          <MultiAccountManager compact onAccountsChanged={refresh} />

          <div className="coldy-about-card">
            <div className="coldy-about-card__title">关于 IseeUsage v{appVersion}</div>
            <div>MIT License · 基于 Win-CodexBar / CodexBar 二次开发。</div>
          </div>
        </div>
      ) : (
        <div
          className="coldy-flyout__body"
          role="list"
          aria-label="AI 平台剩余额度列表"
        >
          {rows.map((row, index) => {
            const isExpanded = expandedId === row.id;
            const isSelected = selectedIndex === index;
            const remainingDisplay =
              row.remainingPct === null ? "—" : `${row.remainingPct}%`;

            return (
              <article
                key={row.id}
                role="listitem"
                data-testid={`provider-row-${row.id}`}
                className={`coldy-provider-card${
                  isExpanded ? " coldy-provider-card--expanded" : ""
                }${isSelected ? " coldy-provider-card--selected" : ""}`}
              >
                <button
                  ref={(el) => {
                    triggerRefs.current[index] = el;
                  }}
                  type="button"
                  className="coldy-provider-card__trigger"
                  aria-expanded={isExpanded}
                  aria-controls={`detail-${row.id}`}
                  onClick={() => handleToggleRow(row.id, index)}
                  onFocus={() => setSelectedIndex(index)}
                >
                  <div className="coldy-row-top">
                    <div className="coldy-provider-title-wrap">
                      <span className="coldy-provider-name">{row.displayName}</span>
                      {row.accountCount > 1 && (
                        <span
                          className="coldy-account-count-badge"
                          data-testid={`account-count-${row.id}`}
                        >
                          {row.accountCount} 账号
                        </span>
                      )}
                      {row.badge && (
                        <span className={badgeClassFor(row.tone)}>{row.badge}</span>
                      )}
                    </div>
                    <div className="coldy-remaining-wrap">
                      {row.remainingPct !== null && (
                        <span className="coldy-remaining-label">剩余</span>
                      )}
                      <span
                        className={valueClassFor(row.tone)}
                        data-testid={`remaining-${row.id}`}
                      >
                        {remainingDisplay}
                      </span>
                    </div>
                  </div>

                  <ProgressBar pct={row.remainingPct} tone={row.tone} />

                  <div className="coldy-row-bottom">
                    <span className="coldy-window-label" title={row.primaryWindowLabel}>
                      {row.primaryWindowLabel}
                    </span>
                    <span className="coldy-reset-meta">
                      <span className={resetClassFor(row.tone)} title={row.resetText}>
                        {row.resetText}
                      </span>
                      <svg
                        className="coldy-chevron"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M4.2 6.2L8 10l3.8-3.8" />
                      </svg>
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div
                    className="coldy-provider-detail"
                    id={`detail-${row.id}`}
                    data-testid={`provider-detail-${row.id}`}
                  >
                    {row.accounts.length > 0 && (
                      <div
                        className="coldy-accounts-section"
                        data-testid={`provider-accounts-${row.id}`}
                      >
                        <div className="coldy-accounts-section__head">
                          <span>已配置账号（{row.accounts.length}）</span>
                          <button
                            type="button"
                            className="coldy-accounts-manage-link"
                            onClick={() => setSettingsOpen(true)}
                          >
                            管理账号
                          </button>
                        </div>
                        <div className="coldy-accounts-list">
                          {row.accounts.map((acc) => (
                            <div
                              key={acc.accountId}
                              className={`coldy-account-card${
                                acc.isActive ? " coldy-account-card--active" : ""
                              }`}
                              data-testid={`account-lane-${row.id}-${acc.accountId}`}
                            >
                              <div className="coldy-account-card__top">
                                <div className="coldy-account-card__title">
                                  <span className="coldy-account-card__name" title={acc.label}>
                                    {acc.label}
                                  </span>
                                  {acc.isActive && (
                                    <span className="coldy-ma-active-pill">默认</span>
                                  )}
                                  {acc.badge && (
                                    <span className={badgeClassFor(acc.tone)}>{acc.badge}</span>
                                  )}
                                </div>
                                <div className="coldy-account-card__right">
                                  <span className="coldy-subwindow__val">
                                    {acc.remainingPct === null
                                      ? "—"
                                      : `剩余 ${acc.remainingPct}%`}
                                  </span>
                                  {!acc.isActive && (
                                    <button
                                      type="button"
                                      className="coldy-ma-mini-btn"
                                      onClick={() =>
                                        void handleSwitchAccount(row.id, acc.accountId)
                                      }
                                    >
                                      设为默认
                                    </button>
                                  )}
                                </div>
                              </div>
                              <ProgressBar pct={acc.remainingPct} tone={acc.tone} />
                              <div className="coldy-account-card__meta">
                                <span>{acc.resetText}</span>
                                {acc.secondarySummary && <span>{acc.secondarySummary}</span>}
                              </div>
                              {acc.errorText && (
                                <div className="coldy-account-card__err" title={acc.errorText}>
                                  {acc.errorText}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {row.notice && (
                      <div
                        className={`coldy-detail-notice${
                          row.notice.kind === "warn"
                            ? " coldy-detail-notice--warn"
                            : row.notice.kind === "crit"
                              ? " coldy-detail-notice--crit"
                              : ""
                        }`}
                      >
                        {row.notice.text}
                      </div>
                    )}

                    {row.subwindows.length > 0 && (
                      <div className="coldy-subwindows">
                        {row.subwindows.map((sw) => (
                          <div className="coldy-subwindow" key={sw.id}>
                            <div className="coldy-subwindow__head">
                              <span className="coldy-subwindow__name" title={sw.name}>
                                {sw.name}
                              </span>
                              <span className="coldy-subwindow__val">
                                {sw.remainingPct === null
                                  ? "—"
                                  : `剩余 ${sw.remainingPct}%`}
                              </span>
                            </div>
                            <ProgressBar pct={sw.remainingPct} tone={sw.tone} />
                            <div className="coldy-subwindow__reset">{sw.resetText}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    <dl className="coldy-meta-grid">
                      <dt>数据来源</dt>
                      <dd title={row.sourceText}>{row.sourceText}</dd>
                      <dt>最后成功更新</dt>
                      <dd>{row.updatedAtText}</dd>
                    </dl>

                    <div className="coldy-detail-actions">
                      <button
                        type="button"
                        className="coldy-detail-btn coldy-detail-btn--primary"
                        onClick={() => handleOpenOfficial(row)}
                      >
                        <svg
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M9.5 2.5h4v4M13.3 2.7L7.6 8.4M12.5 9.2v3.1a1.2 1.2 0 0 1-1.2 1.2H3.7a1.2 1.2 0 0 1-1.2-1.2V4.7a1.2 1.2 0 0 1 1.2-1.2h3.1" />
                        </svg>
                        {row.id === "doubao" ? "打开豆包工作官网" : "打开官方额度页"}
                      </button>
                      <button
                        type="button"
                        className="coldy-detail-btn"
                        onClick={refresh}
                        disabled={isRefreshing}
                      >
                        重新刷新
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* 底部极简提示栏 */}
      <footer className="coldy-flyout__footer">
        <div className="coldy-kbd-hint">
          <span>
            <kbd className="coldy-kbd">↑</kbd>
            <kbd className="coldy-kbd">↓</kbd> 选择
          </span>
          <span>
            <kbd className="coldy-kbd">Enter</kbd> 展开
          </span>
          <span>
            <kbd className="coldy-kbd">Esc</kbd> 收起
          </span>
        </div>
        <span>v{appVersion} · {rows.length} 平台</span>
      </footer>
    </section>
  );
}
