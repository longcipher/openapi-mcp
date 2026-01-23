// Enhanced OpenAPI parser for dynamic API registration
// Extracts additional metadata for dependency analysis

import type { OpenAPISpec, SchemaObject } from "../loader/types"
import { logger } from "../logger"
import type {
  Endpoint,
  HttpMethod,
  JSONSchemaProperty,
  Parameter,
  ParameterLocation,
  ParsedSpec,
  RequestBody,
  Response,
  SpecVersion,
} from "../types"

const HTTP_METHODS = ["get", "post", "put", "delete", "patch", "options", "head"] as const

/**
 * Common ID field patterns for dependency detection
 */
const ID_PATTERNS = [
  /^id$/i,
  /^_id$/i,
  /.*_id$/i,
  /.*Id$/,
  /^uuid$/i,
  /.*_uuid$/i,
  /.*Uuid$/,
  /.*_key$/i,
  /.*Key$/,
]

/**
 * Enhanced OpenAPI parser that extracts additional metadata for dependency analysis
 */
export class EnhancedParser {
  private refCache: Map<string, SchemaObject> = new Map()

  /**
   * Parse an OpenAPI specification into a structured format
   */
  parse(spec: OpenAPISpec, _sourceUrl?: string): ParsedSpec {
    this.refCache.clear()

    const specVersion = this.detectSpecVersion(spec)
    const baseUrl = this.extractBaseUrl(spec)
    const endpoints = this.parseEndpoints(spec)

    return {
      title: spec.info?.title ?? "Untitled API",
      version: spec.info?.version ?? "1.0.0",
      description: spec.info?.description ?? "",
      baseUrl,
      specVersion,
      endpoints,
      rawSpec: spec as unknown as Record<string, unknown>,
    }
  }

  /**
   * Detect OpenAPI version
   */
  private detectSpecVersion(spec: OpenAPISpec): SpecVersion {
    if (spec.openapi?.startsWith("3.")) {
      return "openapi3"
    }
    // @ts-expect-error - Swagger 2.0 uses 'swagger' field
    if (spec.swagger?.startsWith("2.")) {
      return "swagger2"
    }
    return "openapi3"
  }

  /**
   * Extract base URL from spec
   */
  private extractBaseUrl(spec: OpenAPISpec): string {
    if (spec.servers && spec.servers.length > 0) {
      return spec.servers[0].url.replace(/\/$/, "")
    }

    // Swagger 2.0 format
    // @ts-expect-error - Swagger 2.0 fields
    if (spec.host) {
      // @ts-expect-error - Swagger 2.0 fields
      const scheme = spec.schemes?.[0] ?? "https"
      // @ts-expect-error - Swagger 2.0 fields
      const basePath = spec.basePath ?? ""
      // @ts-expect-error - Swagger 2.0 fields
      return `${scheme}://${spec.host}${basePath}`
    }

    return ""
  }

  /**
   * Parse all endpoints from the spec
   */
  private parseEndpoints(spec: OpenAPISpec): Endpoint[] {
    const endpoints: Endpoint[] = []

    for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
      // Get path-level parameters
      const pathParams = pathItem.parameters ?? []

      for (const method of HTTP_METHODS) {
        const operation = pathItem[method]
        if (!operation) continue

        const endpoint = this.parseEndpoint(
          spec,
          path,
          method.toUpperCase() as HttpMethod,
          operation,
          pathParams,
        )
        endpoints.push(endpoint)
        logger.debug(`Parsed endpoint: ${endpoint.endpointId}`)
      }
    }

