/**
 * MCP Resources for Dynamic API Operations
 *
 * Provides MCP resource definitions for:
 * - apis://list - List all registered APIs
 * - api://{apiId} - Get API metadata
 * - api://{apiId}/endpoints - List API endpoints
 * - api://{apiId}/endpoint/{endpointId} - Get endpoint details
 * - api://{apiId}/graph - Get dependency graph
 */

import type { Resource, ResourceTemplate } from "@modelcontextprotocol/sdk/types.js"
import { SchemaFormatter } from "../execution/schema-formatter"
import { logger } from "../logger"
import { GraphStore } from "../stores/graph-store"
import { SpecStore } from "../stores/spec-store"
import type { DependencyGraph, Endpoint } from "../types"

/**
 * Dynamic API Resource Handler
 * Provides MCP resources for browsing registered APIs
 */
export class DynamicResourceHandler {
  private specStore: SpecStore
  private graphStore: GraphStore
  private schemaFormatter: SchemaFormatter

  constructor(dataDir?: string) {
    this.specStore = new SpecStore(dataDir)
    this.graphStore = new GraphStore(dataDir)
    this.schemaFormatter = new SchemaFormatter()
  }

  /**
   * Get resource templates for dynamic API browsing
   */
  getResourceTemplates(): ResourceTemplate[] {
    return [
      {
        uriTemplate: "api://{apiId}",
        name: "API Metadata",
        description:
          "Get metadata for a registered API including title, version, base URL, and endpoint count",
        mimeType: "application/json",
      },
      {
        uriTemplate: "api://{apiId}/endpoints",
        name: "API Endpoints",
        description:
          "List all endpoints in a registered API with their methods, paths, and summaries",
        mimeType: "application/json",
      },
      {
        uriTemplate: "api://{apiId}/endpoint/{endpointId}",
        name: "Endpoint Details",
        description:
          "Get detailed information about a specific endpoint including parameters and schemas",
        mimeType: "text/markdown",
      },
      {
        uriTemplate: "api://{apiId}/graph",
        name: "Dependency Graph",
        description: "Get the dependency graph showing relationships between endpoints",
        mimeType: "application/json",
      },
    ]
  }

  /**
   * List static resources (API listing)
   */
  async listResources(): Promise<Resource[]> {
    const apis = await this.specStore.listApis()

    // Always include the API list resource
    const resources: Resource[] = [
      {
        uri: "apis://list",
        name: "Registered APIs",
        description: `List of all ${apis.length} registered API(s)`,
        mimeType: "application/json",
      },
    ]

    // Add a resource for each registered API
    for (const api of apis) {
      resources.push({
        uri: `api://${api.apiId}`,
        name: api.title,
        description: `${api.title} v${api.version} - ${api.endpointCount} endpoints`,
        mimeType: "application/json",
      })
    }

    return resources
  }

  /**
   * Read a resource by URI
   */
  async readResource(uri: string): Promise<{
    contents: Array<{
      uri: string
      mimeType: string
      text: string
    }>
  }> {
    logger.debug(`Reading resource: ${uri}`)

    // Parse the URI
    if (uri === "apis://list") {
      return await this.readApiList()
    }

    // Match api://{apiId} pattern
    const apiMatch = uri.match(/^api:\/\/([^/]+)$/)
    if (apiMatch) {
      return await this.readApiMetadata(apiMatch[1])
    }

    // Match api://{apiId}/endpoints pattern
    const endpointsMatch = uri.match(/^api:\/\/([^/]+)\/endpoints$/)
    if (endpointsMatch) {
      return await this.readApiEndpoints(endpointsMatch[1])
    }

    // Match api://{apiId}/endpoint/{endpointId} pattern
    const endpointMatch = uri.match(/^api:\/\/([^/]+)\/endpoint\/(.+)$/)
    if (endpointMatch) {
      return await this.readEndpointDetails(endpointMatch[1], decodeURIComponent(endpointMatch[2]))
    }

    // Match api://{apiId}/graph pattern
    const graphMatch = uri.match(/^api:\/\/([^/]+)\/graph$/)
    if (graphMatch) {
      return await this.readDependencyGraph(graphMatch[1])
    }

    throw new Error(`Unknown resource URI: ${uri}`)
  }

  /**
   * Read the list of all registered APIs
   */
  private async readApiList(): Promise<{
    contents: Array<{
      uri: string
      mimeType: string
      text: string
    }>
  }> {
    const apis = await this.specStore.listApis()

    const content = {
      count: apis.length,
      apis: apis.map((api) => ({
        apiId: api.apiId,
        title: api.title,
        version: api.version,
        endpointCount: api.endpointCount,
        registeredAt: api.registeredAt,
        sourceUrl: api.sourceUrl,
        resourceUri: `api://${api.apiId}`,
        endpointsUri: `api://${api.apiId}/endpoints`,
        graphUri: `api://${api.apiId}/graph`,
      })),
    }

    return {
      contents: [
        {
          uri: "apis://list",
          mimeType: "application/json",
          text: JSON.stringify(content, null, 2),
        },
      ],
    }
  }

