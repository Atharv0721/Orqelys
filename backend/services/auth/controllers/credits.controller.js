import User from "../models/user.model.js";
import redis from "../../../shared/redis/redis.js";

const costs = Object.freeze({ chat: 1, search: 5, coding: 10, pdf: 10, ppt: 10, vision: 10, mcp_tool: 2, external_action: 2 });
const holdDuration = 15 * 60 * 1000;
const validId = value => typeof value === "string" && value.length > 0 && value.length <= 300;

function activeHolds(now) {
  return { $filter: {
    input: { $ifNull: ["$creditReservations", []] }, as: "hold",
    cond: { $gt: ["$$hold.expiresAt", now] },
  } };
}

function available(now) {
  return { $subtract: ["$credits", { $sum: { $map: {
    input: activeHolds(now), as: "hold", in: "$$hold.cost",
  } } }] };
}

export async function refreshCreditSession(user) {
  const sessionId = await redis.get(`user-session-${user._id}`);
  if (!sessionId) return;
  const session = JSON.stringify({
    userId: user._id, name: user.name, email: user.email, avatar: user.avatar,
    plan: user.plan, credits: user.credits, totalCredits: user.totalCredits,
    planExpiresAt: user.planExpiresAt, creditRevision: user.creditRevision || 0,
  });
  await redis.eval(`
    local current = redis.call("GET", KEYS[1])
    if current and (tonumber(cjson.decode(current).creditRevision) or 0) <= tonumber(ARGV[1]) then
      redis.call("SET", KEYS[1], ARGV[2], "KEEPTTL")
    end
  `, 1, `session-${sessionId}`, user.creditRevision || 0, session);
}

export async function reserveCredits(req, res) {
  try {
    const { userId, agent, operationId, resume } = req.body;
    const cost = costs[agent];
    if (!Number.isInteger(cost) || !validId(operationId)) return res.sendStatus(400);
    const now = new Date();
    const hold = { operationId, cost, expiresAt: new Date(+now + holdDuration) };
    const sameHold = { operationId, cost, expiresAt: { $gt: now } };
    const updated = await User.findOneAndUpdate({
      _id: userId, debitOperations: { $ne: operationId },
      creditReservations: { $not: { $elemMatch: { operationId, expiresAt: { $gt: now } } } },
      $expr: { $gte: [available(now), cost] },
    }, [{ $set: { creditReservations: { $concatArrays: [activeHolds(now), { $literal: [hold] }] } } }], { returnDocument: "after", updatePipeline: true });
    if (updated) return res.json({ reserved: true });
    if (await User.exists({ _id: userId, debitOperations: operationId })) return res.json({ alreadyCharged: true });
    if (resume === true && await User.exists({ _id: userId, creditReservations: { $elemMatch: sameHold } })) {
      return res.json({ reserved: true });
    }
    if (await User.exists({ _id: userId, creditReservations: { $elemMatch: sameHold } })) {
      return res.status(409).json({ message: "This credit operation is already running." });
    }
    return res.status(402).json({ message: "Insufficient available credits." });
  } catch {
    return res.status(500).json({ message: "Unable to reserve credits." });
  }
}

export async function releaseCredits(req, res) {
  try {
    const { userId, operationId } = req.body;
    if (!validId(operationId)) return res.sendStatus(400);
    await User.updateOne({ _id: userId }, { $pull: { creditReservations: { operationId } } });
    return res.json({ released: true });
  } catch {
    return res.status(500).json({ message: "Unable to release credits." });
  }
}

export async function deductCredits(req, res) {
  try {
    const { userId, agent, operationId, reserved } = req.body;
    const cost = costs[agent];
    if (!Number.isInteger(cost) || (operationId !== undefined && !validId(operationId)) ||
        (reserved && !operationId)) return res.sendStatus(400);
    const now = new Date();
    let user = await User.findOneAndUpdate({
      _id: userId,
      ...(operationId ? { debitOperations: { $ne: operationId } } : {}),
      ...(reserved
        ? { creditReservations: { $elemMatch: { operationId, cost, expiresAt: { $gt: now } } }, credits: { $gte: cost } }
        : { $expr: { $gte: [available(now), cost] } }),
    }, {
      $inc: { credits: -cost, creditRevision: 1 },
      ...(operationId ? { $addToSet: { debitOperations: operationId } } : {}),
      ...(reserved ? { $pull: { creditReservations: { operationId } } } : {}),
    }, { returnDocument: "after" });
    if (!user && operationId) user = await User.findOne({ _id: userId, debitOperations: operationId });
    if (!user) return res.status(402).json({ message: "Insufficient available credits or expired reservation." });
    await refreshCreditSession(user).catch(() => {});
    return res.json({ success: true, credits: user.credits });
  } catch {
    return res.status(500).json({ message: "Unable to deduct credits." });
  }
}

export async function checkCredits(req, res) {
  try {
    const { userId, agent, operationId } = req.body;
    const cost = costs[agent];
    if (!Number.isInteger(cost)) return res.sendStatus(400);
    const user = await User.findById(userId).select("+debitOperations +creditReservations");
    if (!user) return res.sendStatus(404);
    const alreadyCharged = Boolean(operationId && user.debitOperations?.includes(operationId));
    const held = (user.creditReservations || []).reduce((sum, hold) => hold.expiresAt > new Date() ? sum + hold.cost : sum, 0);
    const availableCredits = user.credits - held;
    if (!alreadyCharged && availableCredits < cost) {
      return res.status(402).json({ message: "Insufficient available credits.", availableCredits, requiredCredits: cost });
    }
    return res.json({ success: true, requiredCredits: cost, alreadyCharged, availableCredits });
  } catch {
    return res.status(500).json({ message: "Unable to verify credits." });
  }
}