    return endpoints
  }

  /**
   * Parse a single endpoint
   */
  private parseEndpoint(
    spec: OpenAPISpec,
    path: string,
    method: HttpMethod,
    operation: OpenAPISpec["paths"][string]["get"],
    pathParams: OpenAPISpec["paths"][string]["parameters"],
  ): Endpoint {
    if (!operation) {
      throw new Error(`Operation is undefined for ${method} ${path}`)
    }

    const endpointId = `${method} ${path}`
    const parameters = this.parseParameters(spec, operation, pathParams)
    const requestBody = this.parseRequestBody(spec, operation.requestBody)
    const responses = this.parseResponses(spec, operation.responses ?? {})

    // Extract required parameters and returned fields for dependency analysis
    const requiredParams = this.extractRequiredParams(parameters, requestBody)
    const returnedFields = this.extractReturnedFields(responses)

    return {
      endpointId,
      path,
      method,
      summary: operation.summary ?? "",
      description: operation.description ?? "",
      parameters,
      requestBody,
      responses,
      tags: operation.tags ?? [],
      operationId: operation.operationId,
      deprecated: operation.deprecated ?? false,
      servers: spec.servers?.map((s) => s.url) ?? [],
      requiredParams,
      returnedFields,
    }
  }

  /**
   * Parse parameters from operation and path level
   */
  private parseParameters(
    spec: OpenAPISpec,
    operation: NonNullable<OpenAPISpec["paths"][string]["get"]>,
    pathParams: OpenAPISpec["paths"][string]["parameters"],
  ): Parameter[] {
    const params: Parameter[] = []
    const seen = new Set<string>()

    // Path-level parameters first
    for (const param of pathParams ?? []) {
      const key = `${param.in}:${param.name}`
      if (!seen.has(key)) {
        seen.add(key)
        params.push(this.convertParameter(spec, param))
      }
    }

    // Operation-level parameters (override path-level)
    for (const param of operation.parameters ?? []) {
      const key = `${param.in}:${param.name}`
      if (seen.has(key)) {
        // Override path-level param
        const idx = params.findIndex((p) => `${p.location}:${p.name}` === key)
        if (idx >= 0) {
          params[idx] = this.convertParameter(spec, param)
        }
      } else {
        seen.add(key)
        params.push(this.convertParameter(spec, param))
      }
    }

    return params
  }

  /**
   * Convert OpenAPI parameter to our format
   */
  private convertParameter(
    spec: OpenAPISpec,
    param: NonNullable<OpenAPISpec["paths"][string]["parameters"]>[number],
  ): Parameter {
    return {
      name: param.name,
      location: param.in as ParameterLocation,
      required: param.required ?? param.in === "path", // path params are always required
      description: param.description,
      schema: this.convertSchema(spec, param.schema),
      deprecated: false,
    }
  }

  /**
   * Parse request body
   */
  private parseRequestBody(
    spec: OpenAPISpec,
    requestBody?: NonNullable<OpenAPISpec["paths"][string]["get"]>["requestBody"],
  ): RequestBody | undefined {
    if (!requestBody) return undefined

    // Find JSON content type
    const contentTypes = Object.keys(requestBody.content ?? {})
    const jsonType = contentTypes.find((ct) => ct.includes("json")) ?? contentTypes[0]

    if (!jsonType) return undefined

    const mediaType = requestBody.content[jsonType]

    return {
      required: requestBody.required ?? false,
      contentType: jsonType,
      description: requestBody.description,
      schema: this.convertSchema(spec, mediaType.schema),
    }
  }

  /**
   * Parse responses
   */
  private parseResponses(
    spec: OpenAPISpec,
    responses: NonNullable<NonNullable<OpenAPISpec["paths"][string]["get"]>["responses"]>,
  ): Record<string, Response> {
    const result: Record<string, Response> = {}

    for (const [statusCode, response] of Object.entries(responses)) {
      if (!response) continue

      // Find content type
      const contentTypes = Object.keys(response.content ?? {})
      const jsonType = contentTypes.find((ct) => ct.includes("json")) ?? contentTypes[0]

      result[statusCode] = {
        statusCode,
        description: response.description ?? "",
        contentType: jsonType,
        schema: jsonType
          ? this.convertSchema(spec, response.content?.[jsonType]?.schema)
          : undefined,
      }
    }

    return result
  }

  /**
   * Convert OpenAPI schema to JSON Schema property
   */
  private convertSchema(spec: OpenAPISpec, schema?: SchemaObject): JSONSchemaProperty {
    if (!schema) {
      return { type: "string" }
    }

    // Handle $ref
    if (schema.$ref) {
      const resolved = this.resolveRef(spec, schema.$ref)
      return this.convertSchema(spec, resolved)
    }

    // Handle allOf/oneOf/anyOf
    if (schema.allOf) {
      // Merge all schemas
      const merged: JSONSchemaProperty = { type: "object", properties: {} }
      for (const subSchema of schema.allOf) {
        const converted = this.convertSchema(spec, subSchema)
        if (converted.properties) {
          merged.properties = { ...merged.properties, ...converted.properties }
        }
        if (converted.required) {
          merged.required = [...(merged.required ?? []), ...converted.required]
        }
      }
      return merged
    }

    if (schema.oneOf || schema.anyOf) {
      const schemas = schema.oneOf ?? schema.anyOf ?? []
      return {
        oneOf: schemas.map((s) => this.convertSchema(spec, s)),
      }
    }

    // Regular schema
    const result: JSONSchemaProperty = {}

    if (schema.type) result.type = schema.type
    if (schema.format) result.format = schema.format
    if (schema.description) result.description = schema.description
    if (schema.enum) result.enum = schema.enum
    if (schema.default !== undefined) result.default = schema.default

    // Handle object properties
    if (schema.properties) {
      result.properties = {}
      for (const [key, value] of Object.entries(schema.properties)) {
        result.properties[key] = this.convertSchema(spec, value)
      }
    }

    if (schema.required) {
      result.required = schema.required
    }

    // Handle array items
    if (schema.items) {
      result.items = this.convertSchema(spec, schema.items)
    }

    return result
  }

  /**
   * Resolve a $ref to its schema
   */
  private resolveRef(spec: OpenAPISpec, ref: string): SchemaObject {
    // Check cache
    if (this.refCache.has(ref)) {
      return this.refCache.get(ref)!
    }

    // Parse ref path (e.g., "#/components/schemas/Pet")
    if (!ref.startsWith("#/")) {
      logger.warn(`External ref not supported: ${ref}`)
      return { type: "object" }
    }

    const parts = ref.substring(2).split("/")
    let current: unknown = spec

    for (const part of parts) {
      if (current && typeof current === "object") {
        current = (current as Record<string, unknown>)[part]
      } else {
        logger.warn(`Could not resolve ref: ${ref}`)
        return { type: "object" }
      }
    }

    const resolved = current as SchemaObject
    this.refCache.set(ref, resolved)
    return resolved
  }

  /**
   * Extract required parameters for dependency detection
   * These are parameters that this endpoint needs from elsewhere
   */
  private extractRequiredParams(parameters: Parameter[], requestBody?: RequestBody): string[] {
    const requiredParams: string[] = []

    // Add required path and query parameters that look like IDs
    for (const param of parameters) {
      if (param.required && this.isIdLike(param.name)) {
        requiredParams.push(param.name)
      }
    }

    // Add required body fields that look like IDs
    if (requestBody?.schema?.properties) {
      const requiredFields = requestBody.schema.required ?? []
      for (const [name, _schema] of Object.entries(requestBody.schema.properties)) {
        if (requiredFields.includes(name) && this.isIdLike(name)) {
          requiredParams.push(name)
        }
      }
    }

    return [...new Set(requiredParams)]
  }

  /**
   * Extract returned fields for dependency detection
   * These are fields that this endpoint provides to others
   */
  private extractReturnedFields(responses: Record<string, Response>): string[] {
    const returnedFields: string[] = []

    // Check success responses (2xx)
    for (const [statusCode, response] of Object.entries(responses)) {
      if (!statusCode.startsWith("2")) continue

      const fields = this.extractFieldsFromSchema(response.schema)
      returnedFields.push(...fields)
    }

    return [...new Set(returnedFields)]
  }

  /**
   * Recursively extract field names from a schema
   */
  private extractFieldsFromSchema(schema?: JSONSchemaProperty, prefix = ""): string[] {
    const fields: string[] = []

    if (!schema) return fields

    // Handle object properties
    if (schema.properties) {
      for (const [name, _value] of Object.entries(schema.properties)) {
        const fullName = prefix ? `${prefix}.${name}` : name
        fields.push(name) // Add just the field name
        if (this.isIdLike(name)) {
          fields.push(fullName) // Also add with prefix for nested
        }
      }
    }

    // Handle array items
    if (schema.items) {
      const itemFields = this.extractFieldsFromSchema(schema.items, prefix)
      fields.push(...itemFields)
    }

    // Handle oneOf/anyOf - just take fields from all options
    if (schema.oneOf) {
      for (const option of schema.oneOf) {
        fields.push(...this.extractFieldsFromSchema(option, prefix))
      }
    }

    return fields
  }

  /**
   * Check if a field name looks like an ID field
   */
  private isIdLike(name: string): boolean {
    return ID_PATTERNS.some((pattern) => pattern.test(name))
  }
}

/**
 * Parse an OpenAPI spec
 */
export function parseOpenAPISpec(spec: OpenAPISpec, sourceUrl?: string): ParsedSpec {
  const parser = new EnhancedParser()
  return parser.parse(spec, sourceUrl)
}
