// MCP Server implementation

import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { loadSpec } from "../loader"
import { logger } from "../logger"

export interface MCPServerOptions {
  name?: string
  version?: string
  source: string
  baseUrl?: string
  headers?: Record<string, string>
  timeout?: number
}

/**
 * Create and run an MCP server from an OpenAPI spec
 */
export async function createMCPServer(options: MCPServerOptions): Promise<void> {
  const serverName = options.name ?? "openapi-mcp"
  const serverVersion = options.version ?? "1.0.0"

  logger.info(`Starting ${serverName} v${serverVersion}`)
  logger.info(`Loading OpenAPI spec from: ${options.source}`)

  // Load the OpenAPI spec
  const spec = await loadSpec(options.source)

  logger.info(`Loaded spec: ${spec.info?.title ?? "Untitled"} v${spec.info?.version ?? "unknown"}`)

  // Create the adapter
  const { OpenAPIAdapter } = await import("../adapter")
  const adapter = new OpenAPIAdapter(spec, {
    baseUrl: options.baseUrl,
    headers: options.headers,
    timeout: options.timeout,
  })

  const tools = adapter.getToolDefinitions()
  logger.info(`Registered ${tools.length} tools`)

  // Create MCP server
  const server = new Server(
    {
      name: serverName,
      version: serverVersion,
    },
    {
      capabilities: {
        tools: {},
      },
    },
  )

  // Handle list tools request
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    logger.debug("Handling tools/list request")
    return {
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    }
  })

  // Handle call tool request
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params
    logger.debug(`Handling tools/call request: ${name}`)

    const result = await adapter.executeTool(name, (args ?? {}) as Record<string, unknown>)

    return result
  })

  // Handle server errors
  server.onerror = (error) => {
    logger.error("MCP Server error:", error)
  }

  // Handle close
  server.onclose = () => {
    logger.info("MCP Server closed")
  }

  // Connect via STDIO
  const transport = new StdioServerTransport()
  await server.connect(transport)

  logger.info("MCP Server connected via STDIO")
}
