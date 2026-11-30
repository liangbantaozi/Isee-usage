import type {
  AccountLaneSnapshot,
  ProviderUsageSnapshot,
  RateWindowSnapshot,
} from "../types/bridge";

export type IseeUsageProviderId =
  | "antigravity"
  | "gemini"
  | "codex"
  | "claude"
  | "doubao";

export interface IseeUsageProviderMeta {
  id: IseeUsageProviderId;
  displayName: string;
  defaultWindowLabel: string;
  officialUrl: string;
}

/** IseeUsage provider whitelist in fixed display order. */
export const ISEEUSAGE_PROVIDERS: readonly IseeUsageProviderMeta[] = [
  {
    id: "antigravity",
    displayName: "Antigravity",
    defaultWindowLabel: "5 小时主力配额",
    officialUrl: "https://antigravity.ai/account/usage",
  },
  {
    id: "gemini",
    displayName: "Gemini",
    defaultWindowLabel: "5 小时会话窗口",
    officialUrl: "https://gemini.google.com/usage",
  },
  {
    id: "codex",
    displayName: "Codex",
    defaultWindowLabel: "5 小时会话窗口",
    officialUrl: "https://chatgpt.com/codex/settings/usage",
  },
  {
    id: "claude",
    displayName: "Claude Code",
    defaultWindowLabel: "5 小时会话窗口",
    officialUrl: "https://claude.ai/settings/usage",
  },
  {
    id: "doubao",
    displayName: "豆包工作",
    defaultWindowLabel: "每日工作配额",
    officialUrl: "https://www.doubao.com/work",
  },
] as const;

export type ProviderViewStatus =
  | "normal"
  | "low"
  | "exhausted"
  | "unauthenticated"
  | "clientOffline"
  | "serviceUnavailable"
  | "noWindow"
  | "cached"
  | "doubaoAutoFailed";

export type VisualTone = "normal" | "warn" | "crit" | "cached" | "missing";

export interface QuotaSubWindowView {
  id: string;
  name: string;
  remainingPct: number | null;
  resetText: string;
  tone: VisualTone;
}

export interface AccountLaneViewModel {
  accountId: string;
  label: string;
  isActive: boolean;
  remainingPct: number | null;
  primaryWindowLabel: string;
  resetText: string;
  secondarySummary: string | null;
  tone: VisualTone;
  badge: string | null;
  errorText: string | null;
}

export interface ProviderRowViewModel {
  id: IseeUsageProviderId;
  displayName: string;
  status: ProviderViewStatus;
  tone: VisualTone;
  badge: string | null;
  /** `null` means missing/unavailable and MUST render as "—" (never 0%). */
  remainingPct: number | null;
  primaryWindowLabel: string;
  resetText: string;
  sourceText: string;
  updatedAtText: string;
  officialUrl: string;
  notice: { kind: "neutral" | "warn" | "crit"; text: string } | null;
  subwindows: QuotaSubWindowView[];
  accounts: AccountLaneViewModel[];
  accountCount: number;
}

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function computeRemainingPct(window: RateWindowSnapshot | null | undefined): number | null {
  if (!window || window.isInformational) {
    return null;
  }
  if (typeof window.remainingPercent === "number" && Number.isFinite(window.remainingPercent)) {
    return clampPct(window.remainingPercent);
  }
  if (typeof window.usedPercent === "number" && Number.isFinite(window.usedPercent)) {
    return clampPct(100 - window.usedPercent);
  }
  return null;
}

export function formatWindowLabel(rawLabel: string | null | undefined, windowMinutes?: number | null): string {
  const trimmed = rawLabel?.trim();
  if (trimmed) {
    const lower = trimmed.toLowerCase();
    if (lower === "session" || lower === "5h" || lower === "5-hour") return "5 小时会话窗口";
    if (lower === "weekly" || lower === "7d" || lower === "7-day") return "7 天总配额";
    if (lower === "monthly" || lower === "month") return "月度配额";
    if (lower === "daily" || lower === "day") return "每日配额";
    return trimmed;
  }
  if (windowMinutes === 300) return "5 小时会话窗口";
  if (windowMinutes === 10080) return "7 天总配额";
  if (windowMinutes === 1440) return "每日配额";
  return "主配额窗口";
}

