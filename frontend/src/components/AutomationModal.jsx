import { useState } from "react";
import { CalendarClock, X } from "lucide-react";

const WORKFLOW_OPTIONS = [
  { id: "research_pdf", label: "Research → Web Search → PDF Report" },
  { id: "research_ppt", label: "Research → Content → PowerPoint Deck" },
  { id: "github_summary", label: "GitHub MCP → Technical Summary" },
  { id: "email_outreach", label: "Email Draft → Gmail Approval" },
];

const EXTERNAL_ACTIONS = [
  { app: "gmail", action: "send_email", label: "Gmail — Send Approved Email", sample: { to: "", subject: "", body: "" } },
  { app: "google_calendar", action: "create_event", label: "Google Calendar — Schedule Event", sample: { summary: "", description: "", startIso: "", endIso: "" } },
  { app: "github", action: "create_issue", label: "GitHub — Create Issue", sample: { owner: "", repo: "", title: "", body: "" } },
  { app: "telegram", action: "send_message", label: "Telegram — Send Bot Message", sample: { chatId: "", text: "" } },
  { app: "google_tasks", action: "create_task", label: "Google Tasks — Create Task", sample: { title: "", notes: "" } },
  { app: "google_drive", action: "upload_report", label: "Google Drive — Save Text Report", sample: { name: "orqelys-report.txt", content: "" } },
];

