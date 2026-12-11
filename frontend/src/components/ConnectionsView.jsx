import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  KeyRound,
  Link2,
  Plug,
  RefreshCw,
  Unlink,
  X,
} from "lucide-react";
import { automationApi } from "../features/automationApi";

function ConnectionsView() {
  const [oauthOutcome] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    const oauthError = query.get("oauth_error");
    if (oauthError === "github_private_scope_missing") return { error: true, message: "GitHub did not grant private repository access. Reconnect with the private access option and approve repository access on GitHub." };
    if (oauthError === "github_private_scope_unexpected") return { error: true, message: "GitHub returned an existing private-repository grant. To reconnect with public-only access, revoke Orqelys under GitHub’s Authorized OAuth Apps, then reconnect with the private access option unchecked." };
    if (oauthError) return { error: true, message: "Connection failed. Review the app setup and try again." };
    if (query.has("connected")) return { error: false, message: "Application connected." };
    return null;
  });
  useEffect(() => {
    if (!oauthOutcome) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("oauth_error");
    url.searchParams.delete("connected");
    window.history.replaceState(window.history.state, "", url);
  }, [oauthOutcome]);
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tokenModal, setTokenModal] = useState(null);
  const [tokenInput, setTokenInput] = useState("");
  const [chatIdInput, setChatIdInput] = useState("");
  const [setupInfo, setSetupInfo] = useState(null);
  const [allowPrivateRepos, setAllowPrivateRepos] = useState(false);

  const loadConnections = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await automationApi.listConnections();
      setProviders(data.providers || []);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Unable to reach Automation Service to load connections."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    automationApi
      .listConnections()
      .then((data) => {
        if (!active) return;
        setProviders(data.providers || []);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.response?.data?.message ||
            "Unable to reach Automation Service to load connections."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleOAuthStart = async (provider) => {
    setError("");
    try {
      const data = await automationApi.startOAuth(provider.id, provider.id === "github" ? { allowPrivateRepos } : {});
      if (data?.authUrl) {
        window.location.assign(data.authUrl);
      }
    } catch (err) {
      const payload = err?.response?.data;
      if (payload?.setupInstructions) {
        setSetupInfo({
          name: provider.name,
          instructions: payload.setupInstructions,
          envRequired: payload.envRequired || [],
        });
      } else {
        setError(payload?.message || err.message);
      }
    }
  };

  const handleConnectToken = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await automationApi.connectToken(tokenModal.id, {
        token: tokenInput,
        chatId: chatIdInput,
      });
      setTokenModal(null);
      setTokenInput("");
      setChatIdInput("");
      await loadConnections();
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    }
  };

  const handleDisconnect = async (providerId) => {
    setError("");
    try {
      await automationApi.disconnectProvider(providerId);
      await loadConnections();
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 orq-scrollbar-none">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-[var(--orq-text)] tracking-tight flex items-center gap-2">
              <Plug size={20} className="text-cyan-400" />
              Connected Applications
            </h1>
            <p className="text-xs text-[var(--orq-text-muted)] mt-1">
              OAuth 2.0 & encrypted token integrations isolated per user. Consequential writes always require approval.
            </p>
          </div>
          <button
            type="button"
            onClick={loadConnections}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[var(--orq-surface)] border border-[var(--orq-border-subtle)] text-[var(--orq-text-secondary)] cursor-pointer"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        {oauthOutcome && (
          <p role={oauthOutcome.error ? "alert" : "status"} className="mb-4 text-sm">
            {oauthOutcome.message}
          </p>
        )}
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-40 rounded-2xl orq-surface border animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {providers.map((p) => {
              const isConnected = p.status === "connected";
              const isExpired = p.status === "expired";
              return (
                <div
                  key={p.id}
                  className="orq-surface border rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                            {p.name}
                          </h3>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--orq-surface-muted)] text-[var(--orq-text-muted)] border border-[var(--orq-border-subtle)]">
                            {p.category}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--orq-text-muted)] mt-1 leading-relaxed">
                          {p.description}
                        </p>
                      </div>

                      <span
                        className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${
                          isConnected
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : isExpired
                            ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                            : p.configured
                            ? "bg-slate-500/15 text-[var(--orq-text-muted)] border-[var(--orq-border-subtle)]"
                            : "bg-orange-500/15 text-orange-400 border-orange-500/30"
                        }`}
                      >
                        {isConnected
                          ? "Connected"
                          : isExpired
                          ? "Expired"
                          : p.configured
                          ? "Disconnected"
                          : "Unconfigured"}
                      </span>
                    </div>

                    {p.account?.accountName && isConnected && (
                      <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                        <CheckCircle2 size={13} />
                        <span>
                          {p.account.accountName}
                          {p.account.accountEmail ? ` (${p.account.accountEmail})` : ""}
                        </span>
                      </div>
                    )}
                    {p.id === "github" && (
                      <>
                        {isConnected && !p.account?.scopes?.includes("pat") && (
                          <p className="text-xs text-[var(--orq-text-muted)]">
                            {p.account?.scopes?.includes("repo") ? "Private repository access granted" : "Public repository access"}
                          </p>
                        )}
                        <label className="flex items-start gap-2 text-xs text-[var(--orq-text-secondary)]">
                          <input type="checkbox" checked={allowPrivateRepos} onChange={e => setAllowPrivateRepos(e.target.checked)} />
                          <span>
                            Include private repositories when connecting with OAuth
                            <span className="block text-[var(--orq-text-muted)]">
                              GitHub’s repo permission grants read and write access. Orqelys still requires approval before creating issues.
                            </span>
                          </span>
                        </label>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--orq-border-subtle)]">
                    <button
                      type="button"
                      onClick={() =>
                        setSetupInfo({
                          name: p.name,
                          instructions: p.setupInstructions,
                          envRequired: p.envRequired || [],
                        })
                      }
                      className="flex items-center gap-1 text-[11px] text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] bg-transparent border-none cursor-pointer"
                    >
                      <HelpCircle size={13} /> Setup guide
                    </button>

                    <div className="flex items-center gap-2">
                      {p.authModes.includes("pat") || p.authModes.includes("bot_token") ? (
                        <button
                          type="button"
                          onClick={() => {
                            setTokenModal(p);
                            setTokenInput("");
                            setChatIdInput("");
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[var(--orq-surface-muted)] hover:bg-[var(--orq-surface-hover)] text-[var(--orq-text)] border border-[var(--orq-border-subtle)] cursor-pointer"
                        >
                          <KeyRound size={12} />{" "}
                          {p.id === "telegram" ? "Bot Token" : "Use Token"}
                        </button>
                      ) : null}

                      {p.authModes.includes("oauth") && (
                        <button
                          type="button"
                          onClick={() => handleOAuthStart(p)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
                        >
                          <Link2 size={12} />
                          {isConnected ? "Reconnect" : "Connect OAuth"}
                          <ExternalLink size={11} />
                        </button>
                      )}

                      {isConnected && p.id !== "reminders" && (
                        <button
                          type="button"
                          onClick={() => handleDisconnect(p.id)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/25 cursor-pointer"
                        >
                          <Unlink size={12} /> Disconnect
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {tokenModal && (
        <div className="orq-viewport-layer orq-dialog-overlay fixed inset-x-0 z-50 flex justify-center bg-black/65 backdrop-blur-sm">
          <form
            onSubmit={handleConnectToken}
            className="orq-dialog-panel w-full max-w-md orq-surface border rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                Connect {tokenModal.name}
              </h3>
              <button
                type="button"
                onClick={() => setTokenModal(null)}
                className="bg-transparent border-none text-[var(--orq-text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div>
              <label className="block text-xs text-[var(--orq-text-secondary)] mb-1">
                {tokenModal.id === "telegram"
                  ? "Telegram Bot Token (leave blank to use server default if set)"
                  : "GitHub Personal Access Token"}
              </label>
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Token will be encrypted with AES-256-GCM"
                className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 text-xs text-[var(--orq-text)] outline-none"
              />
            </div>
            {tokenModal.id === "telegram" && (
              <div>
                <label className="block text-xs text-[var(--orq-text-secondary)] mb-1">
                  Telegram Chat ID
                </label>
                <input
                  type="text"
                  value={chatIdInput}
                  onChange={(e) => setChatIdInput(e.target.value)}
                  placeholder="e.g., 123456789"
                  required
                  className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 text-xs text-[var(--orq-text)] outline-none"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTokenModal(null)}
                className="px-3.5 py-2 rounded-xl text-xs bg-[var(--orq-surface-muted)] text-[var(--orq-text-secondary)] border border-[var(--orq-border-subtle)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
              >
                Verify & Save
              </button>
            </div>
          </form>
        </div>
      )}

      {setupInfo && (
        <div className="orq-viewport-layer orq-dialog-overlay fixed inset-x-0 z-50 flex justify-center bg-black/65 backdrop-blur-sm">
          <div className="orq-dialog-panel w-full max-w-lg orq-surface border rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                {setupInfo.name} Configuration Guide
              </h3>
              <button
                type="button"
                onClick={() => setSetupInfo(null)}
                className="bg-transparent border-none text-[var(--orq-text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-[var(--orq-text-secondary)] leading-relaxed">
              {setupInfo.instructions}
            </p>
            {setupInfo.envRequired.length > 0 && (
              <div className="rounded-xl bg-[var(--orq-code-bg)] border border-[var(--orq-border)] p-3 text-xs font-mono [overflow-wrap:anywhere] text-[var(--orq-text)]">
                Required env vars: {setupInfo.envRequired.join(", ")}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default ConnectionsView;