export function formatResetTime(
  resetsAt: string | null | undefined,
  resetDescription: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (resetsAt) {
    const targetMs = Date.parse(resetsAt);
    if (Number.isFinite(targetMs)) {
      const diffMs = targetMs - nowMs;
      const targetDate = new Date(targetMs);
      const hh = String(targetDate.getHours()).padStart(2, "0");
      const mm = String(targetDate.getMinutes()).padStart(2, "0");
      const timeStr = `${hh}:${mm}`;

      if (diffMs <= 0) {
        return `即将重置 · ${timeStr}`;
      }
      const totalMins = Math.ceil(diffMs / 60_000);
      if (totalMins < 60) {
        return `${totalMins} 分钟后重置 · ${timeStr}`;
      }
      const hours = Math.floor(totalMins / 60);
      const mins = totalMins % 60;
      if (hours < 24) {
        return mins > 0
          ? `${hours} 小时 ${mins} 分后重置 · ${timeStr}`
          : `${hours} 小时后重置 · ${timeStr}`;
      }
      const days = Math.floor(hours / 24);
      const remHours = hours % 24;
      return remHours > 0
        ? `${days} 天 ${remHours} 小时后重置`
        : `${days} 天后重置`;
    }
  }
  const desc = resetDescription?.trim();
  if (desc) {
    return desc;
  }
  return "重置时间：—";
}

