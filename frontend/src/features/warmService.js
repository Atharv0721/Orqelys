import api from "../../utils/axios";

const startupRequests = new Map();
const retryable = new Set([429, 502, 503, 504]);
const enabled = import.meta.env.VITE_CLOUD_WARMUP === "true";
export const warmupEnabled = enabled;

export function warmService(feature) {
  if (!enabled) return Promise.resolve("ready");
  if (startupRequests.has(feature)) return startupRequests.get(feature);
  const work = (async () => {
    let status = "unavailable";
    const expires = Date.now() + 75000;
    for (let attempt = 0; attempt < 9 && Date.now() < expires; attempt++) {
      let retryAfter = 0;
      try {
        const response = await api.get("/api/warmup/" + feature, {
          timeout: Math.min(8000, expires - Date.now()),
          signal: AbortSignal.timeout(Math.max(1, Math.min(8000, expires - Date.now()))),
        });
        if (response.data?.status === "ready") return "ready";
      } catch (error) {
        status = error.response?.data?.status === "partial" ? "partial" : "unavailable";
        if (error.response && !retryable.has(error.response.status)) return status;
        const header = error.response?.headers?.["retry-after"];
        retryAfter = Number(header) * 1000 || Date.parse(header) - Date.now() || 0;
      }
      const delay = Math.max(retryAfter, Math.min(6000, 500 * 2 ** attempt) + Math.random() * 250);
      if (Date.now() + delay >= expires) break;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    return status;
  })().finally(() => startupRequests.delete(feature));
  startupRequests.set(feature, work);
  return work;
}
