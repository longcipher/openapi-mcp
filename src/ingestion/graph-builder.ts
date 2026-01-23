// Dependency graph builder for API endpoints

import { logger } from "../logger"
import type {
  DependencyEdge,
  DependencyGraph,
  DependencyNode,
  Endpoint,
  ParsedSpec,
} from "../types"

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
 * Entity name mappings for dependency detection
 */
const ENTITY_MAPPINGS: Record<string, string[]> = {
  user_id: ["user", "users", "account", "accounts"],
  userId: ["user", "users", "account", "accounts"],
  product_id: ["product", "products", "item", "items"],
  productId: ["product", "products", "item", "items"],
  order_id: ["order", "orders"],
  orderId: ["order", "orders"],
  customer_id: ["customer", "customers"],
  customerId: ["customer", "customers"],
  pet_id: ["pet", "pets"],
  petId: ["pet", "pets"],
  category_id: ["category", "categories"],
  categoryId: ["category", "categories"],
}

/**
 * Builds a dependency graph from parsed OpenAPI specifications.
 *
 * The graph captures which endpoints depend on which other endpoints:
 * - POST /orders needs product_id → GET /products provides id
 * - GET /users/{userId}/orders needs userId → GET /users provides id
 */
export class DependencyGraphBuilder {
  private endpointMap: Map<string, Endpoint> = new Map()
  private tagEndpoints: Map<string, string[]> = new Map()
  private returnedFieldsIndex: Map<string, string[]> = new Map()

  /**
   * Build the dependency graph for a parsed API spec
   */
  build(apiId: string, parsedSpec: ParsedSpec): DependencyGraph {
    // Reset state
    this.endpointMap.clear()
    this.tagEndpoints.clear()
    this.returnedFieldsIndex.clear()

    // Build lookup maps
    for (const endpoint of parsedSpec.endpoints) {
      this.endpointMap.set(endpoint.endpointId, endpoint)
    }

    this.buildIndices(parsedSpec)

    // Create nodes
    const nodes: DependencyNode[] = parsedSpec.endpoints.map((ep) => ({
      endpointId: ep.endpointId,
      path: ep.path,
      method: ep.method,
      summary: ep.summary,
      tags: ep.tags,
    }))

    // Find dependencies
    const edges: DependencyEdge[] = []
    for (const endpoint of parsedSpec.endpoints) {
      const dependencies = this.findEndpointDependencies(endpoint, parsedSpec)
      edges.push(...dependencies)
    }

    logger.debug(
      `Built dependency graph for ${apiId}: ${nodes.length} nodes, ${edges.length} edges`,
    )

    return {
      apiId,
      nodes,
      edges,
    }
  }

  /**
   * Build indices for fast lookups
   */
  private buildIndices(parsedSpec: ParsedSpec): void {
    // Index endpoints by tag
    for (const endpoint of parsedSpec.endpoints) {
      for (const tag of endpoint.tags) {
        const tagLower = tag.toLowerCase()
        if (!this.tagEndpoints.has(tagLower)) {
          this.tagEndpoints.set(tagLower, [])
        }
        this.tagEndpoints.get(tagLower)!.push(endpoint.endpointId)
      }
    }

    // Index endpoints by returned fields
    for (const endpoint of parsedSpec.endpoints) {
      for (const field of endpoint.returnedFields) {
        const fieldLower = field.toLowerCase()
        if (!this.returnedFieldsIndex.has(fieldLower)) {
          this.returnedFieldsIndex.set(fieldLower, [])
        }
        this.returnedFieldsIndex.get(fieldLower)!.push(endpoint.endpointId)
      }
    }
  }

  /**
   * Find all dependencies for an endpoint
   */
  private findEndpointDependencies(endpoint: Endpoint, parsedSpec: ParsedSpec): DependencyEdge[] {
    const edges: DependencyEdge[] = []

    // Check path parameters
    for (const param of endpoint.parameters) {
      if (param.location === "path" && this.isIdLike(param.name)) {
        const providers = this.findParameterProviders(param.name, endpoint, parsedSpec)
        for (const provider of providers) {
          edges.push({
            source: endpoint.endpointId,
            target: provider.endpointId,
            parameter: param.name,
            type: "path_param",
            confidence: provider.confidence,
          })
        }
      }
    }

    // Check required query parameters
    for (const param of endpoint.parameters) {
      if (param.location === "query" && param.required && this.isIdLike(param.name)) {
        const providers = this.findParameterProviders(param.name, endpoint, parsedSpec)
        for (const provider of providers) {
          edges.push({
            source: endpoint.endpointId,
            target: provider.endpointId,
            parameter: param.name,
            type: "query_param",
            confidence: provider.confidence,
          })
        }
      }
    }

    // Check required body parameters
    if (endpoint.requestBody?.schema?.properties) {
      const requiredFields = endpoint.requestBody.schema.required ?? []
      for (const fieldName of requiredFields) {
        if (this.isIdLike(fieldName)) {
          const providers = this.findParameterProviders(fieldName, endpoint, parsedSpec)
          for (const provider of providers) {
            edges.push({
              source: endpoint.endpointId,
              target: provider.endpointId,
              parameter: fieldName,
              type: "body_param",
              confidence: provider.confidence,
            })
          }
        }
      }
    }

    return edges
  }

