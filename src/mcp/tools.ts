/**
 * MCP Tools for Dynamic API Operations
 *
 * Provides MCP tool definitions and handlers for:
 * - register_api: Register a new OpenAPI spec
 * - unregister_api: Remove a registered API
 * - list_apis: List all registered APIs
 * - search_endpoints: Semantic search for endpoints
 * - get_endpoint: Get detailed endpoint information
 * - expand_dependencies: Get endpoint with dependencies
 * - execute_endpoint: Execute a single API call
 * - execute_workflow: Execute a multi-step workflow
 * - set_auth: Configure authentication for an API
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js"
import { AuthHandler } from "../execution/auth-handler"
import { HttpExecutor } from "../execution/http-executor"
import { SchemaFormatter } from "../execution/schema-formatter"
import { WorkflowExecutor } from "../execution/workflow-executor"
import { LocalEmbedder } from "../ingestion/embedder"
import { DependencyGraphBuilder } from "../ingestion/graph-builder"
import { EnhancedParser } from "../ingestion/parser"
import { loadSpec } from "../loader"
import { logger } from "../logger"
import { GraphExpander } from "../retrieval/graph-expander"
import { Reranker } from "../retrieval/reranker"
import { VectorSearch } from "../retrieval/vector-search"
import { GraphStore } from "../stores/graph-store"
import { SpecStore } from "../stores/spec-store"
import { VectorStore } from "../stores/vector-store"
import type { AuthConfig, SearchResult, WorkflowStep } from "../types"

/**
 * Dynamic API Tool Handler
 * Manages all dynamic API operations through MCP tools
 */
export class DynamicToolHandler {
  private specStore: SpecStore
  private graphStore: GraphStore
  private vectorStore: VectorStore
  private embedder: LocalEmbedder
  private vectorSearch: VectorSearch
  private graphExpander: GraphExpander
  private reranker: Reranker
  private schemaFormatter: SchemaFormatter
  private authHandler: AuthHandler
  private httpExecutor: HttpExecutor
  private workflowExecutor: WorkflowExecutor
  private initialized: boolean = false

  constructor(dataDir?: string) {
    this.specStore = new SpecStore(dataDir)
    this.graphStore = new GraphStore(dataDir)
    this.vectorStore = new VectorStore(dataDir)
    this.embedder = new LocalEmbedder()
    this.vectorSearch = new VectorSearch(this.vectorStore, this.embedder)
    this.graphExpander = new GraphExpander(this.graphStore)
    this.reranker = new Reranker()
    this.schemaFormatter = new SchemaFormatter()
    this.authHandler = new AuthHandler()
    this.httpExecutor = new HttpExecutor(this.authHandler)
    this.workflowExecutor = new WorkflowExecutor(this.httpExecutor, this.specStore, this.graphStore)
  }

  /**
   * Initialize the embedder (lazy load to avoid blocking startup)
   */
  async initialize(): Promise<void> {
    if (!this.initialized) {
      await this.embedder.initialize()
      this.initialized = true
    }
  }

