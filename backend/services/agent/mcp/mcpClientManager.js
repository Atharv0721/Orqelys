import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { loadMcpTools } from "@langchain/mcp-adapters";
import { createGithubReadonlyMcpServer } from "./githubReadonlyServer.js";
import { createConnectedAppsServer } from "./connectedAppsServer.js";
import { validateExternalUrl } from "../security/urlGuard.js";
import { redactSecrets } from "../security/untrustedData.js";

const DEFAULT_CONNECT_TIMEOUT_MS = 10000;
const DEFAULT_EXEC_TIMEOUT_MS = 15000;

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

export class McpClientManager {
  constructor() {
    this.registry = new Map();
    this.registerDefaultServers();
  }

  registerDefaultServers() {
    this.registry.set("connected-apps", {
      id: "connected-apps",
      transport: "in-memory",
      readOnly: true,
      description: "Connected account reads and approval staging",
      createServer: createConnectedAppsServer,
    });
    this.registry.set("github-readonly", {
      id: "github-readonly",
      transport: "in-memory",
      readOnly: true,
      description: "Official Orqelys read-only GitHub MCP server",
      createServer: (userContext = {}) =>
        createGithubReadonlyMcpServer({
          getToken: () =>
            userContext?.tokens?.github || "",
        }),
    });
  }

  registerExternalServer(config) {
    if (!config?.id || !config?.transport) {
      throw new Error("MCP server registration requires id and transport.");
    }
    this.registry.set(config.id, {
      readOnly: config.readOnly !== false,
      timeoutMs: config.timeoutMs || DEFAULT_EXEC_TIMEOUT_MS,
      ...config,
    });
  }

  listConfiguredServers() {
    return Array.from(this.registry.values()).map((srv) => ({
      id: srv.id,
      transport: srv.transport,
      readOnly: srv.readOnly,
      description: srv.description || "",
    }));
  }

  async openConnection(serverId, userContext = {}) {
    const config = this.registry.get(serverId);
    if (!config) {
      throw new Error(`Unknown MCP server: ${serverId}`);
    }

    if (config.authorizedUsers && !config.authorizedUsers.includes(userContext.userId)) {
      throw new Error(`User is not authorized to access MCP server: ${serverId}`);
    }

    const client = new Client(
      { name: "orqelys-mcp-client", version: "1.0.0" },
      { capabilities: {} }
    );

    let serverInstance = null;
    let transport;

    if (config.transport === "in-memory") {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      serverInstance = config.createServer(userContext);
      await withTimeout(
        serverInstance.connect(serverTransport),
        DEFAULT_CONNECT_TIMEOUT_MS,
        `MCP server(${serverId}) connect`
      );
      transport = clientTransport;
    } else if (config.transport === "streamable-http") {
      const url = await validateExternalUrl(config.url, {
        allowHttp: process.env.MCP_ALLOW_HTTP === "true",
      });
      transport = new StreamableHTTPClientTransport(url, {
        requestInit: config.headers ? { headers: config.headers } : undefined,
      });
    } else if (config.transport === "sse") {
      const url = await validateExternalUrl(config.url, {
        allowHttp: process.env.MCP_ALLOW_HTTP === "true",
      });
      transport = new SSEClientTransport(url);
    } else if (config.transport === "stdio") {
      const allowedCmds = (process.env.MCP_ALLOWED_STDIO_COMMANDS || "node")
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (!allowedCmds.includes(config.command)) {
        throw new Error(`Disallowed stdio MCP command: ${config.command}`);
      }
      transport = new StdioClientTransport({
        command: config.command,
        args: config.args || [],
        env: config.env,
      });
    } else {
      throw new Error(`Unsupported MCP transport: ${config.transport}`);
    }

    await withTimeout(
      client.connect(transport),
      DEFAULT_CONNECT_TIMEOUT_MS,
      `MCP client(${serverId}) connect`
    );

    const close = async () => {
      try {
        await client.close();
      } catch {
        // ignore close errors
      }
      if (serverInstance) {
        try {
          await serverInstance.close();
        } catch {
          // ignore close errors
        }
      }
    };

    return { client, config, close };
  }

  async discoverTools(serverId, userContext = {}) {
    const conn = await this.openConnection(serverId, userContext);
    try {
      const result = await withTimeout(
        conn.client.listTools(),
        DEFAULT_CONNECT_TIMEOUT_MS,
        `MCP listTools(${serverId})`
      );
      return (result.tools || []).map((tool) => ({
        serverId,
        name: tool.name,
        description: tool.description || "",
        inputSchema: tool.inputSchema || {},
        readOnly: conn.config.readOnly !== false,
      }));
    } finally {
      await conn.close();
    }
  }

  async loadLangChainTools(serverId, userContext = {}) {
    const conn = await this.openConnection(serverId, userContext);
    const tools = await loadMcpTools(serverId, conn.client, {
      throwOnLoadError: true,
      prefixToolNameWithServerName: false,
    });
    return {
      tools,
      close: conn.close,
    };
  }

  async executeTool(serverId, toolName, args = {}, userContext = {}) {
    if (!userContext?.userId) {
      throw new Error("Authenticated userId is required to execute MCP tools.");
    }
    const conn = await this.openConnection(serverId, userContext);
    try {
      const discovered = await withTimeout(
        conn.client.listTools(),
        DEFAULT_CONNECT_TIMEOUT_MS,
        `MCP listTools(${serverId})`
      );
      const target = (discovered.tools || []).find((t) => t.name === toolName);
      if (!target) {
        throw new Error(`Tool "${toolName}" not found on MCP server "${serverId}".`);
      }

      if (conn.config.readOnly && /^(create|update|delete|write|send|publish|post|remove)_/i.test(toolName)) {
        throw new Error(`Tool "${toolName}" is blocked on read-only MCP server "${serverId}".`);
      }

      const timeoutMs = conn.config.timeoutMs || DEFAULT_EXEC_TIMEOUT_MS;
      const result = await withTimeout(
        conn.client.callTool({ name: toolName, arguments: args }),
        timeoutMs,
        `MCP callTool(${serverId}:${toolName})`
      );

      const textOutput = (result.content || [])
        .map((c) => (c.type === "text" ? c.text : JSON.stringify(c)))
        .join("\n");

      return {
        isError: Boolean(result.isError),
        output: redactSecrets(textOutput),
        rawContent: result.content,
      };
    } finally {
      await conn.close();
    }
  }
}

export const mcpClientManager = new McpClientManager();
