// Graph expander for finding dependencies of endpoints

import { logger } from "../logger"
import type { GraphStore } from "../stores/graph-store"
import type { DependencyEdge, DependencyGraph, SearchResult } from "../types"

/**
 * Options for dependency expansion
 */
export interface ExpansionOptions {
  /** Maximum depth of dependency chain (default 3) */
  maxDepth?: number
  /** Minimum confidence threshold for dependencies */
  minConfidence?: number
  /** Include reverse dependencies (dependents) */
  includeReverse?: boolean
}

/**
 * Expanded endpoint with its dependencies
 */
export interface ExpandedEndpoint {
  /** The endpoint that was expanded */
  endpoint: SearchResult
  /** Direct dependencies (endpoints this one needs) */
  dependencies: ExpandedDependency[]
  /** Reverse dependencies (endpoints that need this one) */
  dependents: ExpandedDependency[]
  /** Depth in the expansion tree */
  depth: number
}

/**
 * A dependency with its edge information
 */
export interface ExpandedDependency {
  /** The endpoint ID of the dependency */
  endpointId: string
  /** Parameter that created this dependency */
  parameter: string
  /** Field that provides the parameter */
  field: string
  /** Dependency type */
  type: DependencyEdge["type"]
  /** Confidence score */
  confidence: number
}

/**
 * Result of dependency expansion
 */
export interface ExpansionResult {
  /** Original endpoints that were searched */
  roots: SearchResult[]
  /** All endpoints after expansion (including roots) */
  expanded: ExpandedEndpoint[]
  /** Ordered list of endpoint IDs for execution */
  executionOrder: string[]
  /** Total number of unique endpoints */
  totalEndpoints: number
}

/**
 * Graph expander for finding and ordering endpoint dependencies
 */
export class GraphExpander {
  private graphStore: GraphStore

  constructor(graphStore: GraphStore) {
    this.graphStore = graphStore
  }

  /**
   * Expand dependencies for a set of search results
   */
  expand(results: SearchResult[], options: ExpansionOptions = {}): ExpansionResult {
    const { maxDepth = 3, minConfidence = 0.5, includeReverse = false } = options

    logger.debug(`Expanding ${results.length} endpoints (maxDepth=${maxDepth})`)

    const visited = new Set<string>()
    const expanded: ExpandedEndpoint[] = []
    const queue: { result: SearchResult; depth: number }[] = results.map((r) => ({
      result: r,
      depth: 0,
    }))

    // BFS expansion
    while (queue.length > 0) {
      const item = queue.shift()
      if (!item) break

      const { result, depth } = item
      const key = `${result.apiId}:${result.endpointId}`

      if (visited.has(key)) continue
      visited.add(key)

      // Get dependencies for this endpoint
      const deps = this.graphStore.getDependencies(result.apiId, result.endpointId)
      const dependencies = deps
        .filter((d) => d.confidence >= minConfidence)
        .map((d) => ({
          endpointId: d.target,
          parameter: d.parameter,
          field: d.field,
          type: d.type,
          confidence: d.confidence,
        }))

      // Get dependents if requested
      let dependents: ExpandedDependency[] = []
      if (includeReverse) {
        const revDeps = this.graphStore.getDependents(result.apiId, result.endpointId)
        dependents = revDeps
          .filter((d) => d.confidence >= minConfidence)
          .map((d) => ({
            endpointId: d.source,
            parameter: d.parameter,
            field: d.field,
            type: d.type,
            confidence: d.confidence,
          }))
      }

      expanded.push({
        endpoint: result,
        dependencies,
        dependents,
        depth,
      })

      // Queue dependencies for further expansion if within depth
      if (depth < maxDepth) {
        for (const dep of dependencies) {
          const depKey = `${result.apiId}:${dep.endpointId}`
          if (!visited.has(depKey)) {
            queue.push({
              result: {
                apiId: result.apiId,
                endpointId: dep.endpointId,
                score: result.score * dep.confidence, // Decay score
                text: "",
                metadata: { method: "", path: "", summary: "", tags: [] },
              },
              depth: depth + 1,
            })
          }
        }
      }
    }

    // Compute execution order using topological sort
    const executionOrder = this.computeExecutionOrder(expanded)

    logger.debug(
      `Expanded to ${expanded.length} endpoints, execution order: ${executionOrder.length}`,
    )

    return {
      roots: results,
      expanded,
      executionOrder,
      totalEndpoints: expanded.length,
    }
  }

  /**
   * Compute topological execution order (dependencies first)
   */
  private computeExecutionOrder(expanded: ExpandedEndpoint[]): string[] {
    const graph = new Map<string, Set<string>>()
    const inDegree = new Map<string, number>()

    // Build adjacency list and in-degree count
    for (const ep of expanded) {
      const id = ep.endpoint.endpointId
      if (!graph.has(id)) {
        graph.set(id, new Set())
        inDegree.set(id, 0)
      }
    }

    for (const ep of expanded) {
      const id = ep.endpoint.endpointId
      for (const dep of ep.dependencies) {
        // dep.endpointId -> id (dependency must run before)
        if (!graph.has(dep.endpointId)) {
          graph.set(dep.endpointId, new Set())
          inDegree.set(dep.endpointId, 0)
        }
        graph.get(dep.endpointId)?.add(id)
        inDegree.set(id, (inDegree.get(id) ?? 0) + 1)
      }
    }

    // Kahn's algorithm
    const queue: string[] = []
    const result: string[] = []

    for (const [id, degree] of inDegree) {
      if (degree === 0) {
        queue.push(id)
      }
    }

    while (queue.length > 0) {
      const current = queue.shift()!
      result.push(current)

      for (const neighbor of graph.get(current) ?? []) {
        const newDegree = (inDegree.get(neighbor) ?? 1) - 1
        inDegree.set(neighbor, newDegree)
        if (newDegree === 0) {
          queue.push(neighbor)
        }
      }
    }

    // Handle cycles (add remaining nodes)
    for (const id of graph.keys()) {
      if (!result.includes(id)) {
        result.push(id)
      }
    }

    return result
  }

  /**
   * Get full dependency graph for an API
   */
  getGraph(apiId: string): DependencyGraph | null {
    return this.graphStore.getGraph(apiId)
  }

  /**
   * Find all endpoints that can provide a specific field
   */
  findProviders(apiId: string, fieldName: string): string[] {
    const nodes = this.graphStore.findProviders(apiId, fieldName)
    return nodes.map((n) => n.endpointId)
  }
}

/**
 * Create a GraphExpander instance
 */
export function createGraphExpander(graphStore: GraphStore): GraphExpander {
  return new GraphExpander(graphStore)
}
