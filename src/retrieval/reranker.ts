// Reranker for prioritizing endpoints based on multiple signals

import { logger } from "../logger"
import type { DependencyNode, SearchResult } from "../types"

/**
 * Options for reranking
 */
export interface RerankOptions {
  /** Weight for semantic similarity score (0-1) */
  similarityWeight?: number
  /** Weight for method matching (0-1) */
  methodWeight?: number
  /** Weight for exact path matching (0-1) */
  pathWeight?: number
  /** Weight for tag relevance (0-1) */
  tagWeight?: number
  /** Boost for specific HTTP methods */
  methodBoosts?: Record<string, number>
  /** Required tags to boost */
  requiredTags?: string[]
}

/**
 * Reranked result with component scores
 */
export interface RerankedResult extends SearchResult {
  /** Original similarity score */
  originalScore: number
  /** Final reranked score */
  rerankedScore: number
  /** Score breakdown */
  scoreBreakdown: {
    similarity: number
    method: number
    path: number
    tag: number
  }
}

/**
 * Reranker for prioritizing search results
 */
export class Reranker {
  private defaultOptions: Required<RerankOptions> = {
    similarityWeight: 0.6,
    methodWeight: 0.15,
    pathWeight: 0.15,
    tagWeight: 0.1,
    methodBoosts: {
      get: 1.0,
      post: 0.9,
      put: 0.8,
      patch: 0.8,
      delete: 0.7,
    },
    requiredTags: [],
  }

  /**
   * Rerank search results based on multiple signals
   */
  rerank(results: SearchResult[], query: string, options: RerankOptions = {}): RerankedResult[] {
    const opts = { ...this.defaultOptions, ...options }
    const { similarityWeight, methodWeight, pathWeight, tagWeight } = opts

    logger.debug(`Reranking ${results.length} results for query: "${query}"`)

    // Extract keywords from query
    const queryKeywords = this.extractKeywords(query)
    const queryMethod = this.detectMethod(query)
    const queryTags = this.detectTags(query)

    const reranked = results.map((result) => {
      // Similarity score (already normalized 0-1)
      const similarityScore = result.score

      // Method score
      const methodScore = this.computeMethodScore(
        result.metadata.method,
        queryMethod,
        opts.methodBoosts,
      )

      // Path relevance score
      const pathScore = this.computePathScore(result.metadata.path, queryKeywords)

      // Tag relevance score
      const tagScore = this.computeTagScore(result.metadata.tags, queryTags, opts.requiredTags)

      // Weighted combination
      const rerankedScore =
        similarityScore * similarityWeight +
        methodScore * methodWeight +
        pathScore * pathWeight +
        tagScore * tagWeight

      return {
        ...result,
        originalScore: result.score,
        rerankedScore,
        score: rerankedScore, // Override score for sorting
        scoreBreakdown: {
          similarity: similarityScore,
          method: methodScore,
          path: pathScore,
          tag: tagScore,
        },
      }
    })

    // Sort by reranked score
    reranked.sort((a, b) => b.rerankedScore - a.rerankedScore)

    logger.debug(`Reranking complete, top result: ${reranked[0]?.endpointId}`)

    return reranked
  }

  /**
   * Diversify results by reducing redundancy
   */
  diversify(
    results: RerankedResult[],
    options: { maxPerTag?: number; maxPerPath?: number } = {},
  ): RerankedResult[] {
    const { maxPerTag = 3, maxPerPath = 2 } = options

    const tagCounts = new Map<string, number>()
    const pathPrefixCounts = new Map<string, number>()
    const diversified: RerankedResult[] = []

    for (const result of results) {
      // Check tag limits
      const overTagLimit = result.metadata.tags.some((tag) => {
        const count = tagCounts.get(tag) ?? 0
        return count >= maxPerTag
      })

      // Check path prefix limits
      const pathPrefix = result.metadata.path.split("/").slice(0, 2).join("/")
      const pathCount = pathPrefixCounts.get(pathPrefix) ?? 0
      const overPathLimit = pathCount >= maxPerPath

      if (!overTagLimit && !overPathLimit) {
        diversified.push(result)

        // Update counts
        for (const tag of result.metadata.tags) {
          tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
        }
        pathPrefixCounts.set(pathPrefix, pathCount + 1)
      }
    }

    return diversified
  }

