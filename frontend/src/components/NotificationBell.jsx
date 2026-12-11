import { useEffect, useRef, useState } from "react";
import { AlarmClock, Bell, Check } from "lucide-react";
import { useSelector } from "react-redux";
import { automationApi } from "../features/automationApi";

function NotificationBell() {
  const { userData } = useSelector((state) => state.user);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refresh = useRef(() => {});

  useEffect(() => {
    if (!userData?._id) return;
    let active = true;
    let seen;
    let pending = false;
    let failures = 0;
    let retryAt = 0;
    const poll = () => {
      if (pending || !active || Date.now() < retryAt) return;
      pending = true;
      automationApi
        .listNotifications()
        .then((data) => {
          if (!active) return;
          failures = 0;
          retryAt = 0;
          const items = data.notifications || [];
          if (seen && typeof Notification !== "undefined" && Notification.permission === "granted") {
            for (const item of items.filter(n => n.type === "reminder" && !n.read && !seen.has(n._id))) {
              new Notification(item.title, { body: item.message, tag: item._id });
            }
          }
          seen = new Set(items.map(n => n._id));
          setNotifications(items);
          setUnreadCount(data.unreadCount || 0);
        })
        .catch(() => { retryAt = Date.now() + Math.min(300000, 15000 * 2 ** ++failures); })
        .finally(() => { pending = false; });
    };
    const refreshVisible = () => { if (!document.hidden) poll(); };
    refresh.current = poll;
    poll();
    const timer = setInterval(() => {
      if (!document.hidden || (typeof Notification !== "undefined" && Notification.permission === "granted")) poll();
    }, 30000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      active = false;
      refresh.current = () => {};
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [userData?._id]);

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Notifications"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) refresh.current();
        }}
        className="relative flex items-center justify-center w-8 h-8 rounded-lg text-[var(--orq-text-secondary)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] border border-transparent hover:border-[var(--orq-border-subtle)] transition-colors duration-150 bg-transparent cursor-pointer"
      >
        <Bell size={16} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-violet-600 text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="orq-notifications absolute right-0 mt-2 w-80 max-w-[90vw] orq-surface border rounded-2xl shadow-2xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--orq-border-subtle)] flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--orq-text)]">
              Notifications & Reminders
            </span>
            <span className="text-[10px] text-[var(--orq-text-muted)]">
              {unreadCount} unread
            </span>
          </div>
          <div className="orq-notifications-list overflow-y-auto divide-y divide-[var(--orq-border-subtle)]">
            {notifications.length === 0 ? (
              <div className="p-4 text-xs text-[var(--orq-text-muted)] text-center">
                No notifications yet.
              </div>
            ) : (
              notifications.slice(0, 10).map((n) => (
                <div key={n._id} className="p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--orq-text)] flex items-center gap-1.5 truncate">
                      <AlarmClock size={12} className="text-cyan-400 shrink-0" />
                      {n.title}
                    </span>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={async () => {
                          await automationApi.markNotificationRead(n._id);
                          refresh.current();
                        }}
                        title="Mark read"
                        className="p-1 rounded bg-transparent border-none text-[var(--orq-text-muted)] hover:text-emerald-400 cursor-pointer"
                      >
                        <Check size={12} />
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--orq-text-muted)] line-clamp-2">
                    {n.message}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default NotificationBell;
