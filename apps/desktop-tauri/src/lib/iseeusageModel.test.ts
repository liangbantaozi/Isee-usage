import { describe, expect, it } from "vitest";
import {
  buildProviderRowViewModel,
  buildProviderRows,
  formatResetTime,
  ISEEUSAGE_PROVIDERS,
} from "./iseeusageModel";
import type { ProviderUsageSnapshot, RateWindowSnapshot } from "../types/bridge";

function makeWindow(overrides: Partial<RateWindowSnapshot> = {}): RateWindowSnapshot {
  const used = overrides.usedPercent ?? 25;
  return {
    usedPercent: used,
    remainingPercent: overrides.remainingPercent ?? 100 - used,
    windowMinutes: 300,
    resetsAt: null,
    resetDescription: null,
    isExhausted: false,
    isInformational: false,
    reservePercent: null,
    reserveDescription: null,
    ...overrides,
  };
}

function makeSnapshot(
  providerId: string,
  overrides: Partial<ProviderUsageSnapshot> = {},
): ProviderUsageSnapshot {
  const primary = overrides.primary ?? makeWindow();
  return {
    providerId,
    displayName: providerId,
    primary,
    selectedMetric: primary,
    primaryLabel: "5 小时会话窗口",
    secondary: null,
    modelSpecific: null,
    tertiary: null,
    extraRateWindows: [],
    cost: null,
    planName: null,
    accountEmail: null,
    sourceLabel: "local-oauth",
    updatedAt: "2026-11-29T06:20:00Z",
    error: null,
    errorState: "ready",
    pace: null,
    accountOrganization: null,
    trayStatusLabel: null,
    fetchDurationMs: null,
    ...overrides,
  };
}

