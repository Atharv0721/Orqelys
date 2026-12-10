import axios from "axios";
import { reserveCredit } from "../../../shared/creditReservation.js";

export function reserveUserCredits(userId, operationId) {
  return reserveCredit(axios, userId, "external_action", operationId, { resume: true });
}
