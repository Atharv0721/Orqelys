import { useCallback, useEffect, useState } from "react";
import { AlarmClock, Bell, CalendarClock, Pause, Play, Plus, RefreshCw } from "lucide-react";
import { automationApi } from "../features/automationApi";
import AutomationModal from "./AutomationModal";

function ScheduledView() {
  const [tasks, setTasks] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);

  const fetchScheduled = useCallback(async () => {
    const [tRes, nRes] = await Promise.all([
      automationApi.listTasks(),
      automationApi.listNotifications(),
    ]);
    const scheduled = (tRes.tasks || []).filter(
      (t) => t.scheduleType === "one_time" || t.scheduleType === "recurring"
    );
    return { scheduled, notifications: nRes.notifications || [] };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchScheduled();
      setTasks(res.scheduled);
      setNotifications(res.notifications);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [fetchScheduled]);

  useEffect(() => {
    let active = true;
    fetchScheduled()
      .then((res) => {
        if (!active) return;
        setTasks(res.scheduled);
        setNotifications(res.notifications);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchScheduled]);

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 orq-scrollbar-none">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-[var(--orq-text)] tracking-tight flex items-center gap-2">
              <CalendarClock size={20} className="text-violet-400" />
              Scheduled Tasks & Reminders
            </h1>
            <p className="text-xs text-[var(--orq-text-muted)] mt-1">
              Durable BullMQ schedules stored in UTC and displayed in your local timezone.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[var(--orq-surface)] border border-[var(--orq-border-subtle)] text-[var(--orq-text-secondary)] cursor-pointer"
            >
              <RefreshCw size={13} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
            >
              <Plus size={14} /> Schedule Task
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--orq-text-muted)]">
              Active & Upcoming Schedules
            </h2>
            {loading ? (
              <div className="h-32 rounded-2xl orq-surface border animate-pulse" />
            ) : tasks.length === 0 ? (
              <div className="orq-surface border rounded-2xl p-6 text-xs text-[var(--orq-text-muted)]">
                No scheduled or recurring tasks yet.
              </div>
            ) : (
              tasks.map((t) => (
                <div
                  key={t._id}
                  className="orq-surface border rounded-2xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--orq-text)] truncate">
                      {t.title}
                    </div>
                    <div className="text-xs text-[var(--orq-text-muted)] mt-0.5">
                      {t.scheduleType === "recurring"
                        ? `Cron: ${t.cronExpression} · ${t.timezone}`
                        : t.scheduledFor
                        ? `${new Date(t.scheduledFor).toLocaleString(undefined, { timeZone: t.timezone || "UTC" })} (${t.timezone})`
                        : "Scheduled"}
                    </div>
                    <div className="text-[11px] text-violet-400 mt-1">
                      Status: {t.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {t.status === "Scheduled" ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await automationApi.pauseTask(t._id);
                          loadData();
                        }}
                        className="p-2 rounded-lg bg-[var(--orq-surface-muted)] text-amber-400 border border-[var(--orq-border-subtle)] cursor-pointer"
                      >
                        <Pause size={14} />
                      </button>
                    ) : t.status === "Paused" ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await automationApi.resumeTask(t._id);
                          loadData();
                        }}
                        className="p-2 rounded-lg bg-[var(--orq-surface-muted)] text-emerald-400 border border-[var(--orq-border-subtle)] cursor-pointer"
                      >
                        <Play size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--orq-text-muted)] flex items-center gap-1.5">
              <Bell size={13} /> Reminders & Alerts
            </h2>
            {notifications.length === 0 ? (
              <div className="orq-surface border rounded-2xl p-6 text-xs text-[var(--orq-text-muted)]">
                No reminders or task notifications yet.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n._id}
                  className="orq-surface border rounded-2xl p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--orq-text)] flex items-center gap-1.5">
                      <AlarmClock size={14} className="text-cyan-400" />
                      {n.title}
                    </span>
                    <span className="text-[10px] text-[var(--orq-text-muted)]">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--orq-text-secondary)]">
                    {n.message}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    {n.type === "reminder" && (
                      <button
                        type="button"
                        onClick={async () => {
                          await automationApi.snoozeNotification(n._id, 10);
                          loadData();
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] bg-[var(--orq-surface-muted)] text-cyan-400 border border-[var(--orq-border-subtle)] cursor-pointer"
                      >
                        Snooze 10m
                      </button>
                    )}
                    {!n.read && (
                      <button
                        type="button"
                        onClick={async () => {
                          await automationApi.markNotificationRead(n._id);
                          loadData();
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] bg-[var(--orq-surface-muted)] text-[var(--orq-text-secondary)] border border-[var(--orq-border-subtle)] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <AutomationModal
        key={String(showModal)}
        open={showModal}
        onClose={() => setShowModal(false)}
        onSave={async (body) => {
          await automationApi.createTask(body);
          await loadData();
        }}
      />
    </div>
  );
}

export default ScheduledView;
