import { useEffect, useState } from "react";
import type { BootstrapState, ThemePreference } from "../types/bridge";
import { useSettings } from "../hooks/useSettings";
import { closeSettingsWindow, getAppInfo } from "../lib/tauri";
import { ColdySnowmanIcon } from "../components/ColdySnowmanIcon";
import { MultiAccountManager } from "../components/MultiAccountManager";
import { PanelScaleControl } from "../components/PanelScaleControl";

const REFRESH_INTERVAL_OPTIONS = [
  { value: 60, label: "每 1 分钟" },
  { value: 300, label: "每 5 分钟" },
  { value: 900, label: "每 15 分钟" },
  { value: 0, label: "仅手动刷新" },
] as const;

/**
 * Compact Settings surface for IseeUsage v1:
 * Refresh cadence, Light/Dark theme, launch at login, read-only portable data dir, and About/License.
 */
export default function Settings({
  state,
}: {
  state: BootstrapState;
  initialTab?: string;
}) {
  const { settings, saving, error, update } = useSettings(state.settings);
  const [dataDir, setDataDir] = useState<string>(".\\data\\");
  const [appVersion, setAppVersion] = useState<string>("0.3.3");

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

  return (
    <div className="coldy-settings-window" data-testid="iseeusage-settings">
      <header className="coldy-settings-titlebar" data-tauri-drag-region>
        <div className="coldy-brand" data-tauri-drag-region>
          <ColdySnowmanIcon className="coldy-brand__logo" />
          <div className="coldy-brand__meta">
            <div className="coldy-brand__name">IseeUsage 设置</div>
            <div className="coldy-brand__status">精简配置 · 便携隔离模式</div>
          </div>
        </div>
        <button
          type="button"
          className="coldy-icon-btn"
          aria-label="关闭设置窗口"
          title="关闭设置窗口"
          onClick={() => void closeSettingsWindow().catch(() => {})}
        >
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </header>

      <div className="coldy-settings-view">
        {error && (
          <div className="coldy-settings-error" role="alert">
            保存设置失败：{error}
          </div>
        )}

        <section className="coldy-settings-group" aria-label="基础偏好">
          <div className="coldy-setting-row">
            <div>
              <div className="coldy-setting-row__title">后台刷新频率</div>
              <div className="coldy-setting-row__desc">
                固定监控 Antigravity、Gemini、Codex、Claude Code、豆包工作 5 个平台
              </div>
            </div>
            <select
              className="coldy-setting-select"
              aria-label="后台刷新频率"
              disabled={saving}
              value={String(settings.refreshIntervalSecs)}
              onChange={(e) =>
                void update({ refreshIntervalSecs: Number(e.target.value) })
              }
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
              <div className="coldy-setting-row__desc">
                浅色「冰川雪原」或深色「冰岛黑沙滩」
              </div>
            </div>
            <select
              className="coldy-setting-select"
              aria-label="外观主题"
              disabled={saving}
              value={settings.theme}
              onChange={(e) =>
                void update({ theme: e.target.value as ThemePreference })
              }
            >
              <option value="light">浅色 · 冰川雪原</option>
              <option value="dark">深色 · 冰岛黑沙滩</option>
              <option value="auto">跟随系统</option>
            </select>
          </div>

          <div className="coldy-setting-row coldy-setting-row--stack">
            <div>
              <div className="coldy-setting-row__title">托盘面板比例</div>
              <div className="coldy-setting-row__desc">
                支持 100% ~ 200% 档位或自定义输入，修改后立即缩放托盘窗口；也可直接拖动托盘面板边缘微调
              </div>
            </div>
            <PanelScaleControl
              value={settings.trayScalePercent}
              disabled={saving}
              onChange={(nextPercent) =>
                void update({ trayScalePercent: nextPercent })
              }
            />
          </div>

          <div className="coldy-setting-row">
            <div>
              <div className="coldy-setting-row__title">开机自启动</div>
              <div className="coldy-setting-row__desc">
                登录 Windows 后自动在系统托盘常驻
              </div>
            </div>
            <button
              type="button"
              className="coldy-switch-btn"
              role="switch"
              aria-checked={settings.startAtLogin}
              aria-label="开机自启动"
              disabled={saving}
              onClick={() =>
                void update({ startAtLogin: !settings.startAtLogin })
              }
            />
          </div>

          <div className="coldy-setting-row">
            <div>
              <div className="coldy-setting-row__title">便携数据目录</div>
              <div className="coldy-setting-row__desc">
                只读展示；配置、日志与 WebView2 缓存均存放于此，不写入 C 盘
              </div>
            </div>
            <span
              className="coldy-path-code"
              data-testid="settings-data-dir"
              title={dataDir}
            >
              {dataDir}
            </span>
          </div>
        </section>

        <MultiAccountManager />

        <section className="coldy-about-card" aria-label="关于与许可证">
          <div className="coldy-about-card__title">IseeUsage v{appVersion}</div>
          <div>
            Windows 轻量级 AI 平台剩余额度托盘工具（Coldy 冰川雪原 / 冰岛黑沙滩风格）。
          </div>
          <div>
            开源许可证：MIT License。本项目基于 Win-CodexBar / CodexBar 架构二次开发并保留上游版权与致谢。
          </div>
        </section>
      </div>
    </div>
  );
}
