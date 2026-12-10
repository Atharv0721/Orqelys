import mongoose from "mongoose";

const executionHistorySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AutomationTask",
      required: true,
      index: true,
    },
    jobId: { type: String, default: "" },
    attemptNumber: { type: Number, default: 1 },
    idempotencyKey: { type: String, sparse: true, unique: true },
    status: {
      type: String,
      enum: ["Queued", "Running", "Completed", "Failed", "Skipped", "Uncertain"],
      default: "Queued",
    },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0 },
    resultSummary: { type: String, default: "" },
    output: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: "" },
    recoveryHint: { type: String, default: "" },
    creditsDeducted: { type: Number, default: 0 },
    creditDeductedOnce: { type: Boolean, default: false },
    dispatchStarted: { type: Boolean, default: false },
    externalActionId: { type: String, default: "" },
  },
  { timestamps: true }
);

executionHistorySchema.index({ userId: 1, createdAt: -1 });
executionHistorySchema.index({ taskId: 1, createdAt: -1 });

const ExecutionHistory = mongoose.model(
  "ExecutionHistory",
  executionHistorySchema
);
export default ExecutionHistory;
