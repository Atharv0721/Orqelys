import { randomUUID } from "node:crypto";
import { serviceHeaders } from "./serviceIdentity.js";

export async function reserveCredit(axios, userId, agent, operationId = randomUUID(), { resume = false } = {}) {
  const base = process.env.AUTH_SERVICE || "http://localhost:8001";
  const post = async (path, payload) => {
    try {
      return await axios.post(base + path, payload, { headers: serviceHeaders(), timeout: 5000 });
    } catch (error) {
      const message = error.response?.data?.message || "Credit service request failed.";
      throw Object.assign(new Error(message), { data: { message } });
    }
  };
  const payload = { userId, agent, operationId };
  const { data } = await post("/reserve-credits", { ...payload, resume });
  if (!data.reserved && !data.alreadyCharged) throw new Error("Credit reservation was not confirmed.");
  let settled = data.alreadyCharged === true;
  return {
    async commit() {
      if (settled) return false;
      await post("/deduct-credits", { ...payload, reserved: true });
      settled = true;
      return true;
    },
    async release() {
      if (!settled) await post("/release-credits", payload).catch(() => {});
    },
  };
}