  /**
   * Find endpoints that can provide a parameter value
   */
  private findParameterProviders(
    paramName: string,
    consumer: Endpoint,
    parsedSpec: ParsedSpec,
  ): { endpointId: string; confidence: number }[] {
    const providers: { endpointId: string; confidence: number }[] = []
    const seen = new Set<string>()

    // Strategy 1: Direct field match (highest confidence)
    // Look for endpoints that return a field matching this parameter
    const paramLower = paramName.toLowerCase()
    const baseParamName = this.extractBaseName(paramName)

    for (const endpoint of parsedSpec.endpoints) {
      // Skip self
      if (endpoint.endpointId === consumer.endpointId) continue

      // Check if endpoint returns a matching field
      for (const field of endpoint.returnedFields) {
        const fieldLower = field.toLowerCase()
        // Check for exact match or id field match
        if (fieldLower === paramLower || fieldLower === "id" || fieldLower === baseParamName) {
          // Prefer GET endpoints (they retrieve data)
          const confidence = endpoint.method === "GET" ? 0.85 : 0.7
          if (!seen.has(endpoint.endpointId)) {
            seen.add(endpoint.endpointId)
            providers.push({ endpointId: endpoint.endpointId, confidence })
          }
        }
      }
    }

    // Strategy 2: Entity mapping
    // Map parameter names to entity types and find matching endpoints
    const entityTags = this.getEntityTags(paramName)
    for (const tag of entityTags) {
      const tagEndpoints = this.tagEndpoints.get(tag.toLowerCase())
      if (tagEndpoints) {
        for (const endpointId of tagEndpoints) {
          if (endpointId === consumer.endpointId) continue
          if (seen.has(endpointId)) continue

          const endpoint = this.endpointMap.get(endpointId)
          if (endpoint && this.isListOrGetEndpoint(endpoint)) {
            seen.add(endpointId)
            providers.push({ endpointId, confidence: 0.65 })
          }
        }
      }
    }

    // Strategy 3: Path-based matching
    // Look for endpoints whose path contains the entity name
    const entityName = this.extractEntityName(paramName)
    if (entityName) {
      for (const endpoint of parsedSpec.endpoints) {
        if (endpoint.endpointId === consumer.endpointId) continue
        if (seen.has(endpoint.endpointId)) continue

        const pathLower = endpoint.path.toLowerCase()
        if (pathLower.includes(`/${entityName}`) && this.isListOrGetEndpoint(endpoint)) {
          seen.add(endpoint.endpointId)
          providers.push({ endpointId: endpoint.endpointId, confidence: 0.5 })
        }
      }
    }

    // Sort by confidence descending
    providers.sort((a, b) => b.confidence - a.confidence)

    return providers
  }

  /**
   * Check if a field name looks like an ID
   */
  private isIdLike(name: string): boolean {
    return ID_PATTERNS.some((pattern) => pattern.test(name))
  }

  /**
   * Extract base name from parameter (e.g., "userId" -> "user", "product_id" -> "product")
   */
  private extractBaseName(paramName: string): string {
    // Handle snake_case
    if (paramName.includes("_")) {
      const parts = paramName.split("_")
      return parts.slice(0, -1).join("_").toLowerCase()
    }

    // Handle camelCase
    const match = paramName.match(/^(.+?)(Id|ID|Uuid|UUID|Key)$/)
    if (match) {
      return match[1].toLowerCase()
    }

    return paramName.toLowerCase()
  }

  /**
   * Get entity tags for a parameter name
   */
  private getEntityTags(paramName: string): string[] {
    // Check direct mapping
    if (ENTITY_MAPPINGS[paramName]) {
      return ENTITY_MAPPINGS[paramName]
    }

    // Try normalized versions
    const normalized = paramName.toLowerCase().replace(/_/g, "")
    for (const [key, tags] of Object.entries(ENTITY_MAPPINGS)) {
      if (key.toLowerCase().replace(/_/g, "") === normalized) {
        return tags
      }
    }

    // Extract entity from name
    const baseName = this.extractBaseName(paramName)
    if (baseName) {
      return [baseName, `${baseName}s`] // singular and plural
    }

    return []
  }

  /**
   * Extract entity name from parameter
   */
  private extractEntityName(paramName: string): string | null {
    const baseName = this.extractBaseName(paramName)
    if (baseName && baseName !== paramName.toLowerCase()) {
      return baseName
    }
    return null
  }

  /**
   * Check if endpoint is a list or get endpoint (data retrieval)
   */
  private isListOrGetEndpoint(endpoint: Endpoint): boolean {
    if (endpoint.method !== "GET") {
      return false
    }

    // List endpoints typically don't have path parameters
    const hasPathParams = endpoint.parameters.some((p) => p.location === "path")

    // Or have descriptive names
    const opId = endpoint.operationId?.toLowerCase() ?? ""
    const summary = endpoint.summary.toLowerCase()

    return (
      !hasPathParams ||
      opId.includes("list") ||
      opId.includes("get") ||
      summary.includes("list") ||
      summary.includes("get")
    )
  }
}

/**
 * Build a dependency graph for a parsed spec
 */
export function buildDependencyGraph(apiId: string, parsedSpec: ParsedSpec): DependencyGraph {
  const builder = new DependencyGraphBuilder()
  return builder.build(apiId, parsedSpec)
}
