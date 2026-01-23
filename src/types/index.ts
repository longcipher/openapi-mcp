// Core types for dynamic API registration and orchestration

/**
 * OpenAPI specification version
 */
export type SpecVersion = "openapi3" | "swagger2"

/**
 * HTTP methods supported
 */
export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "OPTIONS" | "HEAD"

/**
 * Parameter location in request
 */
export type ParameterLocation = "path" | "query" | "header" | "cookie"

/**
 * Parameter definition from OpenAPI spec
 */
export interface Parameter {
  name: string
  location: ParameterLocation
  required: boolean
  description?: string
  schema: JSONSchemaProperty
  deprecated?: boolean
}

/**
 * Request body definition
 */
export interface RequestBody {
  required: boolean
  contentType: string
  description?: string
  schema: JSONSchemaProperty
}

/**
 * Response definition
 */
export interface Response {
  statusCode: string
  description: string
  contentType?: string
  schema?: JSONSchemaProperty
}

/**
 * JSON Schema property definition
 */
export interface JSONSchemaProperty {
  type?: string
  format?: string
  description?: string
  enum?: unknown[]
  items?: JSONSchemaProperty
  properties?: Record<string, JSONSchemaProperty>
  required?: string[]
  default?: unknown
  example?: unknown
  $ref?: string
  oneOf?: JSONSchemaProperty[]
  anyOf?: JSONSchemaProperty[]
  allOf?: JSONSchemaProperty[]
}

/**
 * Parsed endpoint from OpenAPI spec with additional metadata for dependency analysis
 */
export interface Endpoint {
  /** Unique identifier: "METHOD /path" e.g., "GET /users/{id}" */
  endpointId: string
  /** URL path e.g., "/users/{id}" */
  path: string
  /** HTTP method */
  method: HttpMethod
  /** Short summary of the endpoint */
  summary: string
  /** Detailed description */
  description: string
  /** All parameters (path, query, header, cookie) */
  parameters: Parameter[]
  /** Request body if present */
  requestBody?: RequestBody
  /** Response definitions by status code */
  responses: Record<string, Response>
  /** Tags for categorization */
  tags: string[]
  /** Operation ID from spec */
  operationId?: string
  /** Whether endpoint is deprecated */
  deprecated: boolean
  /** Available servers/base URLs */
  servers: string[]
  /** Parameters that this endpoint requires (for dependency detection) */
  requiredParams: string[]
  /** Fields that this endpoint returns (for dependency detection) */
  returnedFields: string[]
}

/**
 * Parsed OpenAPI specification
 */
export interface ParsedSpec {
  /** API title */
  title: string
  /** API version */
  version: string
  /** API description */
  description: string
  /** Base URL for requests */
  baseUrl: string
  /** OpenAPI version (3.x or swagger 2.0) */
  specVersion: SpecVersion
  /** All parsed endpoints */
  endpoints: Endpoint[]
  /** Raw spec for reference */
  rawSpec: Record<string, unknown>
}

/**
 * Metadata about a registered API
 */
export interface APIMetadata {
  /** Unique identifier for this API */
  apiId: string
  /** API title from spec */
  title: string
  /** API version from spec */
  version: string
  /** API description */
  description: string
  /** Base URL for requests */
  baseUrl: string
  /** Number of endpoints */
  endpointCount: number
  /** OpenAPI spec version */
  specVersion: SpecVersion
  /** Original source URL or path */
  sourceUrl?: string
  /** When the API was registered */
  registeredAt: string
}

// ============================================================================
// Dependency Graph Types
// ============================================================================

/**
 * Type of parameter dependency
 */
export type DependencyType = "path_param" | "query_param" | "body_param" | "header_param"

/**
 * Edge in the dependency graph between endpoints
 */
export interface DependencyEdge {
  /** Endpoint that needs something (has the parameter) */
  source: string
  /** Endpoint that provides something (returns the value) */
  target: string
  /** Name of the parameter that creates the dependency */
  parameter: string
  /** Type of parameter */
  type: DependencyType
  /** Confidence score 0.0 to 1.0 */
  confidence: number
}

