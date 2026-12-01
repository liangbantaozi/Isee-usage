import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriMocks = vi.hoisted(() => ({
  getCachedProviders: vi.fn(),
  refreshProviders: vi.fn(),
  refreshProvidersIfStale: vi.fn(),
  getSettingsSnapshot: vi.fn(),
  updateSettings: vi.fn(),
  dismissTrayPanel: vi.fn(),
  revealTrayPanelWindow: vi.fn(),
  beginFlyoutGesture: vi.fn(),
  endFlyoutGesture: vi.fn(),
  setFlyoutSize: vi.fn(),
  openProviderDashboard: vi.fn(),
  openExternalUrl: vi.fn(),
  getAppInfo: vi.fn(),
  getTokenAccounts: vi.fn(),
  addTokenAccount: vi.fn(),
  removeTokenAccount: vi.fn(),
  setActiveTokenAccount: vi.fn(),
  codexAccountsList: vi.fn(),
  codexAccountAdd: vi.fn(),
  codexAccountRemove: vi.fn(),
  codexAccountSwitch: vi.fn(),
}));

const eventMocks = vi.hoisted(() => ({
  listen: vi.fn(),
  listeners: new Map<string, Array<(event: { payload: unknown }) => void>>(),
}));

vi.mock("../lib/tauri", () => tauriMocks);
vi.mock("@tauri-apps/api/event", () => eventMocks);

import TrayPanel from "./TrayPanel";
import type {
  BootstrapState,
  ProviderUsageSnapshot,
  RateWindowSnapshot,
  SettingsSnapshot,
} from "../types/bridge";

