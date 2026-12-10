import Notification from "../models/notification.model.js";

export async function triggerReminderNotification(task, executionId) {
  const fields = {
    userId: task.userId,
    taskId: task._id,
    type: "reminder",
    title: task.title || "Reminder",
    message:
      task.actionPayload?.message ||
      task.description ||
      task.prompt ||
      "Scheduled Orqelys reminder triggered.",
    read: false,
    metadata: {
      timezone: task.timezone || "UTC",
      scheduleType: task.scheduleType,
      triggeredAt: new Date().toISOString(),
    },
  };
  const notification = executionId
    ? await Notification.findOneAndUpdate(
        { _id: executionId, userId: task.userId }, { $setOnInsert: fields }, { upsert: true, returnDocument: "after" },
      )
    : await Notification.create(fields);

  return {
    externalActionId: `rem-${notification._id}`,
    notificationId: String(notification._id),
    title: notification.title,
    message: notification.message,
  };
}
