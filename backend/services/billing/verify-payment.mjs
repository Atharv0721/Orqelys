import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import axios from "axios";
import Payment from "./models/payment.model.js";

process.env.RAZORPAY_KEY_ID = "fixture";
process.env.RAZORPAY_KEY_SECRET = "fixture-signature-key";
process.env.AUTH_SERVICE = "http://fixture.invalid";
process.env.INTERNAL_SERVICE_TOKEN = "fixture-service";
const { verifyPayment } = await import("./controllers/billing.controller.js");
const order = { orderId: "order-1", userId: "owner", plan: "pro", credits: 10, status: "created", save: async () => {} };
Payment.findOne = async filter => filter.orderId === order.orderId && filter.userId === order.userId ? order : null;
let grants = 0;
axios.post = async (url, body, options) => {
  assert.equal(url, "http://fixture.invalid/update-plan");
  assert.equal(body.orderId, order.orderId);
  assert.equal(options.headers["x-service-token"], "fixture-service");
  grants++;
  return { data: { success: true } };
};
const body = {
  razorpay_order_id: order.orderId,
  razorpay_payment_id: "payment-1",
  razorpay_signature: createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update("order-1|payment-1").digest("hex"),
};
for (const [user, expected] of [["other", 404], ["owner", 200], ["owner", 200]]) {
  const res = { code: 200, status(code) { this.code = code; return this; }, json() {} };
  await verifyPayment({ body, headers: { "x-user-id": user } }, res);
  assert.equal(res.code, expected);
}
assert.equal(grants, 1);
console.log("Payment ownership and sequential replay checks passed with an isolated order.");
