// Vector search for finding semantically similar endpoints

import { LocalEmbedder } from "../ingestion/embedder"
import { logger } from "../logger"
import type { VectorStore } from "../stores/vector-store"
import type { SearchResult } from "../types"

/**
 * Search options for finding endpoints
 */
export interface SearchOptions {
  /** Specific APIs to search (all if omitted) */
  apiIds?: string[]
  /** Maximum number of results */
  topK?: number
  /** Minimum similarity threshold (0-1) */
  threshold?: number
  /** Include metadata in results */
  includeMetadata?: boolean
}

/**
 * Vector search service for finding endpoints by semantic similarity
 */
export class VectorSearch {
  private vectorStore: VectorStore
  private embedder: LocalEmbedder

  constructor(vectorStore: VectorStore, embedder?: LocalEmbedder) {
    this.vectorStore = vectorStore
    this.embedder = embedder ?? new LocalEmbedder()
  }

  /**
   * Search for endpoints matching a natural language query
   */
  async search(query: string, options: SearchOptions = {}): Promise<SearchResult[]> {
    const { topK = 10, threshold = 0.3, apiIds } = options

    logger.debug(`Searching for: "${query}" (topK=${topK}, threshold=${threshold})`)

    // Generate embedding for query
    const queryVector = await this.embedder.embedQuery(query)

    // Search vector store
    const results = this.vectorStore.search(queryVector, {
      apiIds,
      topK,
      threshold,
    })

    logger.debug(`Found ${results.length} results for query: "${query}"`)

    return results
  }

  /**
   * Search within a single API
   */
  async searchApi(apiId: string, query: string, topK = 10): Promise<SearchResult[]> {
    return this.search(query, { apiIds: [apiId], topK })
  }

  /**
   * Find endpoints by tag
   */
  findByTag(apiId: string, tag: string): SearchResult[] {
    const embeddings = this.vectorStore.getEmbeddings(apiId)
    if (!embeddings) {
      return []
    }

    return embeddings
      .filter((e) => e.metadata.tags.includes(tag))
      .map((e) => ({
        apiId: e.apiId,
        endpointId: e.endpointId,
        score: 1.0, // Exact tag match
        text: e.text,
        metadata: e.metadata,
      }))
  }

  /**
   * Find endpoints by method
   */
  findByMethod(apiId: string, method: string): SearchResult[] {
    const embeddings = this.vectorStore.getEmbeddings(apiId)
    if (!embeddings) {
      return []
    }

    const normalizedMethod = method.toLowerCase()
    return embeddings
      .filter((e) => e.metadata.method.toLowerCase() === normalizedMethod)
      .map((e) => ({
        apiId: e.apiId,
        endpointId: e.endpointId,
        score: 1.0,
        text: e.text,
        metadata: e.metadata,
      }))
  }

  /**
   * Get the embedder for direct use
   */
  getEmbedder(): LocalEmbedder {
    return this.embedder
  }
}

/**
 * Create a VectorSearch instance
 */
export function createVectorSearch(
  vectorStore: VectorStore,
  embedder?: LocalEmbedder,
): VectorSearch {
  return new VectorSearch(vectorStore, embedder)
}
