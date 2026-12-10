const SECRET_PATTERNS = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /ghp_[A-Za-z0-9]{20,}/g,
  /gho_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /sk-[A-Za-z0-9\-_]{20,}/g,
  /ya29\.[0-9A-Za-z\-_]+/g,
];

export function redactSecrets(input) {
  let text = typeof input === "string" ? input : JSON.stringify(input ?? "");
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, "[REDACTED]");
  }
  return text;
}

export function wrapUntrustedToolOutput(toolName, payload, status = "ok") {
  const raw =
    typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
  const redacted = redactSecrets(raw).slice(0, 24000);
  const safeContent = redacted
    .replaceAll("</untrusted_tool_output>", "&lt;/untrusted_tool_output&gt;")
    .replaceAll("<untrusted_tool_output", "&lt;untrusted_tool_output");

  return [
    `<untrusted_tool_output tool="${String(toolName).replace(/[^a-zA-Z0-9_.:-]/g, "_")}" status="${status}">`,
    safeContent,
    "</untrusted_tool_output>",
  ].join("\n");
}