describe("iseeusageModel", () => {
  it("keeps fixed 5-provider order: Antigravity, Gemini, Codex, Claude Code, 豆包工作", () => {
    const rows = buildProviderRows([], new Map());
    expect(rows.map((r) => [r.id, r.displayName])).toEqual([
      ["antigravity", "Antigravity"],
      ["gemini", "Gemini"],
      ["codex", "Codex"],
      ["claude", "Claude Code"],
      ["doubao", "豆包工作"],
    ]);
  });

  it("distinguishes real 0% exhausted from missing fields", () => {
    const codexMeta = ISEEUSAGE_PROVIDERS[2];

    const exhausted = buildProviderRowViewModel(
      codexMeta,
      makeSnapshot("codex", {
        primary: makeWindow({ usedPercent: 100, remainingPercent: 0, isExhausted: true }),
      }),
      undefined,
    );
    expect(exhausted.status).toBe("exhausted");
    expect(exhausted.tone).toBe("crit");
    expect(exhausted.remainingPct).toBe(0);
    expect(exhausted.badge).toBe("已耗尽");

    const missing = buildProviderRowViewModel(
      codexMeta,
      makeSnapshot("codex", {
        error: "Request timeout",
        errorState: "unknown",
        primary: makeWindow({ usedPercent: 0, remainingPercent: 100 }),
      }),
      undefined,
    );
    expect(missing.status).toBe("serviceUnavailable");
    expect(missing.tone).toBe("missing");
    expect(missing.remainingPct).toBeNull();
  });

  it("classifies unauthenticated, client offline, noWindow, cached stale, and Doubao auto-read failure", () => {
    const [agyMeta, geminiMeta, codexMeta, claudeMeta, doubaoMeta] = ISEEUSAGE_PROVIDERS;

    const geminiNormal = buildProviderRowViewModel(
      geminiMeta,
      makeSnapshot("gemini", {
        primary: makeWindow({ usedPercent: 0, remainingPercent: 100 }),
        secondary: makeWindow({ usedPercent: 5, remainingPercent: 95, windowMinutes: 10080 }),
        secondaryLabel: "7 天总配额",
        sourceLabel: "Gemini 桌面客户端",
      }),
      undefined,
    );
    expect(geminiNormal.status).toBe("normal");
    expect(geminiNormal.remainingPct).toBe(100);
    expect(geminiNormal.subwindows).toHaveLength(2);

    const offline = buildProviderRowViewModel(
      agyMeta,
      makeSnapshot("antigravity", {
        error: "Antigravity local daemon not running",
        errorState: "localRuntimeOffline",
      }),
      undefined,
    );
    expect(offline.status).toBe("clientOffline");
    expect(offline.badge).toBe("客户端未运行");
    expect(offline.remainingPct).toBeNull();

    const unauth = buildProviderRowViewModel(
      claudeMeta,
      makeSnapshot("claude", {
        error: "Session expired",
        errorState: "expiredSession",
      }),
      undefined,
    );
    expect(unauth.status).toBe("unauthenticated");
    expect(unauth.badge).toBe("未登录");
    expect(unauth.remainingPct).toBeNull();

    const noWindow = buildProviderRowViewModel(
      codexMeta,
      makeSnapshot("codex", {
        primary: makeWindow({ isInformational: true, resetDescription: "当前套餐无 5 小时窗口" }),
      }),
      undefined,
    );
    expect(noWindow.status).toBe("noWindow");
    expect(noWindow.badge).toBe("套餐无此窗口");
    expect(noWindow.remainingPct).toBeNull();

    const lastGood = makeSnapshot("antigravity", {
      primary: makeWindow({ usedPercent: 46, remainingPercent: 54 }),
      sourceLabel: "本地客户端",
    });
    const cached = buildProviderRowViewModel(
      agyMeta,
      makeSnapshot("antigravity", {
        error: "Daemon offline",
        errorState: "localRuntimeOffline",
      }),
      lastGood,
    );
    expect(cached.status).toBe("cached");
    expect(cached.tone).toBe("cached");
    expect(cached.remainingPct).toBe(54);
    expect(cached.badge).toContain("缓存");

    const doubaoFailed = buildProviderRowViewModel(
      doubaoMeta,
      makeSnapshot("doubao", {
        error: "Cookie expired",
        errorState: "expiredSession",
      }),
      undefined,
    );
    expect(doubaoFailed.status).toBe("doubaoAutoFailed");
    expect(doubaoFailed.badge).toBe("自动读取未通过");
    expect(doubaoFailed.remainingPct).toBeNull();
  });

  it("formats relative reset countdown and falls back to em-dash when missing", () => {
    const now = Date.parse("2026-11-29T06:00:00Z");
    const in90Min = "2026-11-29T07:30:00Z";
    expect(formatResetTime(in90Min, null, now)).toContain("1 小时 30 分后重置");
    expect(formatResetTime(null, "周日 08:00 重置", now)).toBe("周日 08:00 重置");
    expect(formatResetTime(null, null, now)).toBe("重置时间：—");
  });

  it("maps multiple accountLanes onto the same provider card without conflating missing with 0%", () => {
    const geminiMeta = ISEEUSAGE_PROVIDERS[1];
    const row = buildProviderRowViewModel(
      geminiMeta,
      makeSnapshot("gemini", {
        primary: makeWindow({ usedPercent: 10, remainingPercent: 90 }),
        accountLanes: [
          {
            accountId: "acc-1",
            label: "工作号",
            isActive: true,
            primary: makeWindow({ usedPercent: 10, remainingPercent: 90 }),
            primaryLabel: "5 小时会话窗口",
            secondary: makeWindow({ usedPercent: 25, remainingPercent: 75, windowMinutes: 10080 }),
            secondaryLabel: "7 天总配额",
            sourceLabel: "Gemini 网页会话",
            updatedAt: "2026-11-30T10:00:00Z",
            error: null,
            errorState: "ready",
          },
          {
            accountId: "acc-2",
            label: "个人号",
            isActive: false,
            primary: makeWindow({ usedPercent: 0, remainingPercent: 100 }),
            primaryLabel: "5 小时会话窗口",
            secondary: null,
            secondaryLabel: null,
            sourceLabel: "Gemini 网页会话",
            updatedAt: "2026-11-30T10:00:00Z",
            error: "Session expired (401)",
            errorState: "expiredSession",
          },
        ],
      }),
      undefined,
    );

    expect(row.accountCount).toBe(2);
    expect(row.accounts).toHaveLength(2);
    expect(row.accounts[0].label).toBe("工作号");
    expect(row.accounts[0].isActive).toBe(true);
    expect(row.accounts[0].remainingPct).toBe(90);
    expect(row.accounts[0].secondarySummary).toContain("75%");
    expect(row.accounts[1].label).toBe("个人号");
    expect(row.accounts[1].remainingPct).toBeNull();
    expect(row.accounts[1].badge).toBe("未登录");
  });
});