function rateWindow(overrides: Partial<RateWindowSnapshot> = {}): RateWindowSnapshot {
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
  const primary = overrides.primary ?? rateWindow();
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
    sourceLabel: "本地凭证",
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

function makeSettings(overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
  return {
    enabledProviders: ["antigravity", "gemini", "codex", "claude", "doubao"],
    refreshIntervalSecs: 300,
    adaptiveRefresh: false,
    refreshAllProvidersOnMenuOpen: false,
    lowPowerMode: false,
    startAtLogin: false,
    startMinimized: false,
    showNotifications: false,
    soundEnabled: false,
    notificationSoundTheme: "windows",
    notificationSoundPaths: {
      predictiveWarning: null,
      highUsage: null,
      criticalUsage: null,
      exhausted: null,
      statusIssue: null,
      sessionDepleted: null,
      sessionRestored: null,
    },
    highUsageThreshold: 80,
    criticalUsageThreshold: 95,
    predictivePaceWarningEnabled: false,
    credentialExpiryNotificationsEnabled: false,
    trayIconMode: "single",
    switcherShowsIcons: true,
    menuBarShowsHighestUsage: false,
    menuBarShowsPercent: false,
    menuBarColorPace: false,
    showAsUsed: false,
    showAllTokenAccountsInMenu: false,
    enableAnimations: true,
    resetTimeRelative: true,
    showResetWhenExhausted: false,
    menuBarDisplayMode: "detailed",
    overviewLayout: "detailed",
    hidePersonalInfo: false,
    updateChannel: "stable",
    autoDownloadUpdates: false,
    installUpdatesOnQuit: false,
    globalShortcut: "",
    switcherShortcuts: {},
    codexCustomSessionsDirs: [],
    uiLanguage: "chinese",
    theme: "light",
    windowScalePercent: 100,
    trayScalePercent: 100,
    trayPanelAlwaysOnTop: false,
    powertoysStatusPipeEnabled: false,
    claudeAvoidKeychainPrompts: false,
    codexSparkUsageVisible: true,
    disableKeychainAccess: false,
    providerMetrics: {},
    floatBarEnabled: false,
    floatBarOpacity: 80,
    floatBarScale: 100,
    floatBarOrientation: "horizontal",
    floatBarStyle: "floating",
    floatBarClickThrough: false,
    floatBarProviderIds: [],
    floatBarDarkText: false,
    floatBarShowResetInline: false,
    floatBarShowCost: false,
    claudeDailyRoutinesUsageVisible: true,
    claudeAllowReadingClaudeCodeCredentials: false,
    alibabaTokenPlanRegion: "cn",
    weeklyProgressWorkDays: null,
    costSummaryDisplayStyle: "compact",
    providerAccentColors: {},
    ...overrides,
  };
}

function makeBootstrap(overrides: Partial<SettingsSnapshot> = {}): BootstrapState {
  return {
    contractVersion: "v1",
    providers: [
      { id: "antigravity", displayName: "Antigravity", cookieDomain: null },
      { id: "gemini", displayName: "Gemini", cookieDomain: "aistudio.google.com" },
      { id: "codex", displayName: "Codex", cookieDomain: null },
      { id: "claude", displayName: "Claude Code", cookieDomain: null },
      { id: "doubao", displayName: "豆包工作", cookieDomain: null },
    ],
    settings: makeSettings(overrides),
  };
}

function emitEvent(name: string, payload: unknown) {
  const callbacks = eventMocks.listeners.get(name) ?? [];
  for (const cb of callbacks) {
    cb({ payload });
  }
}

describe("IseeUsage TrayPanel (Coldy UI)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eventMocks.listeners.clear();
    eventMocks.listen.mockImplementation(
      (name: string, cb: (event: { payload: unknown }) => void) => {
        const list = eventMocks.listeners.get(name) ?? [];
        list.push(cb);
        eventMocks.listeners.set(name, list);
        return Promise.resolve(() => {});
      },
    );
    tauriMocks.getCachedProviders.mockResolvedValue([]);
    tauriMocks.refreshProviders.mockResolvedValue(undefined);
    tauriMocks.beginFlyoutGesture.mockResolvedValue(undefined);
    tauriMocks.endFlyoutGesture.mockResolvedValue(undefined);
    tauriMocks.setFlyoutSize.mockResolvedValue(undefined);
    tauriMocks.refreshProvidersIfStale.mockResolvedValue(undefined);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(makeSettings());
    tauriMocks.updateSettings.mockImplementation((patch: Partial<SettingsSnapshot>) =>
      Promise.resolve(makeSettings(patch)),
    );
    tauriMocks.dismissTrayPanel.mockResolvedValue(undefined);
    tauriMocks.revealTrayPanelWindow.mockResolvedValue(undefined);
    tauriMocks.openProviderDashboard.mockResolvedValue(undefined);
    tauriMocks.openExternalUrl.mockResolvedValue(undefined);
    tauriMocks.getAppInfo.mockResolvedValue({
      name: "IseeUsage",
      version: "0.3.0",
      buildNumber: "dev",
      updateChannel: "stable",
      tagline: "Windows 轻量 AI 平台剩余额度托盘工具",
      dataDir: "D:\\IseeUsage\\data",
    });
    tauriMocks.getTokenAccounts.mockResolvedValue({
      providerId: "gemini",
      support: {
        providerId: "gemini",
        displayName: "Gemini",
        title: "Gemini web sessions",
        subtitle: "",
        placeholder: "",
      },
      accounts: [],
      activeIndex: 0,
    });
    tauriMocks.setActiveTokenAccount.mockResolvedValue(undefined);
    tauriMocks.codexAccountsList.mockResolvedValue([]);
    tauriMocks.codexAccountSwitch.mockResolvedValue(undefined);
  });

  it("renders real 0% exhausted vs missing '—' and distinguishes all 5 providers", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      makeSnapshot("antigravity", {
        primary: rateWindow({ usedPercent: 100, remainingPercent: 0, isExhausted: true }),
      }),
      makeSnapshot("gemini", {
        primary: rateWindow({ usedPercent: 5, remainingPercent: 95 }),
        sourceLabel: "Gemini 桌面客户端",
      }),
      makeSnapshot("codex", {
        error: "Session expired",
        errorState: "expiredSession",
      }),
      makeSnapshot("claude", {
        error: "Client not running",
        errorState: "localRuntimeOffline",
      }),
      makeSnapshot("doubao", {
        error: "Browser cookie unavailable",
        errorState: "needsAuthentication",
      }),
    ]);

    render(<TrayPanel state={makeBootstrap()} />);

    await waitFor(() => {
      expect(screen.getByTestId("remaining-antigravity")).toHaveTextContent("0%");
    });

    // Real 0% shows "0%" + "已耗尽", never "—"
    expect(screen.getByTestId("provider-row-antigravity")).toHaveTextContent("已耗尽");
    expect(screen.getByTestId("remaining-gemini")).toHaveTextContent("95%");

    // Login expired / client offline / Doubao auto-read failure show "—", never 0%
    expect(screen.getByTestId("remaining-codex")).toHaveTextContent("—");
    expect(screen.getByTestId("provider-row-codex")).toHaveTextContent("未登录");

    expect(screen.getByTestId("remaining-claude")).toHaveTextContent("—");
    expect(screen.getByTestId("provider-row-claude")).toHaveTextContent("客户端未运行");

    expect(screen.getByTestId("remaining-doubao")).toHaveTextContent("—");
    expect(screen.getByTestId("provider-row-doubao")).toHaveTextContent("自动读取未通过");
  });

  it("expands quota windows and opens the Doubao Work website", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      makeSnapshot("claude", {
        primary: rateWindow({
          usedPercent: 84,
          remainingPercent: 16,
          resetDescription: "48 分钟后重置 · 15:08",
        }),
        primaryLabel: "5 小时会话窗口",
        secondary: rateWindow({
          usedPercent: 42,
          remainingPercent: 58,
          resetDescription: "周四 10:00 重置",
        }),
        secondaryLabel: "7 天总配额",
      }),
      makeSnapshot("doubao", {
        error: "自动读取失败",
        errorState: "needsAuthentication",
      }),
    ]);

    render(<TrayPanel state={makeBootstrap()} />);

    await waitFor(() => {
      expect(screen.getByTestId("remaining-claude")).toHaveTextContent("16%");
    });

    // Click Claude row to expand multi-window details
    const claudeTrigger = screen
      .getByTestId("provider-row-claude")
      .querySelector("button")!;
    fireEvent.click(claudeTrigger);

    const claudeDetail = screen.getByTestId("provider-detail-claude");
    expect(claudeDetail).toHaveTextContent("5 小时会话窗口");
    expect(claudeDetail).toHaveTextContent("7 天总配额");
    expect(claudeDetail).toHaveTextContent("剩余 58%");
    expect(claudeDetail).toHaveTextContent("周四 10:00 重置");

    // Click the Doubao row to expand and open the product website
    const doubaoTrigger = screen
      .getByTestId("provider-row-doubao")
      .querySelector("button")!;
    fireEvent.click(doubaoTrigger);

    const doubaoDetail = screen.getByTestId("provider-detail-doubao");
    expect(doubaoDetail).toHaveTextContent("豆包工作自动读取未通过");
    expect(doubaoDetail).toHaveTextContent("设置 → 订阅与额度管理");

    const openBtn = screen.getByRole("button", { name: "打开豆包工作官网" });
    fireEvent.click(openBtn);

    await waitFor(() => {
      expect(tauriMocks.openProviderDashboard).toHaveBeenCalledWith("doubao");
    });

    tauriMocks.openProviderDashboard.mockRejectedValueOnce(new Error("Dashboard unavailable"));
    fireEvent.click(openBtn);

    await waitFor(() => {
      expect(tauriMocks.openExternalUrl).toHaveBeenCalledWith("https://www.doubao.com/work");
    });
  });

  it("preserves last-good cached value when a subsequent refresh fails", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      makeSnapshot("antigravity", {
        primary: rateWindow({ usedPercent: 22, remainingPercent: 78 }),
        sourceLabel: "本地 Antigravity 客户端",
      }),
    ]);

    render(<TrayPanel state={makeBootstrap()} />);

    await waitFor(() => {
      expect(screen.getByTestId("remaining-antigravity")).toHaveTextContent("78%");
    });

    // Simulate a subsequent refresh failure event for Antigravity
    await act(async () => {
      emitEvent(
        "provider-updated",
        makeSnapshot("antigravity", {
          error: "Local daemon offline",
          errorState: "localRuntimeOffline",
          primary: rateWindow({ usedPercent: 0, remainingPercent: 100 }),
        }),
      );
      emitEvent("refresh-complete", { refreshedCount: 1, errorCount: 1 });
    });

    await waitFor(() => {
      expect(screen.getByTestId("provider-row-antigravity")).toHaveTextContent("缓存");
      expect(screen.getByTestId("remaining-antigravity")).toHaveTextContent("78%");
    });
  });

  it("supports keyboard navigation (↑/↓/Enter) and Esc to collapse then dismiss", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      makeSnapshot("antigravity", { primary: rateWindow({ usedPercent: 20, remainingPercent: 80 }) }),
      makeSnapshot("codex", { primary: rateWindow({ usedPercent: 36, remainingPercent: 64 }) }),
    ]);

    render(<TrayPanel state={makeBootstrap()} />);

    await waitFor(() => {
      expect(screen.getByTestId("remaining-codex")).toHaveTextContent("64%");
    });

    // ArrowDown twice moves selection from index 0 (antigravity) -> index 1 (gemini) -> index 2 (codex)
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });

    expect(screen.getByTestId("provider-detail-codex")).toBeInTheDocument();

    // First Esc collapses detail without dismissing panel
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("provider-detail-codex")).toBeNull();
    expect(tauriMocks.dismissTrayPanel).not.toHaveBeenCalled();

    // Second Esc dismisses tray panel
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(tauriMocks.dismissTrayPanel).toHaveBeenCalledTimes(1);
    });
  });

  it("toggles light/dark theme and opens inline compact settings", async () => {
    render(<TrayPanel state={makeBootstrap({ theme: "light" })} />);

    const themeBtn = screen.getByRole("button", { name: "切换浅色或深色主题" });
    fireEvent.click(themeBtn);
    await waitFor(() => {
      expect(tauriMocks.updateSettings).toHaveBeenCalledWith({ theme: "dark" });
    });

    const settingsBtn = screen.getByRole("button", { name: "精简设置" });
    fireEvent.click(settingsBtn);
    expect(screen.getByTestId("tray-inline-settings")).toBeInTheDocument();
    expect(screen.getByText("D:\\IseeUsage\\data")).toBeInTheDocument();
  });

  it("folds multiple accounts inside the same provider card and allows switching default account", async () => {
    tauriMocks.getCachedProviders.mockResolvedValue([
      makeSnapshot("gemini", {
        primary: rateWindow({ usedPercent: 15, remainingPercent: 85 }),
        accountLanes: [
          {
            accountId: "acc-1",
            label: "主号",
            isActive: true,
            primary: rateWindow({ usedPercent: 15, remainingPercent: 85 }),
            primaryLabel: "5 小时会话窗口",
            secondary: rateWindow({ usedPercent: 30, remainingPercent: 70, windowMinutes: 10080 }),
            secondaryLabel: "7 天总配额",
            sourceLabel: "Gemini 网页会话",
            updatedAt: "2026-11-30T10:00:00Z",
            error: null,
            errorState: "ready",
          },
          {
            accountId: "acc-2",
            label: "副号",
            isActive: false,
            primary: rateWindow({ usedPercent: 60, remainingPercent: 40 }),
            primaryLabel: "5 小时会话窗口",
            secondary: null,
            secondaryLabel: null,
            sourceLabel: "Gemini 网页会话",
            updatedAt: "2026-11-30T10:00:00Z",
            error: null,
            errorState: "ready",
          },
        ],
      }),
    ]);

    render(<TrayPanel state={makeBootstrap()} />);

    await waitFor(() => {
      expect(screen.getByTestId("account-count-gemini")).toHaveTextContent("2 账号");
    });

    const geminiTrigger = screen
      .getByTestId("provider-row-gemini")
      .querySelector("button")!;
    fireEvent.click(geminiTrigger);

    const accountsPanel = screen.getByTestId("provider-accounts-gemini");
    expect(accountsPanel).toHaveTextContent("主号");
    expect(accountsPanel).toHaveTextContent("剩余 85%");
    expect(accountsPanel).toHaveTextContent("副号");
    expect(accountsPanel).toHaveTextContent("剩余 40%");

    const switchBtn = screen.getByRole("button", { name: "设为默认" });
    fireEvent.click(switchBtn);
    await waitFor(() => {
      expect(tauriMocks.setActiveTokenAccount).toHaveBeenCalledWith("gemini", "acc-2");
    });
  });
});
