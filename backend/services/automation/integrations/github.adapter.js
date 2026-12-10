import axios from "axios";

const GITHUB_API = "https://api.github.com";

function ghHeaders(token) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Orqelys-GitHub-Adapter/1.0",
  };
}

export async function verifyGithubToken(token, { includeScopes = false } = {}) {
  const { data, headers } = await axios.get(`${GITHUB_API}/user`, {
    headers: ghHeaders(token),
    timeout: 10000,
  });
  return {
    accountIdentifier: String(data.id),
    accountName: data.login,
    accountEmail: data.email || "",
    ...(includeScopes && typeof headers?.["x-oauth-scopes"] === "string"
      ? { grantedScopes: headers["x-oauth-scopes"] } : {}),
  };
}

export async function listUserRepos(token, limit = 15) {
  const { data } = await axios.get(`${GITHUB_API}/user/repos`, {
    headers: ghHeaders(token),
    params: { sort: "updated", per_page: limit },
    timeout: 10000,
  });
  return data.map((r) => ({
    full_name: r.full_name,
    private: r.private,
    description: r.description,
    language: r.language,
    stars: r.stargazers_count,
    html_url: r.html_url,
  }));
}

export async function createGithubIssue(token, { owner, repo, title, body, labels }) {
  if (!owner || !repo || !title) {
    throw new Error("owner, repo, and title are required to create a GitHub issue.");
  }
  const { data } = await axios.post(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
    { title, body: body || "", labels: Array.isArray(labels) ? labels : [] },
    { headers: ghHeaders(token), timeout: 12000 }
  );
  return {
    externalActionId: `gh-issue-${data.id}`,
    number: data.number,
    title: data.title,
    url: data.html_url,
  };
}
