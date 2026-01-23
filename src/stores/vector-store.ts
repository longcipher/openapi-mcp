// Vector store for persisting and searching endpoint embeddings

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { cosineSimilarity } from "../ingestion/embedder"
import { logger } from "../logger"
import type { EndpointEmbedding, SearchResult } from "../types"

/**
 * Storage for endpoint embeddings with similarity search.
 * Uses in-memory search with cosine similarity for efficiency.
 */
export class VectorStore {
  private baseDir: string
  private vectorsDir: string
  private embeddings: Map<string, EndpointEmbedding[]> = new Map()
  private loaded: Set<string> = new Set()

  constructor(baseDir?: string) {
    this.baseDir = baseDir ?? join(homedir(), ".openapi-mcp")
    this.vectorsDir = join(this.baseDir, "vectors")
    this.ensureDirectories()
  }

  private ensureDirectories(): void {
    if (!existsSync(this.vectorsDir)) {
      mkdirSync(this.vectorsDir, { recursive: true })
    }
  }

  /**
   * Store embeddings for an API
   */
  storeEmbeddings(apiId: string, embeddings: EndpointEmbedding[]): void {
    // Store in memory
    this.embeddings.set(apiId, embeddings)
    this.loaded.add(apiId)

    // Persist to disk
    const filePath = join(this.vectorsDir, `${apiId}.json`)
    writeFileSync(filePath, JSON.stringify(embeddings, null, 2), "utf-8")

    logger.info(`Stored ${embeddings.length} embeddings for ${apiId}`)
  }

  /**
   * Load embeddings from disk if not already loaded
   */
  private loadEmbeddings(apiId: string): EndpointEmbedding[] | null {
    // Return from cache if already loaded
    if (this.loaded.has(apiId)) {
      return this.embeddings.get(apiId) || null
    }

    // Try to load from disk
    const filePath = join(this.vectorsDir, `${apiId}.json`)
    if (!existsSync(filePath)) {
      return null
    }

    const content = readFileSync(filePath, "utf-8")
    const embeddings = JSON.parse(content) as EndpointEmbedding[]

    // Cache in memory
    this.embeddings.set(apiId, embeddings)
    this.loaded.add(apiId)

    return embeddings
  }

  /**
   * Get embeddings for an API
   */
  getEmbeddings(apiId: string): EndpointEmbedding[] | null {
    return this.loadEmbeddings(apiId)
  }

  /**
   * Check if embeddings exist for an API
   */
  hasEmbeddings(apiId: string): boolean {
    if (this.loaded.has(apiId)) {
      return true
    }
    const filePath = join(this.vectorsDir, `${apiId}.json`)
    return existsSync(filePath)
  }

  /**
   * Delete embeddings for an API
   */
  deleteEmbeddings(apiId: string): boolean {
    const filePath = join(this.vectorsDir, `${apiId}.json`)

    // Remove from cache
    this.embeddings.delete(apiId)
    this.loaded.delete(apiId)

    if (!existsSync(filePath)) {
      return false
    }

    rmSync(filePath)
    logger.info(`Deleted embeddings for ${apiId}`)
    return true
  }

  /**
   * List all APIs with stored embeddings
   */
  listApis(): string[] {
    if (!existsSync(this.vectorsDir)) {
      return []
    }

    return readdirSync(this.vectorsDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.replace(".json", ""))
  }

  /**
   * Search for similar endpoints across one or more APIs
   * @param queryVector - Query embedding vector
   * @param options - Search options
   * @returns Ranked list of search results
   */
  search(
    queryVector: number[],
    options: {
      apiIds?: string[]
      topK?: number
      threshold?: number
    } = {},
  ): SearchResult[] {
    const { apiIds, topK = 10, threshold = 0.0 } = options

    // Determine which APIs to search
    const targetApis = apiIds ?? this.listApis()

    // Collect all results
    const results: SearchResult[] = []

    for (const apiId of targetApis) {
      const embeddings = this.loadEmbeddings(apiId)
      if (!embeddings) {
        continue
      }

      for (const emb of embeddings) {
        const score = cosineSimilarity(queryVector, emb.vector)

        if (score >= threshold) {
          results.push({
            apiId: emb.apiId,
            endpointId: emb.endpointId,
            score,
            text: emb.text,
            metadata: emb.metadata,
          })
        }
      }
    }

    // Sort by score descending and take top K
    results.sort((a, b) => b.score - a.score)
    return results.slice(0, topK)
  }

  /**
   * Search within a single API
   */
  searchApi(apiId: string, queryVector: number[], topK = 10): SearchResult[] {
    return this.search(queryVector, { apiIds: [apiId], topK })
  }

  /**
   * Get a specific embedding by endpoint ID
   */
  getEmbedding(apiId: string, endpointId: string): EndpointEmbedding | null {
    const embeddings = this.loadEmbeddings(apiId)
    if (!embeddings) {
      return null
    }

    return embeddings.find((e) => e.endpointId === endpointId) ?? null
  }

  /**
   * Get statistics about stored embeddings
   */
  getStats(): {
    totalApis: number
    totalEmbeddings: number
    dimension: number | null
  } {
    const apiIds = this.listApis()
    let totalEmbeddings = 0
    let dimension: number | null = null

    for (const apiId of apiIds) {
      const embeddings = this.loadEmbeddings(apiId)
      if (embeddings && embeddings.length > 0) {
        totalEmbeddings += embeddings.length
        if (dimension === null && embeddings[0].vector) {
          dimension = embeddings[0].vector.length
        }
      }
    }

    return {
      totalApis: apiIds.length,
      totalEmbeddings,
      dimension,
    }
  }

  /**
   * Load all embeddings into memory (for faster search)
   */
  preloadAll(): void {
    for (const apiId of this.listApis()) {
      this.loadEmbeddings(apiId)
    }
  }

  /**
   * Clear all stored embeddings
   */
  clear(): void {
    this.embeddings.clear()
    this.loaded.clear()

    if (existsSync(this.vectorsDir)) {
      rmSync(this.vectorsDir, { recursive: true })
      mkdirSync(this.vectorsDir, { recursive: true })
    }
  }
}

/**
 * Create a VectorStore instance
 */
export function createVectorStore(baseDir?: string): VectorStore {
  return new VectorStore(baseDir)
}