  /**
   * Get all tool definitions
   */
  getToolDefinitions(): Tool[] {
    return [
      {
        name: "register_api",
        description:
          "Register a new OpenAPI specification. The API will be parsed, indexed, and made searchable. Use this before calling search_endpoints or execute_endpoint for this API.",
        inputSchema: {
          type: "object" as const,
          properties: {
            source: {
              type: "string",
              description: "Path or URL to the OpenAPI spec file (JSON, YAML, or TOML format)",
            },
            name: {
              type: "string",
              description:
                "Optional friendly name for the API. If not provided, will use the title from the spec.",
            },
            baseUrl: {
              type: "string",
              description:
                "Optional base URL override for API requests. If not provided, uses the first server URL from the spec.",
            },
          },
          required: ["source"],
        },
      },
      {
        name: "unregister_api",
        description:
          "Remove a registered API and all its indexed data. Use this to clean up APIs that are no longer needed.",
        inputSchema: {
          type: "object" as const,
          properties: {
            apiId: {
              type: "string",
              description: "The API ID to unregister",
            },
          },
          required: ["apiId"],
        },
      },
      {
        name: "list_apis",
        description:
          "List all registered APIs with their metadata. Shows API names, versions, endpoint counts, and registration dates.",
        inputSchema: {
          type: "object" as const,
          properties: {},
          required: [],
        },
      },
      {
        name: "search_endpoints",
        description:
          "Search for API endpoints using natural language. Returns semantically relevant endpoints ranked by relevance. Example queries: 'get user by id', 'create new order', 'list all products'.",
        inputSchema: {
          type: "object" as const,
          properties: {
            query: {
              type: "string",
              description: "Natural language search query describing what you want to do",
            },
            apiIds: {
              type: "array",
              items: { type: "string" },
              description:
                "Optional list of API IDs to search within. If not provided, searches all registered APIs.",
            },
            topK: {
              type: "number",
              description: "Maximum number of results to return (default: 10)",
            },
            threshold: {
              type: "number",
              description: "Minimum similarity score threshold 0-1 (default: 0.3)",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "get_endpoint",
        description:
          "Get detailed information about a specific endpoint including its parameters, request body schema, and response schema.",
        inputSchema: {
          type: "object" as const,
          properties: {
            apiId: {
              type: "string",
              description: "The API ID containing the endpoint",
            },
            endpointId: {
              type: "string",
              description: "The endpoint ID (format: METHOD_path, e.g., GET_/users/{id})",
            },
          },
          required: ["apiId", "endpointId"],
        },
      },
      {
        name: "expand_dependencies",
        description:
          "Get an endpoint along with its required dependency endpoints. Use this to understand what other endpoints need to be called before calling a target endpoint. For example, to call GET /pets/{petId}, you may first need to call GET /pets to get the petId.",
        inputSchema: {
          type: "object" as const,
          properties: {
            apiId: {
              type: "string",
              description: "The API ID containing the endpoint",
            },
            endpointId: {
              type: "string",
              description: "The endpoint ID to expand dependencies for",
            },
            maxDepth: {
              type: "number",
              description: "Maximum depth to expand dependencies (default: 3)",
            },
            minConfidence: {
              type: "number",
              description: "Minimum confidence score for dependencies 0-1 (default: 0.5)",
            },
          },
          required: ["apiId", "endpointId"],
        },
      },
      {
        name: "execute_endpoint",
        description:
          "Execute a single API endpoint. Make sure to set authentication first using set_auth if the API requires it.",
        inputSchema: {
          type: "object" as const,
          properties: {
            apiId: {
              type: "string",
              description: "The API ID containing the endpoint",
            },
            endpointId: {
              type: "string",
              description: "The endpoint ID to execute",
            },
            params: {
              type: "object",
              description: "Parameters for the request (path params, query params, body, headers)",
              properties: {
                path: {
                  type: "object",
                  description: "Path parameters",
                },
                query: {
                  type: "object",
                  description: "Query parameters",
                },
                body: {
                  type: "object",
                  description: "Request body",
                },
                headers: {
                  type: "object",
                  description: "Additional headers",
                },
              },
            },
            timeout: {
              type: "number",
              description: "Request timeout in milliseconds (default: 30000)",
            },
          },
          required: ["apiId", "endpointId"],
        },
      },
      {
        name: "execute_workflow",
        description:
          "Execute a multi-step API workflow. Endpoints are executed in order, with outputs from earlier steps available as inputs to later steps. Use expand_dependencies first to determine the correct execution order.",
        inputSchema: {
          type: "object" as const,
          properties: {
            name: {
              type: "string",
              description: "Name for this workflow execution",
            },
            apiId: {
              type: "string",
              description: "The API ID for all endpoints in the workflow",
            },
            steps: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  endpointId: {
                    type: "string",
                    description: "Endpoint ID for this step",
                  },
                  params: {
                    type: "object",
                    description:
                      "Parameters for this step. Use $stepN.field to reference output from step N (0-indexed)",
                  },
                },
                required: ["endpointId"],
              },
              description: "Array of workflow steps to execute in order",
            },
          },
          required: ["name", "apiId", "steps"],
        },
      },
      {
        name: "set_auth",
        description:
          "Configure authentication for an API. Supports API key, bearer token, basic auth, and OAuth2.",
        inputSchema: {
          type: "object" as const,
          properties: {
            apiId: {
              type: "string",
              description: "The API ID to configure authentication for",
            },
            authType: {
              type: "string",
              enum: ["api_key", "bearer", "basic", "oauth2"],
              description: "The type of authentication",
            },
            config: {
              type: "object",
              description:
                "Authentication configuration. For api_key: {key, header?, location?}. For bearer: {token}. For basic: {username, password}. For oauth2: {accessToken, refreshToken?, tokenUrl?}",
            },
          },
          required: ["apiId", "authType", "config"],
        },
      },
    ]
  }

