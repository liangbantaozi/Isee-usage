import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriMocks = vi.hoisted(() => ({
  getSettingsSnapshot: vi.fn(),
  updateSettings: vi.fn(),
  closeSettingsWindow: vi.fn(),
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

import Settings from "./Settings";
import type { BootstrapState, SettingsSnapshot } from "../types/bridge";

function makeSettings(overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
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
    ...overrides,
  };
}

describe("IseeUsage compact Settings surface", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tauriMocks.getSettingsSnapshot.mockResolvedValue(makeSettings());
    tauriMocks.updateSettings.mockImplementation((patch: Partial<SettingsSnapshot>) =>
      Promise.resolve(makeSettings(patch)),
    );
    tauriMocks.closeSettingsWindow.mockResolvedValue(undefined);
    tauriMocks.getAppInfo.mockResolvedValue({
      name: "IseeUsage",
      version: "0.1.0",
      buildNumber: "dev",
      updateChannel: "stable",
      tagline: "Windows 轻量 AI 平台剩余额度托盘工具",
      dataDir: "D:\\Portable\\IseeUsage\\data",
    });
  });

  it("renders refresh cadence, theme, read-only dataDir, and MIT license info", async () => {
    const bootstrap: BootstrapState = {
      contractVersion: "v1",
      providers: [],
      settings: makeSettings(),
    };

    render(<Settings state={bootstrap} />);

    await waitFor(() => {
      expect(screen.getByTestId("settings-data-dir")).toHaveTextContent(
        "D:\\Portable\\IseeUsage\\data",
      );
    });
    expect(screen.getByText(/MIT License/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("后台刷新频率"), {
      target: { value: "900" },
    });
    await waitFor(() => {
      expect(tauriMocks.updateSettings).toHaveBeenCalledWith({ refreshIntervalSecs: 900 });
    });

    fireEvent.change(screen.getByLabelText("外观主题"), {
      target: { value: "dark" },
    });
    await waitFor(() => {
      expect(tauriMocks.updateSettings).toHaveBeenCalledWith({ theme: "dark" });
    });

    fireEvent.click(screen.getByRole("button", { name: "140%" }));
    await waitFor(() => {
      expect(tauriMocks.updateSettings).toHaveBeenCalledWith({ trayScalePercent: 140 });
    });

    fireEvent.change(screen.getByLabelText("自定义面板比例百分比"), {
      target: { value: "135" },
    });
    fireEvent.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => {
      expect(tauriMocks.updateSettings).toHaveBeenCalledWith({ trayScalePercent: 135 });
    });
  });
});
