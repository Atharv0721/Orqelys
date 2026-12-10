import axios from "axios";
import { reserveCredit } from "../../../shared/creditReservation.js";

export function reserveCredits(userId, agent, operationId) {
  return reserveCredit(axios, userId, agent, operationId);
}

export async function runWithCredits(userId, agent, operationId, run) {
  const credit = await reserveCredits(userId, agent, operationId);
  try {
    const result = await run();
    await credit.commit();
    return result;
  } finally {
    await credit.release();
  }
}
