import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getBootstrapState, getSettingsSnapshot } from "./lib/tauri";
import { FLOATBAR_WINDOW_LABEL } from "./floatbar/api";
import { CurrencyProvider } from "./hooks/CurrencyProvider";
import { useSurfaceSnapshot } from "./hooks/useSurfaceSnapshot";
import { useTheme } from "./hooks/useTheme";
import { LocaleProvider } from "./i18n/LocaleProvider";
import TrayPanel from "./surfaces/TrayPanel";
import type { BootstrapState, ThemePreference } from "./types/bridge";
import type { SurfaceSnapshot } from "./hooks/useSurfaceSnapshot";

const Settings = lazy(() => import("./surfaces/Settings"));
const FloatBar = lazy(() => import("./floatbar/FloatBar"));

function SurfaceFallback() {
  return null;
}

/** True when running inside the detached Settings window. */
function isSettingsWindow(): boolean {
  return getCurrentWebviewWindow().label === "settings";
}

/** True when running inside the detached flyout window. */
function isFlyoutWindow(): boolean {
  return getCurrentWebviewWindow().label === "flyout";
}

/** Parse the initial Settings tab from the URL query string. */
function initialSettingsTab(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get("tab") || "general";
}

export default function App() {
  const surface = useSurfaceSnapshot();
  const [state, setState] = useState<BootstrapState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [themePreference, setThemePreference] = useState<ThemePreference>("light");

  useTheme(themePreference);

  const reloadBootstrapState = useCallback(() => getBootstrapState(), []);

  useEffect(() => {
    let cancelled = false;

    reloadBootstrapState()
      .then((bootstrap) => {
        if (cancelled) return;
        setState(bootstrap);
        setThemePreference(bootstrap.settings.theme);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      });

    const unlistenSettingsChangePromise = isSettingsWindow()
      ? listen<string>("settings-change-tab", () => {
          void reloadBootstrapState()
            .then((bootstrap) => {
              setState(bootstrap);
              setThemePreference(bootstrap.settings.theme);
              setError(null);
            })
            .catch(() => {});
        })
      : Promise.resolve(null);

    const unlistenCrossWindowSettings = listen("settings-changed", () => {
      getSettingsSnapshot()
        .then((fresh) => {
          if (!cancelled) setThemePreference(fresh.theme);
        })
        .catch(() => {});
    });

    const onSettingsUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<BootstrapState["settings"]>).detail;
      if (detail) {
        setThemePreference(detail.theme);
      } else {
        getSettingsSnapshot()
          .then((fresh) => {
            if (!cancelled) setThemePreference(fresh.theme);
          })
          .catch(() => {});
      }
    };
    window.addEventListener("codexbar:settings-updated", onSettingsUpdated);

    return () => {
      cancelled = true;
      void unlistenSettingsChangePromise
        .then((unlisten) => unlisten?.())
        .catch(() => {});
      void unlistenCrossWindowSettings
        .then((unlisten) => unlisten())
        .catch(() => {});
      window.removeEventListener("codexbar:settings-updated", onSettingsUpdated);
    };
  }, [reloadBootstrapState]);

  if (error) {
    return (
      <main className="coldy-flyout">
        <div className="coldy-settings-view">
          <div className="coldy-settings-error" role="alert">
            初始化失败：{error}
          </div>
        </div>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="coldy-flyout">
        <div className="coldy-settings-view">
          <div className="coldy-brand__status">正在加载 IseeUsage…</div>
        </div>
      </main>
    );
  }

  if (isSettingsWindow()) {
    return <DetachedSettingsApp state={state} />;
  }

  if (getCurrentWebviewWindow().label === FLOATBAR_WINDOW_LABEL) {
    return (
      <LocaleProvider>
        <CurrencyProvider>
          <Suspense fallback={<SurfaceFallback />}>
            <FloatBar state={state} />
          </Suspense>
        </CurrencyProvider>
      </LocaleProvider>
    );
  }

  if (isFlyoutWindow()) {
    return <TrayPanel state={state} />;
  }

  return <SurfaceRouter surface={surface} state={state} />;
}

function SurfaceRouter({
  surface,
  state,
}: {
  surface: SurfaceSnapshot;
  state: BootstrapState;
}) {
  switch (surface.mode) {
    case "hidden":
      return null;
    case "settings":
      return (
        <Suspense fallback={<SurfaceFallback />}>
          <Settings state={state} />
        </Suspense>
      );
    default:
      return <TrayPanel state={state} />;
  }
}

function DetachedSettingsApp({ state }: { state: BootstrapState }) {
  const [tab, setTab] = useState(initialSettingsTab);

  useEffect(() => {
    const unlisten = listen<string>("settings-change-tab", (event) => {
      setTab(event.payload);
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  return (
    <Suspense fallback={<SurfaceFallback />}>
      <Settings state={state} initialTab={tab} />
    </Suspense>
  );
}