export function formatUpdatedAt(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function classifyErrorStatus(
  id: IseeUsageProviderId,
  snapshot: ProviderUsageSnapshot,
): Exclude<ProviderViewStatus, "normal" | "low" | "exhausted" | "noWindow" | "cached"> {
  const err = (snapshot.error ?? "").toLowerCase();
  if (id === "doubao") {
    return "doubaoAutoFailed";
  }
  if (
    snapshot.errorState === "needsAuthentication" ||
    snapshot.errorState === "expiredSession" ||
    err.includes("auth") ||
    err.includes("login") ||
    err.includes("sign in") ||
    err.includes("cookie") ||
    err.includes("expired") ||
    err.includes("unauthorized") ||
    err.includes("401") ||
    err.includes("登录")
  ) {
    return "unauthenticated";
  }
  if (
    snapshot.errorState === "localRuntimeOffline" ||
    err.includes("not running") ||
    err.includes("not installed") ||
    err.includes("offline") ||
    err.includes("connection refused") ||
    err.includes("未运行") ||
    err.includes("未安装")
  ) {
    return "clientOffline";
  }
  return "serviceUnavailable";
}

function toneForRemaining(pct: number | null, cached = false): VisualTone {
  if (pct === null) return "missing";
  if (cached) return "cached";
  if (pct === 0) return "crit";
  if (pct < 20) return "warn";
  return "normal";
}

function extractSubwindows(
  snapshot: ProviderUsageSnapshot,
  meta: IseeUsageProviderMeta,
  nowMs: number,
  isCached: boolean,
): QuotaSubWindowView[] {
  const rows: QuotaSubWindowView[] = [];
  const pushWindow = (
    id: string,
    label: string,
    win: RateWindowSnapshot | null | undefined,
  ) => {
    if (!win) return;
    const pct = computeRemainingPct(win);
    rows.push({
      id,
      name: label,
      remainingPct: pct,
      resetText: win.isInformational
        ? "套餐无此窗口"
        : formatResetTime(win.resetsAt, win.resetDescription, nowMs),
      tone: toneForRemaining(pct, isCached),
    });
  };

  pushWindow(
    "primary",
    formatWindowLabel(snapshot.primaryLabel ?? meta.defaultWindowLabel, snapshot.primary.windowMinutes),
    snapshot.primary,
  );
  if (snapshot.secondary) {
    pushWindow(
      "secondary",
      formatWindowLabel(snapshot.secondaryLabel ?? "7 天总配额", snapshot.secondary.windowMinutes),
      snapshot.secondary,
    );
  }
  if (snapshot.modelSpecific) {
    pushWindow("model", "模型专属配额", snapshot.modelSpecific);
  }
  if (snapshot.tertiary) {
    pushWindow(
      "tertiary",
      formatWindowLabel(snapshot.tertiaryLabel ?? "月度配额", snapshot.tertiary.windowMinutes),
      snapshot.tertiary,
    );
  }
  for (const extra of snapshot.extraRateWindows ?? []) {
    pushWindow(`extra:${extra.id}`, extra.title, extra.window);
  }
  return rows;
}

function extractAccountLanes(
  lanes: readonly AccountLaneSnapshot[] | undefined,
  meta: IseeUsageProviderMeta,
  nowMs: number,
): AccountLaneViewModel[] {
  if (!lanes || lanes.length === 0) {
    return [];
  }
  return lanes.map((lane) => {
    const label = lane.label.trim() || `${meta.displayName} 账号`;
    const primaryWindowLabel = formatWindowLabel(
      lane.primaryLabel ?? meta.defaultWindowLabel,
      lane.primary.windowMinutes,
    );
    const hasError = Boolean(lane.error && lane.error.trim().length > 0);
    if (hasError) {
      const errLower = (lane.error ?? "").toLowerCase();
      const isAuth =
        lane.errorState === "needsAuthentication" ||
        lane.errorState === "expiredSession" ||
        errLower.includes("auth") ||
        errLower.includes("login") ||
        errLower.includes("cookie") ||
        errLower.includes("401");
      return {
        accountId: lane.accountId,
        label,
        isActive: lane.isActive,
        remainingPct: null,
        primaryWindowLabel,
        resetText: isAuth ? "需重新登录" : "读取失败",
        secondarySummary: null,
        tone: "missing",
        badge: isAuth ? "未登录" : "异常",
        errorText: lane.error,
      };
    }

    const activeWin =
      lane.primary.isInformational && lane.secondary && !lane.secondary.isInformational
        ? lane.secondary
        : lane.primary;
    const rawPct = computeRemainingPct(activeWin);
    const remainingPct =
      rawPct === null ? null : rawPct === 0 || activeWin.isExhausted ? 0 : rawPct;
    const tone = toneForRemaining(remainingPct, false);
    const badge =
      remainingPct === null
        ? "无此窗口"
        : remainingPct === 0
          ? "已耗尽"
          : remainingPct < 20
            ? "偏低"
            : null;
    const resetText =
      remainingPct === null
        ? activeWin.resetDescription?.trim() || "暂无窗口数据"
        : formatResetTime(activeWin.resetsAt, activeWin.resetDescription, nowMs);

    let secondarySummary: string | null = null;
    if (lane.secondary && activeWin !== lane.secondary) {
      const secPct = computeRemainingPct(lane.secondary);
      if (secPct !== null) {
        const secLabel = formatWindowLabel(
          lane.secondaryLabel ?? "7 天总配额",
          lane.secondary.windowMinutes,
        );
        secondarySummary = `${secLabel} ${secPct}%`;
      }
    }

    return {
      accountId: lane.accountId,
      label,
      isActive: lane.isActive,
      remainingPct,
      primaryWindowLabel,
      resetText,
      secondarySummary,
      tone,
      badge,
      errorText: null,
    };
  });
}

/**
 * Resolve one provider row view model, strictly separating:
 *  - real 0% exhausted vs missing fields ("—")
 *  - unauthenticated / client offline / service unavailable / no-window / cached stale / Doubao auto-read fallback
 */
export function buildProviderRowViewModel(
  meta: IseeUsageProviderMeta,
  snapshot: ProviderUsageSnapshot | undefined,
  lastGoodSnapshot: ProviderUsageSnapshot | undefined,
  nowMs: number = Date.now(),
): ProviderRowViewModel {
  const base = buildBaseProviderRowViewModel(meta, snapshot, lastGoodSnapshot, nowMs);
  const accounts = extractAccountLanes(snapshot?.accountLanes, meta, nowMs);
  return {
    ...base,
    accounts,
    accountCount: accounts.length,
  };
}

function buildBaseProviderRowViewModel(
  meta: IseeUsageProviderMeta,
  snapshot: ProviderUsageSnapshot | undefined,
  lastGoodSnapshot: ProviderUsageSnapshot | undefined,
  nowMs: number = Date.now(),
): Omit<ProviderRowViewModel, "accounts" | "accountCount"> {
  if (!snapshot) {
    return {
      id: meta.id,
      displayName: meta.displayName,
      status: meta.id === "doubao" ? "doubaoAutoFailed" : "serviceUnavailable",
      tone: "missing",
      badge: "等待读取",
      remainingPct: null,
      primaryWindowLabel: meta.defaultWindowLabel,
      resetText: "重置时间：—",
      sourceText: "—",
      updatedAtText: "—",
      officialUrl: meta.officialUrl,
      notice: {
        kind: "neutral",
        text: "尚未获取到有效额度数据，缺失字段以「—」展示，点击刷新重试。",
      },
      subwindows: [],
    };
  }

  const hasError = Boolean(snapshot.error && snapshot.error.trim().length > 0);
  const isCachedSource = snapshot.sourceLabel.toLowerCase().includes("cache") ||
    snapshot.sourceLabel.includes("缓存");

  // Case 1: Current fetch failed, or backend surfaced an error alongside a cached snapshot.
  if (hasError) {
    const errStatus = classifyErrorStatus(meta.id, snapshot);
    const cachedSource = lastGoodSnapshot ?? (
      !snapshot.primary.isInformational &&
      snapshot.sourceLabel.trim().length > 0 &&
      isCachedSource
        ? snapshot
        : undefined
    );

    // If we have a valid last-good cached snapshot, show it clearly as stale cache (not live).
    if (cachedSource && meta.id !== "doubao") {
      const cachedPrimary = cachedSource.primary.isInformational && cachedSource.secondary
        ? cachedSource.secondary
        : cachedSource.primary;
      const cachedPct = computeRemainingPct(cachedPrimary);
      if (cachedPct !== null) {
        const badgeText =
          errStatus === "clientOffline"
            ? "客户端未运行 · 缓存"
            : errStatus === "unauthenticated"
              ? "登录失效 · 缓存"
              : "缓存旧值";
        return {
          id: meta.id,
          displayName: meta.displayName,
          status: "cached",
          tone: "cached",
          badge: badgeText,
          remainingPct: cachedPct,
          primaryWindowLabel: formatWindowLabel(
            cachedSource.primaryLabel ?? meta.defaultWindowLabel,
            cachedPrimary.windowMinutes,
          ),
          resetText: `非实时缓存 · ${formatUpdatedAt(cachedSource.updatedAt)}`,
          sourceText: cachedSource.sourceLabel ? `${cachedSource.sourceLabel}（缓存旧值）` : "本地缓存旧值",
          updatedAtText: `${formatUpdatedAt(cachedSource.updatedAt)}（缓存旧值）`,
          officialUrl: meta.officialUrl,
          notice: {
            kind: "neutral",
            text: `本次刷新失败（${snapshot.error}），当前展示上次成功缓存旧值。`,
          },
          subwindows: extractSubwindows(cachedSource, meta, nowMs, true),
        };
      }
    }

    // Otherwise no valid cached number: MUST show "—" (never 0% or fabricated 100%).
    const errorMeta: Record<
      typeof errStatus,
      { badge: string; resetText: string; noticeText: string }
    > = {
      unauthenticated: {
        badge: "未登录",
        resetText: "登录已失效 · 需重新登录",
        noticeText: `认证状态失效或尚未登录（${snapshot.error}）。所有缺失字段统一显示为「—」，请登录后手动刷新。`,
      },
      clientOffline: {
        badge: "客户端未运行",
        resetText: "未检测到本地服务",
        noticeText: `未检测到运行中的本地客户端（${snapshot.error}）。请启动对应客户端后重新刷新。`,
      },
      serviceUnavailable: {
        badge: "服务不可用",
        resetText: "刷新失败 · 稍后重试",
        noticeText: `服务暂时不可用或触发限流退避（${snapshot.error}）。缺失字段以「—」展示。`,
      },
      doubaoAutoFailed: {
        badge: "自动读取未通过",
        resetText: "个人版额度请在客户端查看",
        noticeText: `豆包工作自动读取未通过（${snapshot.error}），剩余额度显示为「—」。个人版请在豆包工作客户端的「设置 → 订阅与额度管理」查看。`,
      },
    };
    const info = errorMeta[errStatus];
    return {
      id: meta.id,
      displayName: meta.displayName,
      status: errStatus,
      tone: "missing",
      badge: info.badge,
      remainingPct: null,
      primaryWindowLabel: meta.defaultWindowLabel,
      resetText: info.resetText,
      sourceText: snapshot.sourceLabel.trim() || "—",
      updatedAtText: "尚无成功记录",
      officialUrl: meta.officialUrl,
      notice: { kind: "neutral", text: info.noticeText },
      subwindows: [],
    };
  }

  // Case 2: No error, check if primary window is informational / missing ("套餐无此窗口").
  const activeWindow =
    snapshot.primary.isInformational && snapshot.secondary && !snapshot.secondary.isInformational
      ? snapshot.secondary
      : snapshot.primary;
  const activeLabel =
    snapshot.primary.isInformational && snapshot.secondary && !snapshot.secondary.isInformational
      ? formatWindowLabel(snapshot.secondaryLabel ?? "7 天总配额", snapshot.secondary.windowMinutes)
      : formatWindowLabel(snapshot.primaryLabel ?? meta.defaultWindowLabel, snapshot.primary.windowMinutes);

  const remainingPct = computeRemainingPct(activeWindow);

  if (remainingPct === null) {
    if (meta.id === "doubao") {
      return {
        id: meta.id,
        displayName: meta.displayName,
        status: "doubaoAutoFailed",
        tone: "missing",
        badge: "自动读取未通过",
        remainingPct: null,
        primaryWindowLabel: meta.defaultWindowLabel,
        resetText: "个人版额度请在客户端查看",
        sourceText: snapshot.sourceLabel.trim() || "—",
        updatedAtText: formatUpdatedAt(snapshot.updatedAt),
        officialUrl: meta.officialUrl,
        notice: {
          kind: "neutral",
          text: "未收到可用的剩余额度，已显示为「—」。个人版请在豆包工作客户端的「设置 → 订阅与额度管理」查看。",
        },
        subwindows: extractSubwindows(snapshot, meta, nowMs, false),
      };
    }

    return {
      id: meta.id,
      displayName: meta.displayName,
      status: "noWindow",
      tone: "missing",
      badge: "套餐无此窗口",
      remainingPct: null,
      primaryWindowLabel: activeLabel,
      resetText: activeWindow.resetDescription?.trim() || "当前套餐不提供此配额窗口",
      sourceText: snapshot.sourceLabel.trim() || "—",
      updatedAtText: formatUpdatedAt(snapshot.updatedAt),
      officialUrl: meta.officialUrl,
      notice: {
        kind: "neutral",
        text: "当前账号套餐不包含该周期窗口，缺失数值显示为「—」，不记为 0%。",
      },
      subwindows: extractSubwindows(snapshot, meta, nowMs, false),
    };
  }

  // Case 3: Valid numeric remainingPct (0..100).
  const isExhausted = remainingPct === 0 || activeWindow.isExhausted;
  const effectivePct = isExhausted ? 0 : remainingPct;
  const resetText = formatResetTime(
    activeWindow.resetsAt,
    activeWindow.resetDescription,
    nowMs,
  );

  if (isCachedSource) {
    return {
      id: meta.id,
      displayName: meta.displayName,
      status: "cached",
      tone: "cached",
      badge: "缓存旧值",
      remainingPct: effectivePct,
      primaryWindowLabel: activeLabel,
      resetText,
      sourceText: snapshot.sourceLabel.trim() || "本地缓存旧值",
      updatedAtText: `${formatUpdatedAt(snapshot.updatedAt)}（缓存旧值）`,
      officialUrl: meta.officialUrl,
      notice: {
        kind: "neutral",
        text: "当前展示上次成功缓存旧值，点击刷新获取最新额度。",
      },
      subwindows: extractSubwindows(snapshot, meta, nowMs, true),
    };
  }

  if (effectivePct === 0) {
    return {
      id: meta.id,
      displayName: meta.displayName,
      status: "exhausted",
      tone: "crit",
      badge: "已耗尽",
      remainingPct: 0,
      primaryWindowLabel: activeLabel,
      resetText,
      sourceText: snapshot.sourceLabel.trim() || "—",
      updatedAtText: formatUpdatedAt(snapshot.updatedAt),
      officialUrl: meta.officialUrl,
      notice: {
        kind: "crit",
        text: `真实剩余 0%：当前「${activeLabel}」额度已用尽（${resetText}）。`,
      },
      subwindows: extractSubwindows(snapshot, meta, nowMs, false),
    };
  }

  if (effectivePct < 20) {
    return {
      id: meta.id,
      displayName: meta.displayName,
      status: "low",
      tone: "warn",
      badge: "接近耗尽",
      remainingPct: effectivePct,
      primaryWindowLabel: activeLabel,
      resetText,
      sourceText: snapshot.sourceLabel.trim() || "—",
      updatedAtText: formatUpdatedAt(snapshot.updatedAt),
      officialUrl: meta.officialUrl,
      notice: {
        kind: "warn",
        text: `当前「${activeLabel}」剩余不足 20%（${effectivePct}%），${resetText}。`,
      },
      subwindows: extractSubwindows(snapshot, meta, nowMs, false),
    };
  }

  return {
    id: meta.id,
    displayName: meta.displayName,
    status: "normal",
    tone: "normal",
    badge: null,
    remainingPct: effectivePct,
    primaryWindowLabel: activeLabel,
    resetText,
    sourceText: snapshot.sourceLabel.trim() || "—",
    updatedAtText: formatUpdatedAt(snapshot.updatedAt),
    officialUrl: meta.officialUrl,
    notice: null,
    subwindows: extractSubwindows(snapshot, meta, nowMs, false),
  };
}

export function buildProviderRows(
  snapshots: readonly ProviderUsageSnapshot[],
  lastGoodByProvider: ReadonlyMap<string, ProviderUsageSnapshot>,
  nowMs: number = Date.now(),
): ProviderRowViewModel[] {
  const byId = new Map(snapshots.map((s) => [s.providerId, s]));
  return ISEEUSAGE_PROVIDERS.map((meta) =>
    buildProviderRowViewModel(meta, byId.get(meta.id), lastGoodByProvider.get(meta.id), nowMs),
  );
}
