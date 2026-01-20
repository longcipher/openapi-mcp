// OpenAPI to MCP adapter

import { HTTPError, ToolExecutionError } from "../errors"
import type {
  OpenAPISpec,
  Operation,
  Parameter,
  PathItem,
  RequestBody,
  SchemaObject,
} from "../loader/types"
import { logger } from "../logger"
import type {
  AdapterOptions,
  JSONSchema,
  JSONSchemaProperty,
  MCPTool,
  MCPToolResult,
  ToolOperation,
  ToolParameter,
  ToolRequestBody,
} from "./types"

const HTTP_METHODS = ["get", "post", "put", "delete", "patch", "options", "head"] as const

/**
 * OpenAPI to MCP Adapter
 */
export class OpenAPIAdapter {
  private operations: Map<string, ToolOperation> = new Map()
  private baseUrl: string
  private headers: Record<string, string>
  private timeout: number

  constructor(
    private spec: OpenAPISpec,
    private options?: AdapterOptions,
  ) {
    this.baseUrl = this.resolveBaseUrl()
    this.headers = options?.headers ?? {}
    this.timeout = options?.timeout ?? 30000
    this.parseOperations()
  }

  /**
   * Resolve the base URL from options or spec
   */
  private resolveBaseUrl(): string {
    if (this.options?.baseUrl) {
      return this.options.baseUrl.replace(/\/$/, "")
    }

    if (this.spec.servers && this.spec.servers.length > 0) {
      return this.spec.servers[0].url.replace(/\/$/, "")
    }

    return ""
  }

  /**
   * Parse all operations from the OpenAPI spec
   */
  private parseOperations(): void {
    for (const [path, pathItem] of Object.entries(this.spec.paths)) {
      for (const method of HTTP_METHODS) {
        const operation = pathItem[method as keyof PathItem] as Operation | undefined
        if (operation) {
          const toolName = this.generateToolName(operation, method, path)
          const toolOp = this.parseOperation(operation, method, path, pathItem)
          this.operations.set(toolName, toolOp)
          logger.debug(`Discovered operation: ${toolName} (${method.toUpperCase()} ${path})`)
        }
      }
    }
  }

  /**
   * Generate a tool name from operation
   */
  private generateToolName(operation: Operation, method: string, path: string): string {
    if (operation.operationId) {
      return this.toSnakeCase(operation.operationId).substring(0, 60)
    }

    // Generate from method and path
    const pathParts = path
      .split("/")
      .filter((p) => p && !p.startsWith("{"))
      .join("_")

    const name = `${method}_${pathParts}`.substring(0, 60)
    return this.toSnakeCase(name)
  }

  /**
   * Convert to snake_case
   */
  private toSnakeCase(str: string): string {
    return str
      .replace(/([A-Z])/g, "_$1")
      .replace(/[-\s]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_/, "")
      .toLowerCase()
  }

  /**
   * Parse a single operation
   */
  private parseOperation(
    operation: Operation,
    method: string,
    path: string,
    pathItem: PathItem,
  ): ToolOperation {
    const parameters = this.parseParameters(operation, pathItem)
    const requestBody = this.parseRequestBody(operation.requestBody)

    return {
      name: this.generateToolName(operation, method, path),
      method: method.toUpperCase(),
      path,
      description: operation.summary || operation.description || `${method.toUpperCase()} ${path}`,
      parameters,
      requestBody,
    }
  }

  /**
   * Parse operation parameters
   */
  private parseParameters(operation: Operation, pathItem: PathItem): ToolParameter[] {
    const params: ToolParameter[] = []

    // Path-level parameters
    if (pathItem.parameters) {
      for (const param of pathItem.parameters) {
        params.push(this.convertParameter(param))
      }
    }

    // Operation-level parameters (override path-level)
    if (operation.parameters) {
      for (const param of operation.parameters) {
        const existing = params.findIndex((p) => p.name === param.name && p.in === param.in)
        if (existing >= 0) {
          params[existing] = this.convertParameter(param)
        } else {
          params.push(this.convertParameter(param))
        }
      }
    }

    return params
  }

  /**
   * Convert OpenAPI parameter to tool parameter
   */
  private convertParameter(param: Parameter): ToolParameter {
    return {
      name: param.name,
      in: param.in,
      description: param.description,
      required: param.required ?? false,
      schema: this.convertSchema(param.schema),
    }
  }

  /**
   * Parse request body
   */
  private parseRequestBody(requestBody?: RequestBody): ToolRequestBody | undefined {
    if (!requestBody) return undefined

    // Prefer JSON content type
    const contentTypes = Object.keys(requestBody.content)
    const jsonType = contentTypes.find((ct) => ct.includes("json")) ?? contentTypes[0]

    if (!jsonType) return undefined

    const mediaType = requestBody.content[jsonType]

    return {
      required: requestBody.required ?? false,
      contentType: jsonType,
      schema: this.convertSchema(mediaType.schema),
    }
  }

