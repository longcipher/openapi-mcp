// Graph store for persisting dependency graphs to disk

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { logger } from "../logger"
import type { DependencyGraph } from "../types"

/**
 * Storage for dependency graphs.
 * Persists graphs to JSON files for retrieval during workflow expansion.
 */
export class GraphStore {
  private baseDir: string
  private graphsDir: string

  constructor(baseDir?: string) {
    this.baseDir = baseDir ?? join(homedir(), ".openapi-mcp")
    this.graphsDir = join(this.baseDir, "graphs")
    this.ensureDirectories()
  }

  private ensureDirectories(): void {
    if (!existsSync(this.graphsDir)) {
      mkdirSync(this.graphsDir, { recursive: true })
    }
  }

  /**
   * Store a dependency graph for an API
   */
  storeGraph(graph: DependencyGraph): void {
    const filePath = join(this.graphsDir, `${graph.apiId}.json`)
    writeFileSync(filePath, JSON.stringify(graph, null, 2), "utf-8")
    logger.debug(
      `Stored dependency graph for ${graph.apiId}: ${graph.nodes.length} nodes, ${graph.edges.length} edges`,
    )
  }

  /**
   * Get a dependency graph for an API
   */
  getGraph(apiId: string): DependencyGraph | null {
    const filePath = join(this.graphsDir, `${apiId}.json`)
    if (!existsSync(filePath)) {
      return null
    }

    const content = readFileSync(filePath, "utf-8")
    return JSON.parse(content) as DependencyGraph
  }

  /**
   * Check if a graph exists for an API
   */
  hasGraph(apiId: string): boolean {
    const filePath = join(this.graphsDir, `${apiId}.json`)
    return existsSync(filePath)
  }

  /**
   * Delete a graph for an API
   */
  deleteGraph(apiId: string): boolean {
    const filePath = join(this.graphsDir, `${apiId}.json`)
    if (!existsSync(filePath)) {
      return false
    }

    rmSync(filePath)
    logger.info(`Deleted dependency graph for ${apiId}`)
    return true
  }

  /**
   * List all APIs with stored graphs
   */
  listGraphs(): string[] {
    if (!existsSync(this.graphsDir)) {
      return []
    }

    return readdirSync(this.graphsDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.replace(".json", ""))
  }

  /**
   * Get dependencies for a specific endpoint
   * Returns the edges where the endpoint is the source (depends on others)
   */
  getDependencies(apiId: string, endpointId: string): DependencyGraph["edges"] {
    const graph = this.getGraph(apiId)
    if (!graph) {
      return []
    }

    return graph.edges.filter((e) => e.source === endpointId)
  }

  /**
   * Get dependents for a specific endpoint
   * Returns the edges where the endpoint is the target (others depend on it)
   */
  getDependents(apiId: string, endpointId: string): DependencyGraph["edges"] {
    const graph = this.getGraph(apiId)
    if (!graph) {
      return []
    }

    return graph.edges.filter((e) => e.target === endpointId)
  }

  /**
   * Get the node info for a specific endpoint
   */
  getNode(apiId: string, endpointId: string): DependencyGraph["nodes"][number] | null {
    const graph = this.getGraph(apiId)
    if (!graph) {
      return null
    }

    return graph.nodes.find((n) => n.endpointId === endpointId) ?? null
  }

  /**
   * Get all endpoints that provide a specific field
   * Useful for finding providers during workflow expansion
   */
  findProviders(apiId: string, fieldName: string): DependencyGraph["nodes"] {
    const graph = this.getGraph(apiId)
    if (!graph) {
      return []
    }

    // Find nodes that return the specified field
    return graph.nodes.filter((node) =>
      node.returnedFields.some((field) => field === fieldName || field.endsWith(`.${fieldName}`)),
    )
  }

  /**
   * Get statistics about stored graphs
   */
  getStats(): { totalGraphs: number; totalNodes: number; totalEdges: number } {
    const apiIds = this.listGraphs()
    let totalNodes = 0
    let totalEdges = 0

    for (const apiId of apiIds) {
      const graph = this.getGraph(apiId)
      if (graph) {
        totalNodes += graph.nodes.length
        totalEdges += graph.edges.length
      }
    }

    return {
      totalGraphs: apiIds.length,
      totalNodes,
      totalEdges,
    }
  }

  /**
   * Clear all stored graphs (useful for testing)
   */
  clear(): void {
    if (existsSync(this.graphsDir)) {
      rmSync(this.graphsDir, { recursive: true })
      mkdirSync(this.graphsDir, { recursive: true })
    }
  }
}

/**
 * Create a GraphStore instance with default configuration
 */
export function createGraphStore(baseDir?: string): GraphStore {
  return new GraphStore(baseDir)
}
