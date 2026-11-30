import { useCallback, useEffect, useState } from "react";
import type { CodexAccount, ProviderTokenAccountsBridge } from "../types/bridge";
import {
  addTokenAccount,
  codexAccountAdd,
  codexAccountRemove,
  codexAccountSwitch,
  codexAccountsList,
  getTokenAccounts,
  removeTokenAccount,
  setActiveTokenAccount,
} from "../lib/tauri";

type ManagedMultiAccountProviderId = "gemini" | "codex" | "claude" | "doubao";

interface ProviderAccountSpec {
  id: ManagedMultiAccountProviderId;
  label: string;
  kind: "token" | "codex";
  placeholder: string;
  hint: string;
}

const PROVIDER_SPECS: readonly ProviderAccountSpec[] = [
  {
    id: "gemini",
    label: "Gemini",
    kind: "token",
    placeholder: "粘贴 Cookie: __Secure-1PSID=...; ...",
    hint: "从 gemini.google.com/usage 复制 Cookie 头，可同时监控多个 Google 账号。",
  },
  {
    id: "codex",
    label: "Codex",
    kind: "codex",
    placeholder: "",
    hint: "通过官方登录流程添加多个 Codex 账号，展开卡片即可同屏对比所有账号额度。",
  },
  {
    id: "claude",
    label: "Claude Code",
    kind: "token",
    placeholder: "粘贴 sessionKey 或 Cookie: sessionKey=...",
    hint: "为 Claude Code 保存多个命名账号，切换或同卡片查看剩余额度。",
  },
  {
    id: "doubao",
    label: "豆包工作",
    kind: "token",
    placeholder: "粘贴火山方舟 Ark API Key",
    hint: "支持保存多个命名火山方舟账号（豆包个人桌面版多账号将在下一阶段接入）。",
  },
] as const;

