import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  listen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("../lib/tauri", () => tauriMocks);
vi.mock("@tauri-apps/api/event", () => eventMocks);

import TrayPanel from "./TrayPanel";
import type { BootstrapState, ProviderUsageSnapshot, SettingsSnapshot } from "../types/bridge";

function makeSettings(): SettingsSnapshot {
  return {
    enabledProviders: ["antigravity", "codex", "claude", "doubao"],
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
  };
}

describe("TrayPanel reset time & plan without window", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tauriMocks.getCachedProviders.mockResolvedValue([]);
    tauriMocks.refreshProviders.mockResolvedValue(undefined);
    tauriMocks.refreshProvidersIfStale.mockResolvedValue(undefined);
    tauriMocks.getSettingsSnapshot.mockResolvedValue(makeSettings());
    tauriMocks.updateSettings.mockResolvedValue(makeSettings());
    tauriMocks.dismissTrayPanel.mockResolvedValue(undefined);
    tauriMocks.revealTrayPanelWindow.mockResolvedValue(undefined);
    tauriMocks.beginFlyoutGesture.mockResolvedValue(undefined);
    tauriMocks.endFlyoutGesture.mockResolvedValue(undefined);
    tauriMocks.setFlyoutSize.mockResolvedValue(undefined);
    tauriMocks.getAppInfo.mockResolvedValue({
      name: "IseeUsage",
      version: "0.1.0",
      buildNumber: "dev",
      updateChannel: "stable",
      tagline: "Windows 轻量 AI 平台剩余额度托盘工具",
      dataDir: ".\\data\\",
    });
  });

  it("displays reset time and marks informational-only plans as 套餐无此窗口", async () => {
    const codexNoWindow: ProviderUsageSnapshot = {
      providerId: "codex",
      displayName: "Codex",
      primary: {
        usedPercent: 0,
        remainingPercent: 100,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: "当前套餐不包含 5 小时会话窗口",
        isExhausted: false,
        isInformational: true,
        reservePercent: null,
        reserveDescription: null,
      },
      selectedMetric: {
        usedPercent: 0,
        remainingPercent: 100,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: "当前套餐不包含 5 小时会话窗口",
        isExhausted: false,
        isInformational: true,
        reservePercent: null,
        reserveDescription: null,
      },
      primaryLabel: "5 小时会话窗口",
      secondary: null,
      modelSpecific: null,
      tertiary: null,
      extraRateWindows: [],
      cost: null,
      planName: null,
      accountEmail: null,
      sourceLabel: "Codex CLI",
      updatedAt: "2026-11-29T06:20:00Z",
      error: null,
      errorState: "ready",
      pace: null,
      accountOrganization: null,
      trayStatusLabel: null,
      fetchDurationMs: null,
    };

    const claudeWithReset: ProviderUsageSnapshot = {
      ...codexNoWindow,
      providerId: "claude",
      displayName: "Claude Code",
      primary: {
        usedPercent: 30,
        remainingPercent: 70,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: "2 小时 10 分后重置 · 16:30",
        isExhausted: false,
        isInformational: false,
        reservePercent: null,
        reserveDescription: null,
      },
      selectedMetric: {
        usedPercent: 30,
        remainingPercent: 70,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: "2 小时 10 分后重置 · 16:30",
        isExhausted: false,
        isInformational: false,
        reservePercent: null,
        reserveDescription: null,
      },
    };

    tauriMocks.getCachedProviders.mockResolvedValue([codexNoWindow, claudeWithReset]);

    const bootstrap: BootstrapState = {
      contractVersion: "v1",
      providers: [],
      settings: makeSettings(),
    };

    render(<TrayPanel state={bootstrap} />);

    await waitFor(() => {
      expect(screen.getByTestId("provider-row-codex")).toHaveTextContent("套餐无此窗口");
    });
    expect(screen.getByTestId("remaining-codex")).toHaveTextContent("—");
    expect(screen.getByTestId("provider-row-claude")).toHaveTextContent("2 小时 10 分后重置 · 16:30");

    // Expand Codex to verify explanation text
    fireEvent.click(screen.getByTestId("provider-row-codex").querySelector("button")!);
    expect(screen.getByTestId("provider-detail-codex")).toHaveTextContent("不记为 0%");
  });
});
