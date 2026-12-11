import { useEffect, useState } from "react";
import { warmService } from "../features/warmService";

export default function ServiceStatus({ feature }) {
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState("starting");
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => { if (current) setStatus("slow"); }, 15000);
    warmService(feature).then(result => {
      clearTimeout(timer);
      if (current) setStatus(result);
    });
    return () => { current = false; clearTimeout(timer); };
  }, [feature, attempt]);
  if (status === "ready") return null;
  const messages = {
    starting: "Orqelys is starting its cloud services. This may take a minute.",
    slow: "Cloud services are taking longer than expected.",
    partial: "Some services are temporarily unavailable.",
    unavailable: "This service is temporarily unavailable.",
  };
  return <div role="status" className="orq-surface border-b px-4 py-2 text-sm flex gap-3 items-center">
    <span>{messages[status]}</span>
    {["partial", "unavailable"].includes(status) &&
      <button type="button" className="underline" onClick={() => { setStatus("starting"); retry(value => value + 1); }}>Retry</button>}
  </div>;
}