export function MultiAccountManager({
  compact = false,
  onAccountsChanged,
}: {
  compact?: boolean;
  onAccountsChanged?: () => void;
}) {
  const [selectedId, setSelectedId] = useState<ManagedMultiAccountProviderId>("gemini");
  const [tokenState, setTokenState] = useState<ProviderTokenAccountsBridge | null>(null);
  const [codexAccounts, setCodexAccounts] = useState<CodexAccount[]>([]);
  const [labelInput, setLabelInput] = useState("");
  const [secretInput, setSecretInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const spec = PROVIDER_SPECS.find((item) => item.id === selectedId) ?? PROVIDER_SPECS[0];

  const loadAccounts = useCallback(async (targetId: ManagedMultiAccountProviderId) => {
    setFeedback(null);
    if (targetId === "codex") {
      if (typeof codexAccountsList !== "function") {
        setCodexAccounts([]);
        return;
      }
      try {
        const list = await codexAccountsList();
        setCodexAccounts(Array.isArray(list) ? list : []);
      } catch {
        setCodexAccounts([]);
      }
      return;
    }
    if (typeof getTokenAccounts !== "function") {
      setTokenState(null);
      return;
    }
    try {
      const data = await getTokenAccounts(targetId);
      setTokenState(data ?? null);
    } catch {
      setTokenState(null);
    }
  }, []);

  useEffect(() => {
    void loadAccounts(selectedId);
  }, [loadAccounts, selectedId]);

  const handleAddTokenAccount = async () => {
    const trimmedToken = secretInput.trim();
    if (!trimmedToken) {
      setFeedback({ kind: "err", text: "请先填写账号凭据。" });
      return;
    }
    if (typeof addTokenAccount !== "function") return;
    setBusy(true);
    setFeedback(null);
    try {
      const nextLabel = labelInput.trim() || `${spec.label} 账号`;
      const updated = await addTokenAccount(selectedId, nextLabel, trimmedToken);
      setTokenState(updated);
      setLabelInput("");
      setSecretInput("");
      setFeedback({ kind: "ok", text: `已添加「${nextLabel}」，正在刷新额度…` });
      onAccountsChanged?.();
    } catch (err) {
      setFeedback({ kind: "err", text: `添加失败：${String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTokenAccount = async (accountId: string) => {
    if (typeof removeTokenAccount !== "function") return;
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await removeTokenAccount(selectedId, accountId);
      setTokenState(updated);
      setFeedback({ kind: "ok", text: "已移除账号。" });
      onAccountsChanged?.();
    } catch (err) {
      setFeedback({ kind: "err", text: `移除失败：${String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const handleSetActiveTokenAccount = async (accountId: string) => {
    if (typeof setActiveTokenAccount !== "function") return;
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await setActiveTokenAccount(selectedId, accountId);
      setTokenState(updated);
      setFeedback({ kind: "ok", text: "已切换默认展示账号，正在刷新…" });
      onAccountsChanged?.();
    } catch (err) {
      setFeedback({ kind: "err", text: `切换失败：${String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const handleAddCodexAccount = async () => {
    if (typeof codexAccountAdd !== "function") return;
    setBusy(true);
    setFeedback(null);
    try {
      await codexAccountAdd();
      await loadAccounts("codex");
      setFeedback({ kind: "ok", text: "已添加 Codex 账号，正在刷新额度…" });
      onAccountsChanged?.();
    } catch (err) {
      setFeedback({ kind: "err", text: `添加 Codex 账号失败：${String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchCodexAccount = async (accountId: string) => {
    if (typeof codexAccountSwitch !== "function") return;
    setBusy(true);
    setFeedback(null);
    try {
      await codexAccountSwitch(accountId);
      await loadAccounts("codex");
      setFeedback({ kind: "ok", text: "已切换当前 Codex 账号。" });
      onAccountsChanged?.();
    } catch (err) {
      setFeedback({ kind: "err", text: `切换失败：${String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveCodexAccount = async (accountId: string) => {
    if (typeof codexAccountRemove !== "function") return;
    setBusy(true);
    setFeedback(null);
    try {
      await codexAccountRemove(accountId);
      await loadAccounts("codex");
      setFeedback({ kind: "ok", text: "已移除 Codex 账号。" });
      onAccountsChanged?.();
    } catch (err) {
      setFeedback({ kind: "err", text: `移除失败：${String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const tokenAccounts = tokenState?.accounts ?? [];

  return (
    <section
      className={`coldy-ma-panel${compact ? " coldy-ma-panel--compact" : ""}`}
      aria-label="同平台多账号管理"
      data-testid="multi-account-manager"
    >
      <div className="coldy-ma-header">
        <div>
          <div className="coldy-setting-row__title">同平台多账号管理</div>
          <div className="coldy-setting-row__desc">
            同一平台配置的多个账号会合并折叠在该平台卡片内分别展示；Antigravity 自动跟随本机运行实例。
          </div>
        </div>
      </div>

      <div className="coldy-ma-tabs" role="tablist" aria-label="选择多账号平台">
        {PROVIDER_SPECS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selectedId === item.id}
            className={`coldy-ma-tab${selectedId === item.id ? " coldy-ma-tab--active" : ""}`}
            onClick={() => {
              setSelectedId(item.id);
              setLabelInput("");
              setSecretInput("");
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="coldy-ma-hint">{spec.hint}</div>

      {spec.kind === "token" ? (
        <>
          {tokenAccounts.length > 0 ? (
            <ul className="coldy-ma-list" data-testid="ma-account-list">
              {tokenAccounts.map((acc) => (
                <li key={acc.id} className="coldy-ma-item">
                  <div className="coldy-ma-item__info">
                    <span className="coldy-ma-item__label">{acc.label}</span>
                    {acc.isActive && <span className="coldy-ma-active-pill">默认</span>}
                  </div>
                  <div className="coldy-ma-item__actions">
                    {!acc.isActive && (
                      <button
                        type="button"
                        className="coldy-ma-mini-btn"
                        disabled={busy}
                        onClick={() => void handleSetActiveTokenAccount(acc.id)}
                      >
                        设为默认
                      </button>
                    )}
                    <button
                      type="button"
                      className="coldy-ma-mini-btn coldy-ma-mini-btn--danger"
                      disabled={busy}
                      onClick={() => void handleRemoveTokenAccount(acc.id)}
                    >
                      删除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="coldy-ma-empty">
              暂未添加额外账号，当前使用本机默认客户端会话。
            </div>
          )}

          <div className="coldy-ma-form">
            <input
              type="text"
              className="coldy-ma-input"
              aria-label="账号备注"
              placeholder="账号备注（如：工作号 / 个人号）"
              value={labelInput}
              disabled={busy}
              onChange={(e) => setLabelInput(e.target.value)}
            />
            <input
              type="password"
              className="coldy-ma-input"
              aria-label="账号凭据"
              placeholder={spec.placeholder}
              value={secretInput}
              disabled={busy}
              onChange={(e) => setSecretInput(e.target.value)}
            />
            <button
              type="button"
              className="coldy-detail-btn coldy-detail-btn--primary coldy-ma-submit"
              disabled={busy}
              onClick={() => void handleAddTokenAccount()}
            >
              {busy ? "处理中…" : `添加 ${spec.label} 账号`}
            </button>
          </div>
        </>
      ) : (
        <>
          {codexAccounts.length > 0 ? (
            <ul className="coldy-ma-list" data-testid="ma-codex-list">
              {codexAccounts.map((acc) => {
                const name = acc.nickname || acc.emailHint || "Codex 账号";
                return (
                  <li key={acc.id} className="coldy-ma-item">
                    <div className="coldy-ma-item__info">
                      <span className="coldy-ma-item__label">{name}</span>
                      {acc.source === "ambient" && (
                        <span className="coldy-ma-active-pill">当前</span>
                      )}
                    </div>
                    <div className="coldy-ma-item__actions">
                      {acc.source !== "ambient" && (
                        <button
                          type="button"
                          className="coldy-ma-mini-btn"
                          disabled={busy}
                          onClick={() => void handleSwitchCodexAccount(acc.id)}
                        >
                          设为当前
                        </button>
                      )}
                      {acc.source === "managedByApp" && (
                        <button
                          type="button"
                          className="coldy-ma-mini-btn coldy-ma-mini-btn--danger"
                          disabled={busy}
                          onClick={() => void handleRemoveCodexAccount(acc.id)}
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="coldy-ma-empty">未检测到已保存的多个 Codex 账号。</div>
          )}

          <button
            type="button"
            className="coldy-detail-btn coldy-detail-btn--primary coldy-ma-submit"
            disabled={busy}
            onClick={() => void handleAddCodexAccount()}
          >
            {busy ? "等待登录…" : "添加 Codex 账号（官方登录）"}
          </button>
        </>
      )}

      {feedback && (
        <div
          className={
            feedback.kind === "err"
              ? "coldy-ma-feedback coldy-ma-feedback--err"
              : "coldy-ma-feedback"
          }
          role="status"
        >
          {feedback.text}
        </div>
      )}
    </section>
  );
}