  /**
   * Read API metadata
   */
  private async readApiMetadata(apiId: string): Promise<{
    contents: Array<{
      uri: string
      mimeType: string
      text: string
    }>
  }> {
    const metadata = await this.specStore.getMetadata(apiId)
    if (!metadata) {
      throw new Error(`API "${apiId}" not found`)
    }

    const endpoints = await this.specStore.getEndpoints(apiId)
    const graph = await this.graphStore.getGraph(apiId)

    const content = {
      ...metadata,
      endpointSummary: {
        total: endpoints?.length ?? 0,
        byMethod: this.countByMethod(endpoints ?? []),
        byTag: this.countByTag(endpoints ?? []),
      },
      dependencyGraph: graph
        ? {
            nodeCount: graph.nodes.length,
            edgeCount: graph.edges.length,
          }
        : null,
      relatedResources: {
        endpoints: `api://${apiId}/endpoints`,
        graph: `api://${apiId}/graph`,
      },
    }

    return {
      contents: [
        {
          uri: `api://${apiId}`,
          mimeType: "application/json",
          text: JSON.stringify(content, null, 2),
        },
      ],
    }
  }

  /**
   * Read API endpoints list
   */
  private async readApiEndpoints(apiId: string): Promise<{
    contents: Array<{
      uri: string
      mimeType: string
      text: string
    }>
  }> {
    const endpoints = await this.specStore.getEndpoints(apiId)
    if (!endpoints) {
      throw new Error(`API "${apiId}" not found`)
    }

    const content = {
      apiId,
      count: endpoints.length,
      endpoints: endpoints.map((ep) => ({
        endpointId: ep.endpointId,
        method: ep.method,
        path: ep.path,
        summary: ep.summary,
        tags: ep.tags,
        operationId: ep.operationId,
        detailsUri: `api://${apiId}/endpoint/${encodeURIComponent(ep.endpointId)}`,
      })),
    }

    return {
      contents: [
        {
          uri: `api://${apiId}/endpoints`,
          mimeType: "application/json",
          text: JSON.stringify(content, null, 2),
        },
      ],
    }
  }

  /**
   * Read endpoint details
   */
  private async readEndpointDetails(
    apiId: string,
    endpointId: string,
  ): Promise<{
    contents: Array<{
      uri: string
      mimeType: string
      text: string
    }>
  }> {
    const endpoint = await this.specStore.getEndpoint(apiId, endpointId)
    if (!endpoint) {
      throw new Error(`Endpoint "${endpointId}" not found in API "${apiId}"`)
    }

    // Format as markdown for easy reading
    const formatted = this.schemaFormatter.formatEndpoint(endpoint)
    const markdown = this.schemaFormatter.toMarkdown(formatted)

    return {
      contents: [
        {
          uri: `api://${apiId}/endpoint/${encodeURIComponent(endpointId)}`,
          mimeType: "text/markdown",
          text: markdown,
        },
      ],
    }
  }

  /**
   * Read dependency graph
   */
  private async readDependencyGraph(apiId: string): Promise<{
    contents: Array<{
      uri: string
      mimeType: string
      text: string
    }>
  }> {
    const graph = await this.graphStore.getGraph(apiId)
    if (!graph) {
      throw new Error(`Dependency graph not found for API "${apiId}"`)
    }

    // Build a more readable graph representation
    const content = {
      apiId: graph.apiId,
      summary: {
        nodeCount: graph.nodes.length,
        edgeCount: graph.edges.length,
      },
      nodes: graph.nodes.map((node) => ({
        endpointId: node.endpointId,
        method: node.method,
        path: node.path,
        providedFields: node.providedFields,
        requiredFields: node.requiredFields,
      })),
      edges: graph.edges.map((edge) => ({
        from: edge.from,
        to: edge.to,
        confidence: edge.confidence,
        fieldMapping: edge.fieldMapping,
        type: edge.type,
      })),
      // Group edges by target for easier understanding
      dependenciesPerEndpoint: this.groupDependencies(graph),
    }

    return {
      contents: [
        {
          uri: `api://${apiId}/graph`,
          mimeType: "application/json",
          text: JSON.stringify(content, null, 2),
        },
      ],
    }
  }

  /**
   * Count endpoints by HTTP method
   */
  private countByMethod(endpoints: Endpoint[]): Record<string, number> {
    const counts: Record<string, number> = {}
    for (const ep of endpoints) {
      counts[ep.method] = (counts[ep.method] ?? 0) + 1
    }
    return counts
  }

  /**
   * Count endpoints by tag
   */
  private countByTag(endpoints: Endpoint[]): Record<string, number> {
    const counts: Record<string, number> = {}
    for (const ep of endpoints) {
      for (const tag of ep.tags) {
        counts[tag] = (counts[tag] ?? 0) + 1
      }
    }
    return counts
  }

  /**
   * Group dependencies by target endpoint
   */
  private groupDependencies(
    graph: DependencyGraph,
  ): Record<string, Array<{ from: string; confidence: number; fields: string[] }>> {
    const groups: Record<string, Array<{ from: string; confidence: number; fields: string[] }>> = {}

    for (const edge of graph.edges) {
      if (!groups[edge.to]) {
        groups[edge.to] = []
      }
      groups[edge.to].push({
        from: edge.from,
        confidence: edge.confidence,
        fields: Object.values(edge.fieldMapping),
      })
    }

    return groups
  }
}

// Export singleton instance for convenience
let _defaultHandler: DynamicResourceHandler | null = null

export function getDynamicResourceHandler(dataDir?: string): DynamicResourceHandler {
  if (!_defaultHandler) {
    _defaultHandler = new DynamicResourceHandler(dataDir)
  }
  return _defaultHandler
}

export function resetDynamicResourceHandler(): void {
  _defaultHandler = null
}