/**
 * Node in the dependency graph
 */
export interface DependencyNode {
  /** Endpoint ID */
  endpointId: string
  /** Path */
  path: string
  /** Method */
  method: HttpMethod
  /** Summary */
  summary: string
  /** Tags */
  tags: string[]
}

/**
 * Complete dependency graph for an API
 */
export interface DependencyGraph {
  /** API this graph belongs to */
  apiId: string
  /** All nodes (endpoints) */
  nodes: DependencyNode[]
  /** All edges (dependencies) */
  edges: DependencyEdge[]
}

// ============================================================================
// Embedding & Search Types
// ============================================================================

/**
 * Endpoint with its embedding vector
 */
export interface EndpointEmbedding {
  /** Endpoint ID */
  endpointId: string
  /** API ID */
  apiId: string
  /** Embedding vector */
  embedding: number[]
  /** Text that was embedded */
  text: string
  /** Additional metadata */
  metadata: EndpointEmbeddingMetadata
}

/**
 * Metadata stored with embedding
 */
export interface EndpointEmbeddingMetadata {
  path: string
  method: HttpMethod
  summary: string
  tags: string[]
  operationId?: string
  deprecated: boolean
  paramCount: number
  hasRequestBody: boolean
}

/**
 * Search result from vector store
 */
export interface SearchResult {
  /** Endpoint ID */
  endpointId: string
  /** API ID */
  apiId: string
  /** Similarity score (0-1, higher is better) */
  score: number
  /** Metadata */
  metadata: EndpointEmbeddingMetadata
}

/**
 * Enhanced search result with full endpoint data
 */
export interface VectorSearchResult extends SearchResult {
  /** Full path */
  path: string
  /** HTTP method */
  method: HttpMethod
  /** Summary */
  summary: string
  /** Tags */
  tags: string[]
}

/**
 * Options for vector search
 */
export interface SearchOptions {
  /** Filter by API ID */
  apiId?: string
  /** Maximum results */
  topK?: number
  /** Minimum score threshold */
  minScore?: number
  /** Exclude deprecated endpoints */
  filterDeprecated?: boolean
  /** Filter by HTTP method */
  method?: HttpMethod
  /** Filter by tag */
  tag?: string
}

// ============================================================================
// Workflow Types
// ============================================================================

/**
 * Source of a parameter value
 */
export interface ParameterSource {
  /** Actual value if known, null if from previous step */
  value: unknown
  /** Where the value comes from: "literal" or "step_N.field" */
  source: string
}

/**
 * Single step in a workflow
 */
export interface WorkflowStep {
  /** Step number (1-indexed) */
  stepNumber: number
  /** Endpoint to call */
  endpointId: string
  /** Path for the endpoint */
  path: string
  /** HTTP method */
  method: HttpMethod
  /** Purpose of this step */
  purpose: string
  /** What this step needs from previous steps (legacy) */
  requires: string[]
  /** What this step provides for later steps (legacy) */
  provides: string[]
  /** Relevance score */
  relevanceScore: number
  /** Parameters with sources */
  parameters: Record<string, ParameterSource>
  /** JSONPath expressions for extracting output */
  outputMapping: Record<string, string>
}

/**
 * Complete workflow definition
 */
export interface Workflow {
  /** API to use */
  apiId: string
  /** Ordered steps */
  steps: WorkflowStep[]
}

/**
 * Workflow retrieved from search with additional context
 */
export interface RetrievedWorkflow {
  /** Original query */
  query: string
  /** API ID */
  apiId: string
  /** Endpoints with schemas and dependency info */
  endpoints: FormattedEndpoint[]
  /** Suggested execution order */
  suggestedOrder: string[]
  /** Dependencies between endpoints */
  dependencies: DependencyEdge[]
}

/**
 * Result of a single workflow step execution
 */
