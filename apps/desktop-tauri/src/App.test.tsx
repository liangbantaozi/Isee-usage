import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const webviewWindowMocks = vi.hoisted(() => ({
  label: "main",
}));

const surfaceMocks = vi.hoisted(() => ({
  snapshot: {
    mode: "hidden",
    target: { kind: "summary" },
  } as { mode: string; target: Record<string, unknown> },
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: webviewWindowMocks.label }),
}));

const tauriMocks = vi.hoisted(() => ({
  getBootstrapState: vi.fn(),
  getLocaleStrings: vi.fn(),
  getSettingsSnapshot: vi.fn(),
  setSurfaceMode: vi.fn(),
  getCurrentSurfaceState: vi.fn(),
}));

vi.mock("./lib/tauri", () => tauriMocks);

const eventMocks = vi.hoisted(() => ({
  listen: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => eventMocks);

vi.mock("./surfaces/TrayPanel", () => ({
  default: () => <div data-testid="surface-tray-panel" />,
}));
vi.mock("./surfaces/Settings", () => ({
  default: () => <div data-testid="surface-settings" />,
}));
vi.mock("./floatbar/FloatBar", () => ({
  default: ({ state }: { state: BootstrapState }) => (
    <div data-testid="surface-floatbar">{state.contractVersion}</div>
  ),
}));

vi.mock("./hooks/useSurfaceSnapshot", () => ({
  useSurfaceSnapshot: () => surfaceMocks.snapshot,
}));

import App from "./App";
import { ALL_LOCALE_KEYS } from "./i18n/keys";
import type { BootstrapState, SettingsSnapshot } from "./types/bridge";

function settings(overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
  return {
    enabledProviders: ["antigravity", "codex", "claude", "doubao"],
    refreshIntervalSecs: 300,
    adaptiveRefresh: false,
    refreshAllProvidersOnMenuOpen: false,
    lowPowerMode: false,
    startAtLogin: false,
    startMinimized: false,
    showNotifications: true,
    soundEnabled: true,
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
    highUsageThreshold: 70,
    criticalUsageThreshold: 90,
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
    globalShortcut: "Ctrl+Shift+U",
    switcherShortcuts: {},
    codexCustomSessionsDirs: [],
    uiLanguage: "chinese",
    theme: "dark",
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

function bootstrap(overrides: Partial<SettingsSnapshot> = {}): BootstrapState {
  return {
    contractVersion: "v1",
    providers: [],
    settings: settings(overrides),
  };
}

describe("App window-label routing and theme sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    webviewWindowMocks.label = "main";
    surfaceMocks.snapshot = { mode: "hidden", target: { kind: "summary" } };
    tauriMocks.getBootstrapState.mockResolvedValue(bootstrap());
    tauriMocks.getSettingsSnapshot.mockResolvedValue(settings());
    tauriMocks.getCurrentSurfaceState.mockResolvedValue({
      mode: "hidden",
      target: { kind: "summary" },
    });
    eventMocks.listen.mockResolvedValue(() => {});
  });

  it("routes the dedicated flyout window to TrayPanel", async () => {
    webviewWindowMocks.label = "flyout";

    const { queryByTestId } = render(<App />);

    await waitFor(() => {
      expect(queryByTestId("surface-tray-panel")).not.toBeNull();
    });
    expect(queryByTestId("surface-settings")).toBeNull();
  });

  it("routes the detached settings window to Settings, not TrayPanel", async () => {
    webviewWindowMocks.label = "settings";

    const { queryByTestId } = render(<App />);

    await waitFor(() => {
      expect(queryByTestId("surface-settings")).not.toBeNull();
    });
    expect(queryByTestId("surface-tray-panel")).toBeNull();
  });

  it("routes the detached float bar while the shared surface is hidden", async () => {
    webviewWindowMocks.label = "floatbar";
    tauriMocks.getLocaleStrings.mockResolvedValue({
      language: "chinese",
      entries: Object.fromEntries(ALL_LOCALE_KEYS.map((key) => [key, key])),
    });

    const { findByTestId, queryByTestId } = render(<App />);

    expect((await findByTestId("surface-floatbar")).textContent).toBe("v1");
    expect(queryByTestId("surface-tray-panel")).toBeNull();
    expect(queryByTestId("surface-settings")).toBeNull();
  });

  it("does not route the shared main window to TrayPanel while hidden", async () => {
    webviewWindowMocks.label = "main";

    const { container, queryByTestId } = render(<App />);

    await waitFor(() => {
      expect(tauriMocks.getBootstrapState).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(container.firstChild).toBeNull();
    });
    expect(queryByTestId("surface-tray-panel")).toBeNull();
  });

  it("syncs data-theme from bootstrap settings", async () => {
    webviewWindowMocks.label = "flyout";
    tauriMocks.getBootstrapState.mockResolvedValue(bootstrap({ theme: "light" }));

    render(<App />);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("light");
    });
  });
});
