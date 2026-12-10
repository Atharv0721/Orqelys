import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import axios from "axios";
import { z } from "zod";

const GITHUB_API = "https://api.github.com";

const SafeSegment = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9._-]+$/, "Invalid GitHub identifier");

const SafePath = z
  .string()
  .trim()
  .max(500)
  .refine((val) => !val.includes(".."), "Path traversal is not allowed")
  .optional()
  .default("");

const SafeRef = z
  .string()
  .trim()
  .max(120)
  .regex(/^[a-zA-Z0-9._\-/]+$/, "Invalid git ref")
  .optional();

function buildHeaders(token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Orqelys-MCP-GitHub-ReadOnly/1.0",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function githubRequest(path, token, params = {}, timeout = 12000) {
  const response = await axios.get(`${GITHUB_API}${path}`, {
    headers: buildHeaders(token),
    params,
    timeout,
  });
  return response;
}

async function githubGet(path, token, params, timeout) {
  return (await githubRequest(path, token, params, timeout)).data;
}

export async function resolveOwnedRepository(token, repo) {
  if (!token) throw Object.assign(new Error("GitHub connection required."), { status: 401 });
  const repository = SafeSegment.parse(repo);
  if (repository === "." || repository === "..") throw Object.assign(new Error("Invalid repository name."), { status: 400 });
  const account = await githubGet("/user", token, {}, 3000);
  const owner = SafeSegment.parse(account.login);
  const result = await githubGet("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository), token, {}, 3000);
  if (result.owner?.login?.toLowerCase() !== owner.toLowerCase() || result.name?.toLowerCase() !== repository.toLowerCase()) {
    throw Object.assign(new Error("Repository does not match the connected account."), { status: 404 });
  }
  return { owner: result.owner.login, repo: result.name };
}

function asTextResult(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
  };
}

function asErrorResult(error) {
  const status = error.response?.status;
  const msg =
    error.response?.data?.message || error.message || "GitHub API error";
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({ error: true, status, message: msg }),
      },
    ],
  };
}

