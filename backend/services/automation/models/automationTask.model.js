import mongoose from "mongoose";

export const TASK_STATUSES = [
  "Draft",
  "Awaiting Approval",
  "Scheduled",
  "Queued",
  "Running",
  "Completed",
  "Failed",
  "Paused",
  "Cancelled",
];

const automationTaskSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    taskType: {
      type: String,
      enum: ["workflow", "reminder", "external_action", "prompt"],
      required: true,
    },
    workflowType: { type: String, default: "" },
    prompt: { type: String, default: "" },
    targetApp: { type: String, default: "" },
    actionType: { type: String, default: "" },
    actionPayload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: "Draft",
      index: true,
    },
    scheduleType: {
      type: String,
      enum: ["immediate", "one_time", "recurring"],
      default: "immediate",
    },
    scheduledFor: { type: Date, default: null },
    cronExpression: { type: String, default: "" },
    timezone: { type: String, default: "UTC" },
    queueRevision: String,
    bullJobId: { type: String, default: "" },
    bullSchedulerKey: { type: String, default: "" },
    requiresApproval: { type: Boolean, default: false },
    approvalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Approval",
      default: null,
    },
    idempotencyKey: { type: String, sparse: true, unique: true },
    lastRunAt: { type: Date, default: null },
    nextRunAt: { type: Date, default: null },
    lastError: { type: String, default: "" },
    recoveryHint: { type: String, default: "" },
    runCount: { type: Number, default: 0 },
    retryCount: { type: Number, default: 0 },
  },
  { timestamps: true, optimisticConcurrency: true }
);

automationTaskSchema.index({ userId: 1, status: 1, createdAt: -1 });
automationTaskSchema.index({ userId: 1, scheduledFor: 1 });

const AutomationTask = mongoose.model("AutomationTask", automationTaskSchema);
export default AutomationTask;
