// Type definitions for OpenAPI adapter

export interface MCPTool {
  name: string
  description: string
  inputSchema: JSONSchema
}

export interface MCPToolResult {
  content: Array<{
    type: "text" | "image" | "resource"
    text?: string
    data?: string
    mimeType?: string
  }>
  isError?: boolean
}

export interface JSONSchema {
  type: string
  properties?: Record<string, JSONSchemaProperty>
  required?: string[]
  description?: string
}

export interface JSONSchemaProperty {
  type?: string
  description?: string
  enum?: unknown[]
  default?: unknown
  format?: string
  items?: JSONSchemaProperty
  properties?: Record<string, JSONSchemaProperty>
  required?: string[]
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
}

export interface AdapterOptions {
  baseUrl?: string
  headers?: Record<string, string>
  timeout?: number
}

export interface ToolOperation {
  name: string
  method: string
  path: string
  description: string
  parameters: ToolParameter[]
  requestBody?: ToolRequestBody
}

export interface ToolParameter {
  name: string
  in: "query" | "header" | "path" | "cookie"
  description?: string
  required: boolean
  schema: JSONSchemaProperty
}

export interface ToolRequestBody {
  required: boolean
  contentType: string
  schema: JSONSchemaProperty
}
