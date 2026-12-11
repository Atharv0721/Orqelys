export function registerHealth(app, checks = []) {
  app.get("/health", (_req, res) => res.json({ status: "alive" }));
  app.get("/ready", async (_req, res) => {
    try {
      if (!(await Promise.all(checks.map(check => check()))).every(Boolean)) throw new Error();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
}

export async function redisReady(redis) {
  if (redis.status !== "ready") return false;
  let timer;
  try {
    return await Promise.race([
      redis.ping().then(reply => reply === "PONG"),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), 800); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
