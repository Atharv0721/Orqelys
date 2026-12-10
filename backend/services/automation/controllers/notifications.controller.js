import Notification from "../models/notification.model.js";
import AutomationTask from "../models/automationTask.model.js";
import { enqueueTaskExecution } from "../queue/automationQueue.js";

export const listNotifications = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const notifications = await Notification.find({ userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const unreadCount = await Notification.countDocuments({ userId, read: false });
    return res.status(200).json({ notifications, unreadCount });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const markNotificationRead = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const notif = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId },
      { $set: { read: true } },
      { new: true }
    );
    if (!notif) return res.status(404).json({ message: "Notification not found." });
    return res.status(200).json({ notification: notif });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const snoozeReminder = async (req, res) => {
  try {
    const userId = req.headers["x-user-id"];
    const minutes = Math.max(1, Math.min(1440, Number(req.body?.minutes) || 10));
    const notif = await Notification.findOne({ _id: req.params.id, userId });
    if (!notif) return res.status(404).json({ message: "Notification not found." });

    const snoozeUntil = new Date(Date.now() + minutes * 60 * 1000);
    notif.read = true;
    notif.snoozedUntil = snoozeUntil;
    await notif.save();

    const snoozedTask = await AutomationTask.create({
      userId,
      title: `Snoozed: ${notif.title}`,
      description: notif.message,
      taskType: "reminder",
      scheduleType: "one_time",
      scheduledFor: snoozeUntil,
      timezone: notif.metadata?.timezone || "UTC",
      actionPayload: { message: notif.message },
    });

    await enqueueTaskExecution(snoozedTask);
    return res.status(200).json({ notification: notif, snoozedTask });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};