  /**
   * Convert OpenAPI schema to JSON Schema property
   */
  private convertSchema(schema?: SchemaObject): JSONSchemaProperty {
    if (!schema) {
      return { type: "string" }
    }

    // Handle $ref (simplified - just return object type)
    if (schema.$ref) {
      const refName = schema.$ref.split("/").pop()
      return {
        type: "object",
        description: `Reference to ${refName}`,
      }
    }

    const result: JSONSchemaProperty = {}

    if (schema.type) result.type = schema.type
    if (schema.description) result.description = schema.description
    if (schema.enum) result.enum = schema.enum
    if (schema.default !== undefined) result.default = schema.default
    if (schema.format) result.format = schema.format
    if (schema.minimum !== undefined) result.minimum = schema.minimum
    if (schema.maximum !== undefined) result.maximum = schema.maximum
    if (schema.minLength !== undefined) result.minLength = schema.minLength
    if (schema.maxLength !== undefined) result.maxLength = schema.maxLength

    if (schema.items) {
      result.items = this.convertSchema(schema.items)
    }

    if (schema.properties) {
      result.properties = {}
      for (const [key, value] of Object.entries(schema.properties)) {
        result.properties[key] = this.convertSchema(value)
      }
    }

    if (schema.required) {
      result.required = schema.required
    }

    return result
  }

  /**
   * Get all tool definitions
   */
  getToolDefinitions(): MCPTool[] {
    const tools: MCPTool[] = []

    for (const [name, op] of this.operations) {
      tools.push({
        name,
        description: op.description,
        inputSchema: this.buildInputSchema(op),
      })
    }

    return tools
  }

  /**
   * Build JSON Schema for tool input
   */
  private buildInputSchema(op: ToolOperation): JSONSchema {
    const properties: Record<string, JSONSchemaProperty> = {}
    const required: string[] = []

    // Add parameters
    for (const param of op.parameters) {
      properties[param.name] = {
        ...param.schema,
        description: param.description ?? param.schema.description,
      }
      if (param.required) {
        required.push(param.name)
      }
    }

    // Add request body as 'body' parameter
    if (op.requestBody) {
      properties.body = {
        ...op.requestBody.schema,
        description: "Request body",
      }
      if (op.requestBody.required) {
        required.push("body")
      }
    }

    return {
      type: "object",
      properties,
      required: required.length > 0 ? required : undefined,
    }
  }

  /**
   * Execute a tool
   */
  async executeTool(name: string, args: Record<string, unknown>): Promise<MCPToolResult> {
    const operation = this.operations.get(name)

    if (!operation) {
      return {
        content: [{ type: "text", text: `Tool not found: ${name}` }],
        isError: true,
      }
    }

    try {
      const result = await this.executeOperation(operation, args)
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.error(`Tool execution failed: ${name}`, error)

      return {
        content: [{ type: "text", text: `Error: ${message}` }],
        isError: true,
      }
    }
  }

  /**
   * Execute an HTTP operation
   */
  private async executeOperation(
    op: ToolOperation,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    // Build URL with path parameters
    let url = `${this.baseUrl}${op.path}`

    // Replace path parameters
    for (const param of op.parameters.filter((p) => p.in === "path")) {
      const value = args[param.name]
      if (value !== undefined) {
        url = url.replace(`{${param.name}}`, encodeURIComponent(String(value)))
      }
    }

    // Add query parameters
    const queryParams = new URLSearchParams()
    for (const param of op.parameters.filter((p) => p.in === "query")) {
      const value = args[param.name]
      if (value !== undefined) {
        if (Array.isArray(value)) {
          for (const v of value) {
            queryParams.append(param.name, String(v))
          }
        } else {
          queryParams.set(param.name, String(value))
        }
      }
    }

    const queryString = queryParams.toString()
    if (queryString) {
      url += `?${queryString}`
    }

    // Build headers
    const headers: Record<string, string> = {
      "User-Agent": "openapi-mcp/1.0.0",
      ...this.headers,
    }

    // Add header parameters
    for (const param of op.parameters.filter((p) => p.in === "header")) {
      const value = args[param.name]
      if (value !== undefined) {
        headers[param.name] = String(value)
      }
    }

    // Build request options
    const requestInit: RequestInit = {
      method: op.method,
      headers,
    }

    // Add body
    if (op.requestBody && args.body !== undefined) {
      if (op.requestBody.contentType.includes("json")) {
        headers["Content-Type"] = "application/json"
        requestInit.body = JSON.stringify(args.body)
      } else if (op.requestBody.contentType.includes("form")) {
        const formData = new FormData()
        const body = args.body as Record<string, unknown>
        for (const [key, value] of Object.entries(body)) {
          formData.append(key, String(value))
        }
        requestInit.body = formData
      } else {
        requestInit.body = String(args.body)
      }
    }

    logger.debug(`Executing: ${op.method} ${url}`)

    // Execute request with timeout
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), this.timeout)
    requestInit.signal = controller.signal

    try {
      const response = await fetch(url, requestInit)
      clearTimeout(timeoutId)

      if (!response.ok) {
        const errorBody = await response.text()
        throw new HTTPError(
          `HTTP ${response.status}: ${response.statusText}`,
          response.status,
          errorBody,
        )
      }

      const contentType = response.headers.get("content-type") ?? ""

      if (contentType.includes("json")) {
        return await response.json()
      }

      return await response.text()
    } catch (error) {
      clearTimeout(timeoutId)

      if (error instanceof HTTPError) {
        throw error
      }

      if (error instanceof Error && error.name === "AbortError") {
        throw new ToolExecutionError(`Request timeout after ${this.timeout}ms`)
      }

      throw new ToolExecutionError(`Request failed: ${error}`)
    }
  }
}
