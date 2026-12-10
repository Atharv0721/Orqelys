import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import { checkCredits, deductCredits, refreshCreditSession, releaseCredits, reserveCredits } from "../controllers/credits.controller.js";
import redis from "../../../shared/redis/redis.js";

assert.equal(process.env.ORQ_DISPOSABLE_TEST, "yes");
assert.match(process.env.MONGODB_URI, /^mongodb:\/\/127\.0\.0\.1:\d+\/orq_test$/);
assert.match(process.env.REDIS_URL, /^redis:\/\/127\.0\.0\.1:\d+$/);

async function call(handler, body) {
  const res = {
    code: 200, status(code) { this.code = code; return this; },
    sendStatus(code) { this.code = code; return this; },
    json(value) { this.body = value; return this; },
  };
  await handler({ body }, res);
  return res;
}

try {
  await mongoose.connect(process.env.MONGODB_URI);
  for (const [agent, cost] of Object.entries({ chat: 1, search: 5, coding: 10, pdf: 10, ppt: 10, vision: 10, mcp_tool: 2, external_action: 2 })) {
    const user = await User.create({ firebaseUid: "credit-" + agent, credits: cost });
    const attempts = Array.from({ length: 12 }, (_, i) => ({ userId: user._id, agent, operationId: "run-" + i }));
    const results = await Promise.all(attempts.map(body => call(reserveCredits, body)));
    assert.equal(results.filter(result => result.code === 200).length, 1, agent);
    assert.equal(results.filter(result => result.code === 402).length, attempts.length - 1, agent);
    const winner = attempts[results.findIndex(result => result.code === 200)];
    assert.equal((await call(checkCredits, winner)).code, 402);
    assert.equal((await call(deductCredits, { userId: user._id, agent })).code, 402, "legacy debit respected active reservation");
    assert.equal((await call(reserveCredits, winner)).code, 409);
    assert.equal((await call(reserveCredits, { ...winner, resume: true })).code, 200);
    const settled = await Promise.all(Array.from({ length: 8 }, () => call(deductCredits, { ...winner, reserved: true })));
    assert.ok(settled.every(result => result.code === 200));
    const saved = await User.findById(user._id).select("+debitOperations");
    assert.equal(saved.credits, 0);
    assert.deepEqual([...saved.debitOperations], [winner.operationId]);
    assert.equal((await call(reserveCredits, winner)).body.alreadyCharged, true);
  }

  const user = await User.create({ firebaseUid: "mixed", credits: 12 });
  const base = { userId: user._id };
  const work = [
    { ...base, agent: "pdf", operationId: "document" },
    { ...base, agent: "mcp_tool", operationId: "tool" },
    { ...base, agent: "external_action", operationId: "worker" },
    { ...base, agent: "chat", operationId: "chat" },
  ];
  const results = await Promise.all(work.map(body => call(reserveCredits, body)));
  assert.ok(results.every(result => [200, 402].includes(result.code)));
  const reserved = work.filter((_, i) => results[i].code === 200);
  const balanceWithHolds = await User.findById(user._id).select("+creditReservations");
  const heldTotal = balanceWithHolds.creditReservations.reduce((sum, hold) => sum + hold.cost, 0);
  assert.ok(heldTotal <= 12);
  assert.equal(balanceWithHolds.creditReservations.length, reserved.length);
  await Promise.all(reserved.map(body => call(releaseCredits, body)));
  assert.equal((await User.findById(user._id)).credits, 12);
  await User.updateOne({ _id: user._id }, { $push: { creditReservations: { operationId: "expired", cost: 12, expiresAt: new Date(0) } } });
  assert.equal((await call(deductCredits, { ...base, agent: "pdf", operationId: "expired", reserved: true })).code, 402);
  assert.equal((await call(reserveCredits, work[0])).code, 200);

  await redis.set(`user-session-${user._id}`, "fixture-session");
  await redis.set("session-fixture-session", "{}", "EX", 60);
  await refreshCreditSession({ _id: user._id, credits: 2, creditRevision: 2 });
  await refreshCreditSession({ _id: user._id, credits: 12, creditRevision: 1 });
  assert.equal(JSON.parse(await redis.get("session-fixture-session")).credits, 2);
  console.log("All eight prices, mixed concurrent reservations, duplicate settlement, release, expiry and Redis ordering passed.");
} finally {
  await mongoose.disconnect();
  redis.disconnect();
}
