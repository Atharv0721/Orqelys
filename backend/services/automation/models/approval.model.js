import mongoose from "mongoose";

const approvalSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AutomationTask",
      default: null,
    },
    workflowId: { type: String, default: "" },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "cancelled", "executed", "expired"],
      default: "pending",
      index: true,
    },
    targetApp: { type: String, required: true },
    actionType: { type: String, required: true },
    connectedAccountIdentifier: String,
    connectedAccountLabel: { type: String, default: "" },
    recipientOrDestination: { type: String, default: "" },
    previewContent: { type: mongoose.Schema.Types.Mixed, default: {} },
    scheduledFor: { type: Date, default: null },
    recurrence: { type: String, default: "" },
    estimatedCredits: { type: Number, default: 2 },
    payloadHash: { type: String, required: true },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    decisionNote: { type: String, default: "" },
    executedAt: { type: Date, default: null },
  },
  { timestamps: true, optimisticConcurrency: true }
);

approvalSchema.index({ userId: 1, status: 1, createdAt: -1 });

const Approval = mongoose.model("Approval", approvalSchema);
export default Approval;