function wallTime(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map(({type, value}) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function scheduledInstant(input, timeZone, previous) {
  if (previous && wallTime(new Date(previous), timeZone) === input) return previous;
  const wall = Date.parse(input + "Z");
  if (!Number.isFinite(wall)) throw new Error("Enter a valid run date and time.");
  const matches = new Set();
  for (const shift of [-86400000, 0, 86400000]) {
    const sample = wall + shift;
    const offset = Date.parse(wallTime(new Date(sample), timeZone) + "Z") - sample;
    const instant = new Date(wall - offset);
    if (wallTime(instant, timeZone) === input) matches.add(instant.toISOString());
  }
  if (matches.size !== 1) throw new Error("Choose a time outside the daylight-saving transition.");
  return [...matches][0];
}

function AutomationModal({ open, onClose, onSave, initialTask = null }) {
  const defaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const [title, setTitle] = useState(initialTask?.title || "");
  const [taskType, setTaskType] = useState(initialTask?.taskType || "workflow");
  const [workflowType, setWorkflowType] = useState(
    initialTask?.workflowType || "research_pdf"
  );
  const [prompt, setPrompt] = useState(initialTask?.prompt || "");
  const [extIndex, setExtIndex] = useState(() => Math.max(0, EXTERNAL_ACTIONS.findIndex(a => a.app === initialTask?.targetApp && a.action === initialTask?.actionType)));
  const [payloadJson, setPayloadJson] = useState(
    JSON.stringify(
      initialTask?.actionPayload && Object.keys(initialTask.actionPayload).length > 0
        ? initialTask.actionPayload
        : EXTERNAL_ACTIONS[0].sample,
      null,
      2
    )
  );
  const [scheduleType, setScheduleType] = useState(
    initialTask?.scheduleType || "one_time"
  );
  const [scheduledLocal, setScheduledLocal] = useState(() => wallTime(new Date(initialTask?.scheduledFor || Date.now() + 900000), initialTask?.timezone || defaultTz));
  const [cronExpression, setCronExpression] = useState(
    initialTask?.cronExpression || "0 9 * * 1"
  );
  const [timezone, setTimezone] = useState(initialTask?.timezone || defaultTz);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!title.trim()) {
      setError("Please enter a task title.");
      return;
    }

    let parsedPayload = {};
    if (taskType === "external_action") {
      try {
        parsedPayload = JSON.parse(payloadJson || "{}");
      } catch {
        setError("Action payload must be valid JSON.");
        return;
      }
    } else if (taskType === "reminder") {
      parsedPayload = { message: prompt.trim() || title.trim() };
    }

    let scheduledFor = null;
    try {
      if (scheduleType === "one_time") {
        scheduledFor = scheduledInstant(scheduledLocal, timezone.trim() || "UTC", initialTask?.scheduledFor);
      }
    } catch (err) {
      setError(err.message);
      return;
    }
    const selectedExt = EXTERNAL_ACTIONS[extIndex];
    const body = {
      title: title.trim(),
      taskType,
      workflowType: taskType === "workflow" ? workflowType : "",
      prompt: prompt.trim(),
      targetApp: taskType === "external_action" ? selectedExt.app : "",
      actionType: taskType === "external_action" ? selectedExt.action : "",
      actionPayload: parsedPayload,
      scheduleType,
      scheduledFor,
      cronExpression: scheduleType === "recurring" ? cronExpression.trim() : "",
      timezone: timezone.trim() || "UTC",
    };

    setSaving(true);
    try {
      await onSave(body, initialTask?._id);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Failed to save task.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create or edit automation task"
      className="orq-viewport-layer orq-dialog-overlay fixed inset-x-0 z-50 flex justify-center bg-black/65 backdrop-blur-sm"
    >
      <form
        onSubmit={handleSubmit}
        className="orq-dialog-panel orq-dialog-contained w-full max-w-xl orq-surface border rounded-2xl overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--orq-border-subtle)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-400">
              <CalendarClock size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                {initialTask ? "Edit Automation Task" : "New Automation Task"}
              </h3>
              <p className="text-xs text-[var(--orq-text-muted)]">
                Schedule durable workflows, reminders, or approved app actions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--orq-text-muted)] hover:bg-[var(--orq-surface-hover)] bg-transparent border-none cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] orq-dialog-body text-xs">
          <div>
            <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
              Task Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Weekly AI Research Brief or Practice DSA Reminder"
              className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 text-[var(--orq-text)] outline-none focus:border-violet-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "workflow", label: "Multi-Agent Workflow" },
              { id: "reminder", label: "Reminder / Alert" },
              { id: "external_action", label: "Connected App Action" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={Boolean(initialTask)}
                onClick={() => setTaskType(opt.id)}
                className={`py-2 px-2.5 rounded-xl font-medium border cursor-pointer transition-all ${
                  taskType === opt.id
                    ? "orq-gradient-btn border-transparent"
                    : "bg-[var(--orq-surface-muted)] text-[var(--orq-text-secondary)] border-[var(--orq-border-subtle)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {taskType === "workflow" && (
            <div>
              <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
                Workflow Pipeline
              </label>
              <select
                value={workflowType}
                onChange={(e) => setWorkflowType(e.target.value)}
                className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 text-[var(--orq-text)] outline-none"
              >
                {WORKFLOW_OPTIONS.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {taskType === "external_action" && (
            <>
              <div>
                <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
                  Application Action (Human Approval Required)
                </label>
                <select
                  disabled={Boolean(initialTask)}
                  value={extIndex}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    setExtIndex(idx);
                    setPayloadJson(
                      JSON.stringify(EXTERNAL_ACTIONS[idx].sample, null, 2)
                    );
                  }}
                  className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 text-[var(--orq-text)] outline-none"
                >
                  {EXTERNAL_ACTIONS.map((a, idx) => (
                    <option key={`${a.app}-${a.action}`} value={idx}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
                  Action Payload (JSON)
                </label>
                <textarea
                  value={payloadJson}
                  onChange={(e) => setPayloadJson(e.target.value)}
                  rows={5}
                  className="w-full rounded-xl bg-[var(--orq-code-bg)] border border-[var(--orq-border)] p-3 font-mono text-[var(--orq-text)] outline-none focus:border-violet-500"
                />
              </div>
            </>
          )}

          {taskType !== "external_action" && (
            <div>
              <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
                {taskType === "reminder" ? "Reminder Message" : "Workflow Instructions / Prompt"}
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                placeholder={
                  taskType === "reminder"
                    ? "e.g., Practice 2 medium LeetCode graph problems"
                    : "e.g., Summarize trending AI agent papers from this week and generate a PDF report"
                }
                className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] p-3 text-[var(--orq-text)] outline-none focus:border-violet-500"
              />
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "immediate", label: "Run Immediately" },
              { id: "one_time", label: "One-Time Schedule" },
              { id: "recurring", label: "Recurring (Cron)" },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setScheduleType(s.id)}
                className={`py-2 px-2.5 rounded-xl font-medium border cursor-pointer ${
                  scheduleType === s.id
                    ? "bg-violet-500/20 text-violet-400 border-violet-500/40"
                    : "bg-[var(--orq-surface-muted)] text-[var(--orq-text-secondary)] border-[var(--orq-border-subtle)]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {scheduleType === "one_time" && (
              <div>
                <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
                  Run At (Local Time → stored UTC)
                </label>
                <input
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 text-[var(--orq-text)] outline-none"
                />
              </div>
            )}

            {scheduleType === "recurring" && (
              <div>
                <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
                  Cron Expression (5-field)
                </label>
                <input
                  type="text"
                  value={cronExpression}
                  onChange={(e) => setCronExpression(e.target.value)}
                  placeholder="0 9 * * 1"
                  className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 font-mono text-[var(--orq-text)] outline-none"
                />
              </div>
            )}

            <div>
              <label className="block font-medium text-[var(--orq-text-secondary)] mb-1">
                IANA Timezone
              </label>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-3 py-2 text-[var(--orq-text)] outline-none"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 px-5 py-4 border-t border-[var(--orq-border-subtle)] bg-[var(--orq-surface-muted)]/50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium bg-[var(--orq-surface-muted)] text-[var(--orq-text-secondary)] border border-[var(--orq-border-subtle)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
          >
            {saving ? "Saving..." : initialTask ? "Update Task" : "Create Task"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default AutomationModal;