  /**
   * Filter by provider capabilities
   */
  filterByProviders(
    results: RerankedResult[],
    providers: DependencyNode[],
    _requiredParams: string[],
  ): RerankedResult[] {
    const providedFields = new Set<string>()
    for (const provider of providers) {
      for (const field of provider.returnedFields) {
        providedFields.add(field.toLowerCase())
      }
    }

    return results.filter((_result) => {
      // Keep results that don't need any specific params
      // or have all required params available
      // This is a simplified check - full implementation would parse endpoint schema
      return true // For now, pass all through
    })
  }

  /**
   * Extract keywords from query
   */
  private extractKeywords(query: string): string[] {
    const stopWords = new Set([
      "a",
      "an",
      "the",
      "to",
      "from",
      "for",
      "with",
      "and",
      "or",
      "in",
      "on",
      "at",
      "by",
      "of",
      "get",
      "list",
      "find",
      "create",
      "update",
      "delete",
      "all",
      "new",
    ])

    return query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 2 && !stopWords.has(w))
  }

  /**
   * Detect HTTP method from query
   */
  private detectMethod(query: string): string | null {
    const lower = query.toLowerCase()

    if (
      lower.includes("create") ||
      lower.includes("add") ||
      lower.includes("new") ||
      lower.includes("post")
    ) {
      return "post"
    }
    if (lower.includes("update") || lower.includes("modify") || lower.includes("change")) {
      return "put"
    }
    if (lower.includes("delete") || lower.includes("remove")) {
      return "delete"
    }
    if (
      lower.includes("get") ||
      lower.includes("list") ||
      lower.includes("find") ||
      lower.includes("search")
    ) {
      return "get"
    }

    return null
  }

  /**
   * Detect tags from query
   */
  private detectTags(query: string): string[] {
    const keywords = this.extractKeywords(query)
    // Tags are typically plural nouns - this is a simplified heuristic
    return keywords.filter((k) => k.length > 3)
  }

  /**
   * Compute method matching score
   */
  private computeMethodScore(
    resultMethod: string,
    queryMethod: string | null,
    methodBoosts: Record<string, number>,
  ): number {
    const normalizedMethod = resultMethod.toLowerCase()

    if (queryMethod) {
      // When a specific method is detected in query
      if (normalizedMethod === queryMethod) {
        return 1.0 // Exact match bonus
      }
      // Penalize non-matching methods when intent is clear
      return 0.3
    }

    // No specific method detected - use general boosts
    return methodBoosts[normalizedMethod] ?? 0.5
  }

  /**
   * Compute path relevance score
   */
  private computePathScore(path: string, keywords: string[]): number {
    if (keywords.length === 0) return 0.5

    const pathLower = path.toLowerCase()
    const pathSegments = pathLower.split("/").filter((s) => s && !s.startsWith("{"))

    let matches = 0
    for (const keyword of keywords) {
      for (const segment of pathSegments) {
        if (segment.includes(keyword) || keyword.includes(segment)) {
          matches++
          break
        }
      }
    }

    return matches / keywords.length
  }

  /**
   * Compute tag relevance score
   */
  private computeTagScore(
    resultTags: string[],
    queryTags: string[],
    requiredTags: string[],
  ): number {
    if (resultTags.length === 0) return 0.5

    const normalizedResultTags = resultTags.map((t) => t.toLowerCase())

    // Check required tags
    if (requiredTags.length > 0) {
      const hasRequired = requiredTags.some((rt) => normalizedResultTags.includes(rt.toLowerCase()))
      if (hasRequired) return 1.0
    }

    // Check query tag overlap
    if (queryTags.length === 0) return 0.5

    let matches = 0
    for (const qt of queryTags) {
      for (const rt of normalizedResultTags) {
        if (rt.includes(qt) || qt.includes(rt)) {
          matches++
          break
        }
      }
    }

    return matches > 0 ? 0.5 + (matches / queryTags.length) * 0.5 : 0.5
  }
}

/**
 * Create a Reranker instance
 */
export function createReranker(): Reranker {
  return new Reranker()
}