export function createGithubReadonlyMcpServer(options = {}) {
  const getToken =
    typeof options.getToken === "function"
      ? options.getToken
      : () => process.env.GITHUB_TOKEN || "";

  const server = new McpServer({
    name: "orqelys-github-readonly",
    version: "1.0.0",
  });

  server.registerTool("github_list_my_repos", {
    description: "List owned repos by default. Use collaborator, organization, or accessible only on request. Return a verified page and count.",
    inputSchema: {
      limit: z.number().int().min(1).max(40).optional().default(20),
      scope: z.enum(["owned", "accessible", "collaborator", "organization"]).optional().default("owned"),
      visibility: z.enum(["all", "public", "private"]).optional().default("all"),
      page: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional().default(1),
    },
  }, async ({ limit, scope, visibility, page }) => {
    const token = await getToken();
    if (!token) return { ...asTextResult({ status: 401 }), isError: true };
    try {
      const account = await githubGet("/user", token, {}, 3500);
      const login = SafeSegment.parse(account.login);
      const affiliation = { owned: "owner", accessible: "owner,collaborator,organization_member",
        collaborator: "collaborator", organization: "organization_member" }[scope];
      const repositories = new Map();
      const deadline = Date.now() + 9500;
      let complete = false;
      for (let upstreamPage = 1; upstreamPage <= 10 && Date.now() < deadline; upstreamPage++) {
        const response = await githubRequest("/user/repos", token, {
          affiliation, visibility, sort: "full_name", direction: "asc", per_page: 100, page: upstreamPage,
        }, Math.max(1, deadline - Date.now()));
        for (const repo of response.data) {
          const nameParts = String(repo.full_name || "").split("/");
          if (nameParts.length !== 2 || nameParts.some(part => !SafeSegment.safeParse(part).success || part === "." || part === "..")) continue;
          const [owner, name] = nameParts;
          if (scope === "owned" && (repo.owner?.login || owner).toLowerCase() !== login.toLowerCase()) continue;
          if (scope === "owned" && owner.toLowerCase() !== login.toLowerCase()) continue;
          if (visibility !== "all" && Boolean(repo.private) !== (visibility === "private")) continue;
          repositories.set(repo.full_name.toLowerCase(), {
            name: repo.full_name, url: "https://github.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(name),
            private: Boolean(repo.private), description: repo.description?.slice(0, 140),
          });
        }
        if (!/;\s*rel="next"/.test(response.headers?.link || "")) {
          complete = true;
          break;
        }
      }
      const start = (page - 1) * limit;
      return asTextResult({
        login, scope, visibility, page,
        total: complete ? repositories.size : null,
        nextPage: repositories.size > start + limit ? page + 1 : null,
        repositories: [...repositories.values()].slice(start, start + limit),
      });
    } catch (error) {
      return asErrorResult(error);
    }
  });

  server.registerTool(
    "github_get_repo",
    {
      description:
        "Read-only: Get metadata, stars, language, default branch, and description of a GitHub repository.",
      inputSchema: {
        owner: SafeSegment,
        repo: SafeSegment,
      },
    },
    async ({ owner, repo }) => {
      try {
        const data = await githubGet(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
          await getToken()
        );
        return asTextResult({
          full_name: data.full_name,
          description: data.description,
          private: data.private,
          default_branch: data.default_branch,
          language: data.language,
          stars: data.stargazers_count,
          forks: data.forks_count,
          open_issues_count: data.open_issues_count,
          topics: data.topics,
          license: data.license?.spdx_id || null,
          updated_at: data.updated_at,
          html_url: data.html_url,
        });
      } catch (error) {
        return asErrorResult(error);
      }
    }
  );

  server.registerTool(
    "github_list_files",
    {
      description:
        "Read-only: List files and directories inside a GitHub repository path.",
      inputSchema: {
        owner: SafeSegment,
        repo: SafeSegment,
        path: SafePath,
        ref: SafeRef,
      },
    },
    async ({ owner, repo, path, ref }) => {
      try {
        const cleanPath = (path || "").replace(/^\/+|\/+$/g, "");
        const encodedPath = cleanPath
          .split("/")
          .filter(Boolean)
          .map(encodeURIComponent)
          .join("/");
        const endpoint = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
        const data = await githubGet(
          endpoint,
          await getToken(),
          ref ? { ref } : {}
        );
        const entries = Array.isArray(data) ? data : [data];
        return asTextResult(
          entries.slice(0, 100).map((item) => ({
            name: item.name,
            path: item.path,
            type: item.type,
            size: item.size,
          }))
        );
      } catch (error) {
        return asErrorResult(error);
      }
    }
  );

  server.registerTool(
    "github_read_file",
    {
      description:
        "Read-only: Read the UTF-8 contents of a file in a GitHub repository (truncated to 24KB).",
      inputSchema: {
        owner: SafeSegment,
        repo: SafeSegment,
        path: SafePath.refine((v) => v.length > 0, "File path is required"),
        ref: SafeRef,
      },
    },
    async ({ owner, repo, path, ref }) => {
      try {
        const cleanPath = path.replace(/^\/+/, "");
        const encodedPath = cleanPath
          .split("/")
          .filter(Boolean)
          .map(encodeURIComponent)
          .join("/");
        const data = await githubGet(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`,
          await getToken(),
          ref ? { ref } : {}
        );
        if (Array.isArray(data)) {
          return asErrorResult(
            new Error("Target path is a directory, not a file.")
          );
        }
        const decoded =
          data.encoding === "base64" && data.content
            ? Buffer.from(data.content, "base64").toString("utf8")
            : "";
        return asTextResult({
          path: data.path,
          size: data.size,
          sha: data.sha,
          truncated: decoded.length > 24000,
          content: decoded.slice(0, 24000),
        });
      } catch (error) {
        return asErrorResult(error);
      }
    }
  );

  server.registerTool(
    "github_list_issues",
    {
      description:
        "Read-only: List issues (excluding pull requests) in a GitHub repository.",
      inputSchema: {
        owner: SafeSegment,
        repo: SafeSegment,
        state: z.enum(["open", "closed", "all"]).optional().default("open"),
        limit: z.number().int().min(1).max(30).optional().default(10),
      },
    },
    async ({ owner, repo, state, limit }) => {
      try {
        const data = await githubGet(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
          await getToken(),
          { state, per_page: Math.min(limit * 2, 50) }
        );
        const issuesOnly = data
          .filter((item) => !item.pull_request)
          .slice(0, limit)
          .map((item) => ({
            number: item.number,
            title: item.title,
            state: item.state,
            author: item.user?.login,
            labels: (item.labels || []).map((l) => l.name),
            created_at: item.created_at,
            updated_at: item.updated_at,
            html_url: item.html_url,
          }));
        return asTextResult(issuesOnly);
      } catch (error) {
        return asErrorResult(error);
      }
    }
  );

  server.registerTool(
    "github_list_pull_requests",
    {
      description: "Read-only: List pull requests in a GitHub repository.",
      inputSchema: {
        owner: SafeSegment,
        repo: SafeSegment,
        state: z.enum(["open", "closed", "all"]).optional().default("open"),
        limit: z.number().int().min(1).max(30).optional().default(10),
      },
    },
    async ({ owner, repo, state, limit }) => {
      try {
        const data = await githubGet(
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
          await getToken(),
          { state, per_page: limit }
        );
        return asTextResult(
          data.slice(0, limit).map((pr) => ({
            number: pr.number,
            title: pr.title,
            state: pr.state,
            draft: pr.draft,
            author: pr.user?.login,
            head: pr.head?.ref,
            base: pr.base?.ref,
            created_at: pr.created_at,
            html_url: pr.html_url,
          }))
        );
      } catch (error) {
        return asErrorResult(error);
      }
    }
  );

  server.registerTool(
    "github_search_repos",
    {
      description: "Read-only: Search public GitHub repositories by query.",
      inputSchema: {
        query: z.string().trim().min(1).max(200),
        limit: z.number().int().min(1).max(15).optional().default(5),
      },
    },
    async ({ query, limit }) => {
      try {
        const data = await githubGet(
          "/search/repositories",
          await getToken(),
          { q: query, per_page: limit }
        );
        return asTextResult(
          (data.items || []).slice(0, limit).map((r) => ({
            full_name: r.full_name,
            description: r.description,
            stars: r.stargazers_count,
            language: r.language,
            html_url: r.html_url,
          }))
        );
      } catch (error) {
        return asErrorResult(error);
      }
    }
  );

  return server;
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv.includes("--stdio")
) {
  const server = createGithubReadonlyMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
