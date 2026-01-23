// MCP Server implementation

import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js"
import { loadSpec } from "../loader"
import { logger } from "../logger"
import { DynamicResourceHandler } from "../mcp/resources"
import { DynamicToolHandler } from "../mcp/tools"

export interface MCPServerOptions {
  name?: string
  version?: string
  source: string
  baseUrl?: string
  headers?: Record<string, string>
  timeout?: number
}

export interface DynamicMCPServerOptions {
  name?: string
  version?: string
  dataDir?: string
}

/**
 * Create and run an MCP server from an OpenAPI spec (static mode)
 */
export async function createMCPServer(options: MCPServerOptions): Promise<void> {
  const serverName = options.name ?? "openapi-mcp"
  const serverVersion = options.version ?? "1.0.0"

  logger.info(`Starting ${serverName} v${serverVersion} (static mode)`)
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

/**
 * Create and run a dynamic MCP server that supports runtime API registration
 */
export async function createDynamicMCPServer(options: DynamicMCPServerOptions): Promise<void> {
  const serverName = options.name ?? "openapi-mcp-dynamic"
  const serverVersion = options.version ?? "1.0.0"

  logger.info(`Starting ${serverName} v${serverVersion} (dynamic mode)`)

  // Create handlers
  const toolHandler = new DynamicToolHandler(options.dataDir)
  const resourceHandler = new DynamicResourceHandler(options.dataDir)

  // Get tool definitions
  const dynamicTools = toolHandler.getToolDefinitions()
  logger.info(`Available dynamic tools: ${dynamicTools.map((t) => t.name).join(", ")}`)

  // Create MCP server with tools and resources capabilities
  const server = new Server(
    {
      name: serverName,
      version: serverVersion,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    },
  )

  // Handle list tools request
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    logger.debug("Handling tools/list request")
    return {
      tools: dynamicTools.map((tool) => ({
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

    const result = await toolHandler.handleToolCall(name, (args ?? {}) as Record<string, unknown>)

    return result
  })

  // Handle list resources request
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    logger.debug("Handling resources/list request")
    const resources = await resourceHandler.listResources()
    return { resources }
  })

  // Handle list resource templates request
  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => {
    logger.debug("Handling resourceTemplates/list request")
    const templates = resourceHandler.getResourceTemplates()
    return { resourceTemplates: templates }
  })

  // Handle read resource request
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params
    logger.debug(`Handling resources/read request: ${uri}`)

    const result = await resourceHandler.readResource(uri)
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

  logger.info("Dynamic MCP Server connected via STDIO")
  logger.info("Use register_api tool to add APIs, then search_endpoints to find operations")
}
