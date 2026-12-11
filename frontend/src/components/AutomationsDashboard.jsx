import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { automationApi } from "../features/automationApi";
import AutomationModal from "./AutomationModal";
import ApprovalModal from "./ApprovalModal";

const STATUS_FILTERS = [
  "all",
  "Awaiting Approval",
  "Scheduled",
  "Running",
  "Completed",
  "Failed",
  "Paused",
  "Cancelled",
];

function statusBadgeClass(status) {
  switch (status) {
    case "Completed":
      return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
    case "Scheduled":
    case "Queued":
      return "bg-blue-500/15 text-blue-400 border-blue-500/30";
    case "Running":
      return "bg-violet-500/15 text-violet-300 border-violet-500/30";
    case "Awaiting Approval":
      return "bg-amber-500/15 text-amber-400 border-amber-500/30";
    case "Failed":
      return "bg-red-500/15 text-red-400 border-red-500/30";
    case "Paused":
      return "bg-slate-500/15 text-slate-400 border-slate-500/30";
    default:
      return "bg-slate-500/10 text-[var(--orq-text-muted)] border-[var(--orq-border-subtle)]";
  }
}

function AutomationsDashboard({ onOpenBilling }) {
  const [overview, setOverview] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [executions, setExecutions] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState("tasks");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [activeApproval, setActiveApproval] = useState(null);
  const [downloadError, setDownloadError] = useState("");
  const [selectedHistory, setSelectedHistory] = useState(null);

  const fetchAll = useCallback(async () => {
    const [ov, tRes, appRes, exRes] = await Promise.all([
      automationApi.getOverview(),
      automationApi.listTasks({
        status: statusFilter,
        search: search.trim() || undefined,
      }),
      automationApi.listApprovals("pending"),
      automationApi.listExecutions(),
    ]);
    return {
      ov,
      tasks: tRes.tasks || [],
      approvals: appRes.approvals || [],
      executions: exRes.executions || [],
    };
  }, [statusFilter, search]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchAll();
      setOverview(res.ov);
      setTasks(res.tasks);
      setApprovals(res.approvals);
      setExecutions(res.executions);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Unable to reach the Orqelys Automation Service (port 8005)."
      );
    } finally {
      setLoading(false);
    }
  }, [fetchAll]);

  useEffect(() => {
    let active = true;
    fetchAll()
      .then((res) => {
        if (!active) return;
        setOverview(res.ov);
        setTasks(res.tasks);
        setApprovals(res.approvals);
        setExecutions(res.executions);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.response?.data?.message ||
            "Unable to reach the Orqelys Automation Service (port 8005)."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  const handleSaveTask = async (body, taskId) => {
    if (taskId) {
      await automationApi.updateTask(taskId, body);
    } else {
      await automationApi.createTask(body);
    }
    await loadAll();
  };

  const runAction = async (fn) => {
    setError("");
    try {
      await fn();
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    }
  };

  const downloadReport = async (item, kind) => {
    setDownloadError("");
    try {
      const { url } = await automationApi.downloadWorkflowDocument(selectedHistory.task._id, item._id, kind);
      window.location.assign(url);
    } catch (error) {
      setDownloadError(error.response?.data?.message || "The report could not be downloaded.");
    }
  };

  const openTaskHistory = async (task) => {
    setDownloadError("");
    try {
      const res = await automationApi.getTaskHistory(task._id);
      setSelectedHistory({ task, items: res.history || [] });
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 orq-scrollbar-none">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-[var(--orq-text)] tracking-tight flex items-center gap-2">
              <Workflow size={20} className="text-violet-400" />
              Automation Control Center
            </h1>
            <p className="text-xs text-[var(--orq-text-muted)] mt-1">
              Manage multi-agent workflows, durable schedules, approvals, and execution logs.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[var(--orq-surface)] border border-[var(--orq-border-subtle)] text-[var(--orq-text-secondary)] hover:text-[var(--orq-text)] cursor-pointer"
            >
              <RefreshCw size={13} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingTask(null);
                setShowCreateModal(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
            >
              <Plus size={14} /> New Automation
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400 flex items-center justify-between gap-3">
            <span>{error}</span>
            {error.toLowerCase().includes("credit") && onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="px-3 py-1 rounded-lg bg-red-500/20 text-red-300 font-medium cursor-pointer border-none"
              >
                Open Billing
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "Upcoming", value: overview?.upcoming ?? 0, icon: CalendarClock, color: "text-blue-400" },
            { label: "Recurring", value: overview?.recurring ?? 0, icon: RefreshCw, color: "text-cyan-400" },
            { label: "Pending Approvals", value: overview?.pendingApprovals ?? 0, icon: ShieldCheck, color: "text-amber-400" },
            { label: "Running", value: overview?.running ?? 0, icon: Activity, color: "text-violet-400" },
            { label: "Completed", value: overview?.completed ?? 0, icon: CheckCircle2, color: "text-emerald-400" },
            { label: "Failed", value: overview?.failed ?? 0, icon: AlertTriangle, color: "text-red-400" },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div key={stat.label} className="orq-surface border rounded-2xl p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--orq-text-muted)]">
                    {stat.label}
                  </span>
                  <Icon size={14} className={stat.color} />
                </div>
                <div className="text-xl font-bold text-[var(--orq-text)] mt-1.5">
                  {stat.value}
                </div>
              </div>
            );
          })}
        </div>

        {approvals.length > 0 && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                <ShieldCheck size={16} />
                {approvals.length} Pending Human-in-the-Loop Approval
                {approvals.length > 1 ? "s" : ""}
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {approvals.map((app) => (
                <div
                  key={app._id}
                  className="orq-surface border rounded-xl p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--orq-text)] truncate">
                      {app.targetApp} · {app.actionType}
                    </div>
                    <div className="text-[11px] text-[var(--orq-text-muted)] truncate mt-0.5">
                      {app.recipientOrDestination || app.connectedAccountLabel || "Review payload"} · +
                      {app.estimatedCredits || 2} credits
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveApproval(app)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium orq-gradient-btn border-none cursor-pointer shrink-0"
                  >
                    Review
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--orq-border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            {[
              { id: "tasks", label: "Tasks & Workflows", icon: Workflow },
              { id: "history", label: "Execution History", icon: History },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer border transition-colors ${
                    activeTab === t.id
                      ? "orq-gradient-btn border-transparent"
                      : "bg-[var(--orq-surface)] text-[var(--orq-text-secondary)] border-[var(--orq-border-subtle)]"
                  }`}
                >
                  <Icon size={13} /> {t.label}
                </button>
              );
            })}
          </div>

          {activeTab === "tasks" && (
            <div className="relative w-full sm:w-64">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--orq-text-muted)]"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search automations..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--orq-surface)] border border-[var(--orq-border-subtle)] text-xs text-[var(--orq-text)] outline-none focus:border-violet-500"
              />
            </div>
          )}
        </div>

        {activeTab === "tasks" ? (
          <>
            <div className="flex gap-1.5 flex-wrap">
              {STATUS_FILTERS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                    statusFilter === st
                      ? "bg-violet-500/20 text-violet-400 border-violet-500/40"
                      : "bg-[var(--orq-surface)] text-[var(--orq-text-muted)] border-[var(--orq-border-subtle)]"
                  }`}
                >
                  {st === "all" ? "All" : st}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="grid grid-cols-1 gap-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-24 rounded-2xl orq-surface border animate-pulse"
                  />
                ))}
              </div>
            ) : tasks.length === 0 ? (
              <div className="orq-surface border rounded-2xl p-10 text-center space-y-2">
                <Clock size={26} className="mx-auto text-[var(--orq-text-muted)]" />
                <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                  No automation tasks found
                </h3>
                <p className="text-xs text-[var(--orq-text-muted)]">
                  Create a scheduled workflow, recurring report, reminder, or external app automation.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {tasks.map((task) => (
                  <div
                    key={task._id}
                    className="orq-surface border rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[var(--orq-text)]">
                          {task.title}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusBadgeClass(
                            task.status
                          )}`}
                        >
                          {task.status}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--orq-surface-muted)] text-[var(--orq-text-muted)] border border-[var(--orq-border-subtle)]">
                          {task.taskType}
                          {task.targetApp ? ` · ${task.targetApp}` : ""}
                        </span>
                      </div>

                      <p className="text-xs text-[var(--orq-text-muted)] truncate">
                        {task.prompt || task.description || task.actionType || "Configured automation"}
                      </p>

                      <div className="flex items-center gap-3 text-[11px] text-[var(--orq-text-muted)] flex-wrap">
                        {task.scheduleType === "recurring" && (
                          <span>Cron: {task.cronExpression} ({task.timezone})</span>
                        )}
                        {task.scheduleType === "one_time" && task.scheduledFor && (
                          <span>
                            Scheduled:{" "}
                            {new Date(task.scheduledFor).toLocaleString(undefined, {
                              timeZone: task.timezone || undefined,
                            })}{" "}
                            ({task.timezone})
                          </span>
                        )}
                        {task.lastRunAt && (
                          <span>
                            Last run: {new Date(task.lastRunAt).toLocaleString()}
                          </span>
                        )}
                        <span>Runs: {task.runCount || 0}</span>
                      </div>

                      {task.lastError && (
                        <div className="mt-1.5 text-[11px] text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5">
                          <strong>Error:</strong> {task.lastError}
                          {task.recoveryHint && (
                            <span className="block text-[var(--orq-text-secondary)] mt-0.5">
                              Recovery: {task.recoveryHint}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      <button
                        type="button"
                        title="Execution history"
                        onClick={() => openTaskHistory(task)}
                        className="p-2 rounded-lg bg-[var(--orq-surface-muted)] hover:bg-[var(--orq-surface-hover)] text-[var(--orq-text-secondary)] border border-[var(--orq-border-subtle)] cursor-pointer"
                      >
                        <History size={14} />
                      </button>
                      <button
                        type="button"
                        title="Edit task"
                        onClick={() => {
                          setEditingTask(task);
                          setShowCreateModal(true);
                        }}
                        className="p-2 rounded-lg bg-[var(--orq-surface-muted)] hover:bg-[var(--orq-surface-hover)] text-[var(--orq-text-secondary)] border border-[var(--orq-border-subtle)] cursor-pointer"
                      >
                        <Edit3 size={14} />
                      </button>

                      {["Scheduled", "Queued"].includes(task.status) && (
                        <button
                          type="button"
                          title="Pause task"
                          onClick={() => runAction(() => automationApi.pauseTask(task._id))}
                          className="p-2 rounded-lg bg-[var(--orq-surface-muted)] hover:bg-[var(--orq-surface-hover)] text-amber-400 border border-[var(--orq-border-subtle)] cursor-pointer"
                        >
                          <Pause size={14} />
                        </button>
                      )}

                      {task.status === "Paused" && (
                        <button
                          type="button"
                          title="Resume task"
                          onClick={() => runAction(() => automationApi.resumeTask(task._id))}
                          className="p-2 rounded-lg bg-[var(--orq-surface-muted)] hover:bg-[var(--orq-surface-hover)] text-emerald-400 border border-[var(--orq-border-subtle)] cursor-pointer"
                        >
                          <Play size={14} />
                        </button>
                      )}

                      {task.status === "Failed" && (
                        <button
                          type="button"
                          title="Retry safely"
                          onClick={() => runAction(() => automationApi.retryTask(task._id))}
                          className="p-2 rounded-lg bg-[var(--orq-surface-muted)] hover:bg-[var(--orq-surface-hover)] text-cyan-400 border border-[var(--orq-border-subtle)] cursor-pointer"
                        >
                          <RotateCcw size={14} />
                        </button>
                      )}

                      {!["Cancelled", "Completed"].includes(task.status) && (
                        <button
                          type="button"
                          title="Cancel task"
                          onClick={() => runAction(() => automationApi.cancelTask(task._id))}
                          className="p-2 rounded-lg bg-[var(--orq-surface-muted)] hover:bg-red-500/15 text-red-400 border border-[var(--orq-border-subtle)] cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="orq-surface border rounded-2xl overflow-hidden">
            {executions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--orq-text-muted)]">
                No execution records yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--orq-surface-muted)] border-b border-[var(--orq-border-subtle)] text-[var(--orq-text-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Task</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Duration</th>
                      <th className="px-4 py-3 font-medium">Credits</th>
                      <th className="px-4 py-3 font-medium">Summary</th>
                      <th className="px-4 py-3 font-medium">Started</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--orq-border-subtle)]">
                    {executions.map((ex) => (
                      <tr key={ex._id} className="hover:bg-[var(--orq-surface-hover)]">
                        <td className="px-4 py-3 font-medium text-[var(--orq-text)]">
                          {ex.taskId?.title || "Task"}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusBadgeClass(
                              ex.status
                            )}`}
                          >
                            {ex.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[var(--orq-text-muted)]">
                          {ex.durationMs ? `${ex.durationMs}ms` : "—"}
                        </td>
                        <td className="px-4 py-3 text-[var(--orq-text-muted)]">
                          {ex.creditsDeducted || ex.output?.workflowRun?.creditsCharged || 0}
                        </td>
                        <td className="px-4 py-3 text-[var(--orq-text-secondary)] max-w-xs truncate">
                          {ex.error || ex.resultSummary || "—"}
                        </td>
                        <td className="px-4 py-3 text-[var(--orq-text-muted)] whitespace-nowrap">
                          {new Date(ex.startedAt || ex.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <AutomationModal
        key={showCreateModal ? editingTask?._id || "new" : "closed"}
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSave={handleSaveTask}
        initialTask={editingTask}
      />

      <ApprovalModal
        key={activeApproval?._id || "closed"}
        approval={activeApproval}
        onClose={() => setActiveApproval(null)}
        onApprove={async (id, payload) => {
          await automationApi.approveAction(id, payload);
          await loadAll();
        }}
        onReject={async (id, note) => {
          await automationApi.rejectAction(id, note);
          await loadAll();
        }}
      />

      {selectedHistory && (
        <div className="orq-viewport-layer orq-dialog-overlay fixed inset-x-0 z-50 flex justify-center bg-black/65 backdrop-blur-sm">
          <div className="orq-dialog-panel orq-dialog-contained w-full max-w-lg orq-surface border rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--orq-border-subtle)]">
              <h3 className="text-sm font-semibold text-[var(--orq-text)] truncate">
                History: {selectedHistory.task?.title}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedHistory(null)}
                className="p-1.5 rounded-lg bg-transparent border-none text-[var(--orq-text-muted)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="orq-dialog-body p-5 max-h-[65vh] space-y-2.5 text-xs">
              {downloadError && <p role="alert">{downloadError}</p>}
              {selectedHistory.items.length === 0 ? (
                <p className="text-[var(--orq-text-muted)]">No runs recorded yet.</p>
              ) : (
                selectedHistory.items.map((item) => (
                  <div
                    key={item._id}
                    className="p-3 rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--orq-text)]">
                        Attempt #{item.attemptNumber} · {item.status}
                      </span>
                      <span className="text-[var(--orq-text-muted)]">
                        {new Date(item.startedAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-[var(--orq-text-secondary)]">
                      {item.error || item.resultSummary || "Completed"}
                    </p>
                    <p>Credits charged: {item.creditsDeducted || item.output?.workflowRun?.creditsCharged || 0}</p>
                    {item.output?.workflowRun?.steps?.map(step => (
                      <p key={step.id} className="text-[var(--orq-text-secondary)]">
                        {step.name} ? {step.status}{step.error && ` ? ${step.error}`}
                      </p>
                    ))}
                    {item.output?.stepOutputs?.step_synthesize && (
                      <details>
                        <summary className="cursor-pointer">Research summary</summary>
                        <p className="whitespace-pre-wrap">{item.output.stepOutputs.step_synthesize}</p>
                      </details>
                    )}
                    {["pdf", "ppt"].filter(kind => item.output?.workflowFiles?.some(file => file.kind === kind)
                      || /\[Download (PDF|PPT)\]\(https:\/\//.test(item.output?.stepOutputs?.[`step_${kind}`] || "")).map(kind => (
                      <button key={kind} type="button" onClick={() => downloadReport(item, kind)}
                        className="orq-gradient-btn rounded-lg px-3 py-1 cursor-pointer">
                        Download {kind === "pdf" ? "PDF" : "PowerPoint"}
                      </button>
                    ))}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AutomationsDashboard;
