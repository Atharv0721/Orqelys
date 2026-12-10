import { useState } from "react";
import { Bell, Coins, Globe, Palette, Settings, Shield } from "lucide-react";
import { useSelector } from "react-redux";
import { ThemeToggle } from "./ThemeToggle";

function SettingsView({ onOpenBilling }) {
  const { userData } = useSelector((state) => state.user);
  const [notifPermission, setNotifPermission] = useState(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  const requestNotifications = async () => {
    if (typeof Notification === "undefined") return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 orq-scrollbar-none">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-semibold text-[var(--orq-text)] tracking-tight flex items-center gap-2">
            <Settings size={20} className="text-violet-400" />
            Settings & Preferences
          </h1>
          <p className="text-xs text-[var(--orq-text-muted)] mt-1">
            Appearance, timezone, browser notifications, and subscription management.
          </p>
        </div>

        <div className="orq-surface border rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-500/25 flex items-center justify-center text-violet-400">
                <Palette size={17} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                  Theme Appearance
                </h3>
                <p className="text-xs text-[var(--orq-text-muted)]">
                  Choose Light, Dark, or follow your operating system preference.
                </p>
              </div>
            </div>
            <ThemeToggle variant="segmented" />
          </div>
        </div>

        <div className="orq-surface border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400">
              <Bell size={17} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                Browser notifications while Orqelys is open
              </h3>
              <p className="text-xs text-[var(--orq-text-muted)]">
                Status: <span className="font-medium capitalize">{notifPermission}</span> (in-app alerts are always active)
              </p>
            </div>
          </div>
          {notifPermission !== "granted" && notifPermission !== "unsupported" && (
            <button
              type="button"
              onClick={requestNotifications}
              className="px-4 py-2 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
            >
              Enable Browser Alerts
            </button>
          )}
        </div>

        <div className="orq-surface border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center text-blue-400">
              <Globe size={17} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                Detected Timezone
              </h3>
              <p className="text-xs text-[var(--orq-text-muted)]">
                Schedules are stored in UTC and displayed in <strong>{timezone}</strong>.
              </p>
            </div>
          </div>
        </div>

        <div className="orq-surface border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-center text-amber-400">
              <Coins size={17} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--orq-text)] capitalize">
                Plan: {userData?.plan || "free"} · {userData?.credits ?? 0} /{" "}
                {userData?.totalCredits ?? 100} Credits
              </h3>
              <p className="text-xs text-[var(--orq-text-muted)]">
                Signed in as {userData?.email || "Guest"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenBilling}
            className="px-4 py-2 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
          >
            Manage Plan & Credits
          </button>
        </div>

        <div className="orq-surface border rounded-2xl p-5 flex items-start gap-3">
          <Shield size={17} className="text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs text-[var(--orq-text-muted)] leading-relaxed">
            <strong className="text-[var(--orq-text)] block mb-0.5">
              Orqelys Security & Human-in-the-Loop Policy
            </strong>
            Connected OAuth tokens are encrypted at rest with AES-256-GCM and never exposed to frontend code. Consequential actions (sending emails, creating issues, calendar edits, social publishing) require explicit approval before execution.
          </div>
        </div>
      </div>
    </div>
  );
}

export default SettingsView;
