export function githubRepositoryListRequest(prompt, recent = "") {
  const repository = /\b(?:repos|repositories)\b/i;
  const followUp = /^\s*(?:show(?: me)?\s+)?(?:the\s+)?(?:next page|page\s+\d+)\b/i.test(prompt) &&
    /GitHub repositories .*page \d+/i.test(recent);
  if (!followUp && (!repository.test(prompt) ||
      !/\b(?:my|owned|connected|i own|i can access|collaborator|organization)\b/i.test(prompt) ||
      /\b(?:search|compare|analy[sz]e|summari[sz]e|files?|readme|issues?|pull requests?|create|update|delete|calendar|gmail|e-?mail|inbox|telegram|drive)\b/i.test(prompt))) return null;
  const lastPage = [...recent.matchAll(/GitHub repositories .*page (\d+).*$/gim)].at(-1)?.[1];
  const criteria = followUp ? recent : prompt;
  const owned = /\bowned\b|\bi own\b/i.test(criteria);
  const scope = !owned && /\b(?:including|include|and|accessible|i can access)\b/i.test(criteria) &&
      /\b(?:organizations?|collaborators?|accessible|i can access)\b/i.test(criteria) ? "accessible"
    : !owned && /\borganizations?\b/i.test(criteria) ? "organization"
      : !owned && /\bcollaborators?\b/i.test(criteria) ? "collaborator" : "owned";
  const visibility = /\bprivate\b/i.test(criteria) && !/\bpublic\b/i.test(criteria) ? "private"
    : /\bpublic\b/i.test(criteria) && !/\bprivate\b/i.test(criteria) ? "public" : "all";
  const page = Number(prompt.match(/\bpage\s+([1-9]\d*)\b/i)?.[1] || (followUp && lastPage ? Number(lastPage) + 1 : 1));
  const requestedLimit = Number(prompt.match(/\b(?:first|top|limit|page size)\s+([1-9]\d*)\b/i)?.[1] ||
    (followUp ? recent.match(/\bpage size (\d+)\b/i)?.[1] : 0)) || 20;
  return { scope, visibility, page: Number.isSafeInteger(page) ? page : 1, limit: Math.min(requestedLimit, 40) };
}

export function formatGithubRepositoryList(result, limit) {
  if (!Array.isArray(result?.repositories) || typeof result.login !== "string") return "";
  const scope = { owned: "owned by", accessible: "accessible to", collaborator: "with collaborator access for",
    organization: "from organizations for" }[result.scope];
  const visibility = result.visibility === "all" ? "all visibility levels" : result.visibility + " only";
  const total = result.total === null ? "total unavailable" : result.total + " total";
  const heading = "GitHub repositories " + scope + " **" + result.login + "** (" + visibility +
    ", page " + result.page + ", page size " + limit + ", " + total + ").";
  const rows = result.repositories.map(repo => "- [" + repo.name + "](" + repo.url + ") (" + (repo.private ? "private" : "public") + ")");
  if (!rows.length) rows.push("No matching repositories on this page.");
  if (result.nextPage) rows.push("", "Next page: " + result.nextPage + ".");
  if (result.total === null) rows.push("", "The scan reached its limit. Some repositories may be missing.");
  return [heading, "", ...rows].join("\n");
}