  /**
   * Handle a tool call
   */
  async handleToolCall(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{
    content: Array<{ type: string; text: string }>
    isError?: boolean
  }> {
    try {
      await this.initialize()

      switch (name) {
        case "register_api":
          return await this.handleRegisterApi(args)
        case "unregister_api":
          return await this.handleUnregisterApi(args)
        case "list_apis":
          return await this.handleListApis()
        case "search_endpoints":
          return await this.handleSearchEndpoints(args)
        case "get_endpoint":
          return await this.handleGetEndpoint(args)
        case "expand_dependencies":
          return await this.handleExpandDependencies(args)
        case "execute_endpoint":
          return await this.handleExecuteEndpoint(args)
        case "execute_workflow":
          return await this.handleExecuteWorkflow(args)
        case "set_auth":
          return await this.handleSetAuth(args)
        default:
          return {
            content: [{ type: "text", text: `Unknown tool: ${name}` }],
            isError: true,
          }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.error(`Tool ${name} failed:`, error)
      return {
        content: [{ type: "text", text: `Error: ${message}` }],
        isError: true,
      }
    }
  }

  /**
   * Register a new API
   */
  private async handleRegisterApi(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const source = args.source as string
    const name = args.name as string | undefined
    const baseUrl = args.baseUrl as string | undefined

    logger.info(`Registering API from: ${source}`)

    // Load and parse the spec
    const rawSpec = await loadSpec(source)
    const parser = new EnhancedParser()
    const parsed = parser.parse(rawSpec)

    // Use provided name or extract from spec
    const apiId = name ?? parsed.apiId
    const finalBaseUrl = baseUrl ?? parsed.baseUrl

    // Store the spec
    const metadata = await this.specStore.storeSpec(
      rawSpec,
      apiId,
      parsed.endpoints,
      source,
      baseUrl,
    )

    // Build dependency graph
    const graphBuilder = new DependencyGraphBuilder()
    const graph = graphBuilder.build(apiId, parsed.endpoints)
    await this.graphStore.storeGraph(apiId, graph)

    // Create embeddings
    logger.info(`Creating embeddings for ${parsed.endpoints.length} endpoints`)
    const embeddings = await this.embedder.embedEndpoints(apiId, parsed.endpoints)
    await this.vectorStore.storeEmbeddings(apiId, embeddings)

    const result = {
      apiId,
      title: metadata.title,
      version: metadata.version,
      baseUrl: finalBaseUrl,
      endpointCount: parsed.endpoints.length,
      dependencyCount: graph.edges.length,
      message: `Successfully registered API "${apiId}" with ${parsed.endpoints.length} endpoints`,
    }

    logger.info(result.message)

    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    }
  }

  /**
   * Unregister an API
   */
  private async handleUnregisterApi(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const apiId = args.apiId as string

    const specDeleted = await this.specStore.deleteApi(apiId)
    const graphDeleted = await this.graphStore.deleteGraph(apiId)
    const vectorsDeleted = await this.vectorStore.deleteEmbeddings(apiId)
    this.authHandler.removeAuth(apiId)

    if (!specDeleted && !graphDeleted && !vectorsDeleted) {
      return {
        content: [{ type: "text", text: `API "${apiId}" not found` }],
      }
    }

    return {
      content: [
        {
          type: "text",
          text: `Successfully unregistered API "${apiId}"`,
        },
      ],
    }
  }

  /**
   * List all registered APIs
   */
  private async handleListApis(): Promise<{
    content: Array<{ type: string; text: string }>
  }> {
    const apis = await this.specStore.listApis()

    if (apis.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: "No APIs registered. Use register_api to add an API.",
          },
        ],
      }
    }

    const result = apis.map((api) => ({
      apiId: api.apiId,
      title: api.title,
      version: api.version,
      endpointCount: api.endpointCount,
      registeredAt: api.registeredAt,
      sourceUrl: api.sourceUrl,
    }))

    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    }
  }

  /**
   * Search for endpoints
   */
  private async handleSearchEndpoints(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const query = args.query as string
    const apiIds = args.apiIds as string[] | undefined
    const topK = (args.topK as number) ?? 10
    const threshold = (args.threshold as number) ?? 0.3

    // Perform semantic search
    let results: SearchResult[]
    if (apiIds && apiIds.length > 0) {
      results = await this.vectorSearch.search(query, topK * 2, threshold)
      results = results.filter((r) => apiIds.includes(r.apiId))
    } else {
      results = await this.vectorSearch.search(query, topK * 2, threshold)
    }

    // Rerank results
    results = this.reranker.rerank(query, results, topK)

    if (results.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: `No endpoints found matching "${query}". Try a different search query or register more APIs.`,
          },
        ],
      }
    }

    // Format results for display
    const formattedResults = results.map((r) => ({
      apiId: r.apiId,
      endpointId: r.endpoint.endpointId,
      method: r.endpoint.method,
      path: r.endpoint.path,
      summary: r.endpoint.summary,
      score: Math.round(r.score * 100) / 100,
    }))

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(formattedResults, null, 2),
        },
      ],
    }
  }

  /**
   * Get endpoint details
   */
  private async handleGetEndpoint(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const apiId = args.apiId as string
    const endpointId = args.endpointId as string

    const endpoint = await this.specStore.getEndpoint(apiId, endpointId)
    if (!endpoint) {
      return {
        content: [
          {
            type: "text",
            text: `Endpoint "${endpointId}" not found in API "${apiId}"`,
          },
        ],
      }
    }

    const formatted = this.schemaFormatter.formatEndpoint(endpoint)
    const markdown = this.schemaFormatter.toMarkdown(formatted)

    return {
      content: [{ type: "text", text: markdown }],
    }
  }

  /**
   * Expand endpoint dependencies
   */
  private async handleExpandDependencies(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const apiId = args.apiId as string
    const endpointId = args.endpointId as string
    const maxDepth = (args.maxDepth as number) ?? 3
    const minConfidence = (args.minConfidence as number) ?? 0.5

    // Get the endpoint
    const endpoint = await this.specStore.getEndpoint(apiId, endpointId)
    if (!endpoint) {
      return {
        content: [
          {
            type: "text",
            text: `Endpoint "${endpointId}" not found in API "${apiId}"`,
          },
        ],
      }
    }

    // Expand dependencies
    const expansion = await this.graphExpander.expand(apiId, [endpointId], {
      maxDepth,
      minConfidence,
    })

    // Get endpoint details for each in the expansion
    const steps: Array<{
      order: number
      endpointId: string
      method: string
      path: string
      summary?: string
      isDependency: boolean
    }> = []

    for (const id of expansion.executionOrder) {
      const ep = await this.specStore.getEndpoint(apiId, id)
      if (ep) {
        steps.push({
          order: steps.length + 1,
          endpointId: id,
          method: ep.method,
          path: ep.path,
          summary: ep.summary,
          isDependency: id !== endpointId,
        })
      }
    }

    const result = {
      target: endpointId,
      totalSteps: steps.length,
      executionOrder: steps,
      dependencies: expansion.expandedIds.filter((id) => id !== endpointId),
    }

    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    }
  }

  /**
   * Execute a single endpoint
   */
  private async handleExecuteEndpoint(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const apiId = args.apiId as string
    const endpointId = args.endpointId as string
    const params = (args.params as Record<string, unknown>) ?? {}
    const timeout = args.timeout as number | undefined

    // Get endpoint and metadata
    const endpoint = await this.specStore.getEndpoint(apiId, endpointId)
    if (!endpoint) {
      return {
        content: [
          {
            type: "text",
            text: `Endpoint "${endpointId}" not found in API "${apiId}"`,
          },
        ],
      }
    }

    const metadata = await this.specStore.getMetadata(apiId)
    if (!metadata) {
      return {
        content: [
          {
            type: "text",
            text: `API "${apiId}" not found`,
          },
        ],
      }
    }

    // Execute the request
    const result = await this.httpExecutor.execute(
      apiId,
      endpoint,
      metadata.baseUrl,
      {
        pathParams: params.path as Record<string, string> | undefined,
        queryParams: params.query as Record<string, string> | undefined,
        body: params.body,
        headers: params.headers as Record<string, string> | undefined,
      },
      timeout,
    )

    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    }
  }

  /**
   * Execute a workflow
   */
  private async handleExecuteWorkflow(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const name = args.name as string
    const apiId = args.apiId as string
    const stepsInput = args.steps as Array<{
      endpointId: string
      params?: Record<string, unknown>
    }>

    // Build workflow steps
    const steps: WorkflowStep[] = stepsInput.map((step, index) => ({
      stepId: `step-${index}`,
      endpointId: step.endpointId,
      inputParams: step.params ?? {},
    }))

    // Create and execute workflow
    const workflow = this.workflowExecutor.createWorkflow(
      name,
      steps.map((s) => s.endpointId),
      apiId,
      steps.reduce(
        (acc, s) => {
          acc[s.stepId] = s.inputParams
          return acc
        },
        {} as Record<string, Record<string, unknown>>,
      ),
    )

    const result = await this.workflowExecutor.execute(workflow)

    // Format the result
    const formattedResult = {
      workflowId: result.workflowId,
      name: result.name,
      success: result.success,
      stepsCompleted: result.stepResults.filter((s) => s.success).length,
      totalSteps: result.stepResults.length,
      startedAt: result.startedAt,
      completedAt: result.completedAt,
      durationMs: new Date(result.completedAt).getTime() - new Date(result.startedAt).getTime(),
      stepResults: result.stepResults.map((s) => ({
        stepId: s.stepId,
        endpointId: s.endpointId,
        success: s.success,
        status: s.result?.status,
        error: s.error,
        // Include response data if successful
        data: s.success ? s.result?.data : undefined,
      })),
      error: result.error,
    }

    return {
      content: [{ type: "text", text: JSON.stringify(formattedResult, null, 2) }],
    }
  }

  /**
   * Set authentication for an API
   */
  private async handleSetAuth(
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: string; text: string }> }> {
    const apiId = args.apiId as string
    const authType = args.authType as string
    const config = args.config as Record<string, unknown>

    // Validate the API exists
    const hasApi = await this.specStore.hasApi(apiId)
    if (!hasApi) {
      return {
        content: [
          {
            type: "text",
            text: `API "${apiId}" not found. Register it first using register_api.`,
          },
        ],
      }
    }

    // Build auth config based on type
    let authConfig: AuthConfig
    switch (authType) {
      case "api_key":
        authConfig = {
          type: "api_key",
          key: config.key as string,
          header: (config.header as string) ?? "X-API-Key",
          location: (config.location as "header" | "query") ?? "header",
        }
        break
      case "bearer":
        authConfig = {
          type: "bearer",
          token: config.token as string,
        }
        break
      case "basic":
        authConfig = {
          type: "basic",
          username: config.username as string,
          password: config.password as string,
        }
        break
      case "oauth2":
        authConfig = {
          type: "oauth2",
          accessToken: config.accessToken as string,
          refreshToken: config.refreshToken as string | undefined,
          tokenUrl: config.tokenUrl as string | undefined,
        }
        break
      default:
        return {
          content: [
            {
              type: "text",
              text: `Unknown auth type: ${authType}. Supported types: api_key, bearer, basic, oauth2`,
            },
          ],
        }
    }

    this.authHandler.registerAuth(apiId, authConfig)

    return {
      content: [
        {
          type: "text",
          text: `Successfully configured ${authType} authentication for API "${apiId}"`,
        },
      ],
    }
  }

  /**
   * Get the list of tool names this handler supports
   */
  getToolNames(): string[] {
    return this.getToolDefinitions().map((t) => t.name)
  }

  /**
   * Check if this handler supports a tool
   */
  supportsTool(name: string): boolean {
    return this.getToolNames().includes(name)
  }
}

// Export singleton instance for convenience
let _defaultHandler: DynamicToolHandler | null = null

export function getDynamicToolHandler(dataDir?: string): DynamicToolHandler {
  if (!_defaultHandler) {
    _defaultHandler = new DynamicToolHandler(dataDir)
  }
  return _defaultHandler
}

export function resetDynamicToolHandler(): void {
  _defaultHandler = null
}
