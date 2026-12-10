import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AutomationTask",
      default: null,
    },
    type: {
      type: String,
      enum: ["reminder", "approval_required", "task_completed", "task_failed", "system"],
      default: "system",
    },
    title: { type: String, required: true, trim: true },
    message: { type: String, default: "" },
    read: { type: Boolean, default: false, index: true },
    snoozedUntil: { type: Date, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });

const Notification = mongoose.model("Notification", notificationSchema);
export default Notification;