export interface StepResult {
  /** Step number */
  stepNumber: number
  /** Endpoint that was called */
  endpointId: string
  /** Whether the step succeeded */
  success: boolean
  /** HTTP status code */
  statusCode: number
  /** Response body */
  response: unknown
  /** Data extracted via outputMapping */
  extractedData: Record<string, unknown>
  /** Error message if failed */
  error?: string
}

/**
 * Result of executing a complete workflow
 */
export interface WorkflowResult {
  /** Whether the entire workflow succeeded */
  success: boolean
  /** Results from each step */
  steps: StepResult[]
  /** Final result (from last step) */
  finalResult: unknown
  /** Error message if failed */
  error?: string
}

// ============================================================================
// Authentication Types
// ============================================================================

/**
 * Authentication type
 */
export type AuthType =
  | "api_key" // Header: X-API-Key
  | "api_key_query" // Query param
  | "bearer" // Bearer token
  | "basic" // Basic auth
  | "custom_header" // Custom headers

/**
 * Base auth configuration
 */
export interface BaseAuthConfig {
  authType: AuthType
}

/**
 * API key in header
 */
export interface ApiKeyAuthConfig extends BaseAuthConfig {
  authType: "api_key"
  apiKey: string
  headerName?: string // default: X-API-Key
}

/**
 * API key in query parameter
 */
export interface ApiKeyQueryAuthConfig extends BaseAuthConfig {
  authType: "api_key_query"
  apiKey: string
  paramName: string // e.g., "appid", "api_key"
}

/**
 * Bearer token authentication
 */
export interface BearerAuthConfig extends BaseAuthConfig {
  authType: "bearer"
  accessToken: string
}

/**
 * Basic authentication
 */
export interface BasicAuthConfig extends BaseAuthConfig {
  authType: "basic"
  username: string
  password: string
}

/**
 * Custom header authentication
 */
export interface CustomHeaderAuthConfig extends BaseAuthConfig {
  authType: "custom_header"
  headers: Record<string, string>
}

/**
 * Union of all auth configurations
 */
export type AuthConfig =
  | ApiKeyAuthConfig
  | ApiKeyQueryAuthConfig
  | BearerAuthConfig
  | BasicAuthConfig
  | CustomHeaderAuthConfig

// ============================================================================
// Formatted Types for LLM Consumption
// ============================================================================

/**
 * Formatted parameter for LLM
 */
export interface FormattedParam {
  name: string
  type: string
  required: boolean
  description?: string
  example?: unknown
}

/**
 * Formatted body schema for LLM
 */
export interface FormattedBodySchema {
  contentType: string
  required: boolean
  properties: FormattedParam[]
}

/**
 * Formatted response for LLM
 */
export interface FormattedResponse {
  statusCode: string
  description: string
  fields: string[]
}

/**
 * Endpoint formatted for LLM consumption
 */
export interface FormattedEndpoint {
  endpointId: string
  method: HttpMethod
  path: string
  summary: string
  description: string
  parameters: {
    path: FormattedParam[]
    query: FormattedParam[]
    header: FormattedParam[]
  }
  body?: FormattedBodySchema
  responses: FormattedResponse[]
  dependencies: string[]
  provides: string[]
  tags: string[]
}

// ============================================================================
// HTTP Execution Types
// ============================================================================

/**
 * Request configuration for HTTP executor
 */
export interface RequestConfig {
  url: string
  method: HttpMethod
  headers: Record<string, string>
  queryParams?: Record<string, string>
  body?: unknown
  timeout?: number
}

/**
 * Result from an API call
 */
export interface APICallResult {
  success: boolean
  statusCode: number
  body: unknown
  headers: Record<string, string>
  errorMessage?: string
}

// ============================================================================
// Indexing Types
// ============================================================================

/**
 * Result from indexing an API
 */
export interface IndexingResult {
  success: boolean
  apiId: string
  endpointCount: number
  edgeCount: number
  embeddingCount: number
  errors?: string[]
}

// ============================================================================
// Tool Result Types
// ============================================================================

/**
 * Generic tool result
 */
export interface ToolResult {
  success: boolean
  data: unknown
  error?: string
}
