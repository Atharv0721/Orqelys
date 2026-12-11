import { useState } from "react";
import { CheckCircle2, ShieldAlert, X, XCircle } from "lucide-react";

function ApprovalModal({ approval, onClose, onApprove, onReject }) {
  const [contentText, setContentText] = useState(
    JSON.stringify(approval?.previewContent || {}, null, 2)
  );
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!approval) return null;

  const handleApprove = async () => {
    setError("");
    let parsedContent;
    try {
      parsedContent = JSON.parse(contentText);
    } catch {
      setError("Content JSON must be valid before approving.");
      return;
    }

    setSubmitting(true);
    try {
      await onApprove(approval._id, { previewContent: parsedContent });
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Approval failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    setSubmitting(true);
    try {
      await onReject(approval._id, "Rejected from approval preview");
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Rejection failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Action approval preview"
      className="orq-viewport-layer orq-dialog-overlay fixed inset-x-0 z-50 flex justify-center bg-black/65 backdrop-blur-sm"
    >
      <div className="orq-dialog-panel orq-dialog-contained w-full max-w-xl orq-surface border rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--orq-border-subtle)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <ShieldAlert size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--orq-text)]">
                Human-in-the-Loop Approval Required
              </h3>
              <p className="text-xs text-[var(--orq-text-muted)]">
                Review and optionally edit payload before execution
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close approval modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--orq-text-muted)] hover:bg-[var(--orq-surface-hover)] bg-transparent border-none cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] orq-dialog-body">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)]">
              <span className="text-[var(--orq-text-muted)] block">
                Application & Action
              </span>
              <span className="font-semibold text-[var(--orq-text)] mt-0.5 block">
                {approval.targetApp} · {approval.actionType}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)]">
              <span className="text-[var(--orq-text-muted)] block">
                Connected Account
              </span>
              <span className="font-semibold text-[var(--orq-text)] mt-0.5 block truncate">
                {approval.connectedAccountLabel || "Connected Account"}
              </span>
            </div>
            {approval.recipientOrDestination && (
              <div className="p-3 rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)]">
                <span className="text-[var(--orq-text-muted)] block">
                  Recipient / Target
                </span>
                <span className="font-semibold text-[var(--orq-text)] mt-0.5 block truncate">
                  {approval.recipientOrDestination}
                </span>
              </div>
            )}
            <div className="p-3 rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)]">
              <span className="text-[var(--orq-text-muted)] block">
                Schedule & Credits
              </span>
              <span className="font-semibold text-[var(--orq-text)] mt-0.5 block">
                {approval.scheduledFor
                  ? new Date(approval.scheduledFor).toLocaleString()
                  : "Immediate"}{" "}
                · +{approval.estimatedCredits || 2} credits
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--orq-text-secondary)] mb-1.5">
              Action Payload (editable; edits require approval confirmation)
            </label>
            <textarea
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
              rows={8}
              className="w-full rounded-xl bg-[var(--orq-code-bg)] border border-[var(--orq-border)] p-3 text-xs font-mono text-[var(--orq-text)] outline-none focus:border-violet-500"
            />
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
            disabled={submitting}
            onClick={handleReject}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/25 hover:bg-red-500/20 cursor-pointer"
          >
            <XCircle size={14} /> Reject & Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleApprove}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium orq-gradient-btn border-none cursor-pointer"
          >
            <CheckCircle2 size={14} />{" "}
            {submitting ? "Approving..." : "Approve & Schedule"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ApprovalModal;
