// Local embedder using @huggingface/transformers for browser-compatible embeddings

import { logger } from "../logger"
import type { Endpoint, EndpointEmbedding, IndexingResult, ParsedSpec } from "../types"

// The embedding model to use - all-MiniLM-L6-v2 produces 384-dimensional vectors
const DEFAULT_MODEL = "Xenova/all-MiniLM-L6-v2"

// Lazy-loaded pipeline to avoid loading model until needed
let embeddingPipeline: Awaited<ReturnType<typeof loadPipeline>> | null = null

/**
 * Load the embedding pipeline lazily
 */
async function loadPipeline() {
  // Dynamic import to avoid loading transformers at startup
  const { pipeline } = await import("@huggingface/transformers")
  return pipeline("feature-extraction", DEFAULT_MODEL, {
    dtype: "fp32", // Use float32 for better compatibility
    device: "cpu", // Use CPU (webgpu not available in node)
  })
}

/**
 * Get or initialize the embedding pipeline
 */
async function getEmbeddingPipeline() {
  if (!embeddingPipeline) {
    logger.info(`Loading embedding model: ${DEFAULT_MODEL}`)
    embeddingPipeline = await loadPipeline()
    logger.info("Embedding model loaded successfully")
  }
  return embeddingPipeline
}

/**
 * Dispose the embedding pipeline to free resources
 */
export async function dispose(): Promise<void> {
  if (embeddingPipeline) {
    // Attempt to dispose if method exists (it usually does on the sessions inside, but maybe not on pipeline directly)
    // For now we just null it out to allow GC
    const pipeline = embeddingPipeline as unknown as { dispose?: () => Promise<void> | void }
    if ("dispose" in pipeline && typeof pipeline.dispose === "function") {
      await pipeline.dispose()
    }
    embeddingPipeline = null
  }
}

/**
 * Generate embedding for a single text
 * Returns a 384-dimensional vector
 */
export async function embed(text: string): Promise<number[]> {
  const pipe = await getEmbeddingPipeline()
  const result = await pipe(text, { pooling: "mean", normalize: true })
  // Result is a Tensor, convert to array
  return Array.from(result.data as Float32Array)
}

/**
 * Generate embeddings for multiple texts (batch processing)
 */
export async function embedBatch(texts: string[]): Promise<number[][]> {
  const pipe = await getEmbeddingPipeline()
  const embeddings: number[][] = []

  // Process in batches for efficiency
  const batchSize = 32
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize)
    for (const text of batch) {
      const result = await pipe(text, { pooling: "mean", normalize: true })
      embeddings.push(Array.from(result.data as Float32Array))
    }
  }

  return embeddings
}

/**
 * Create embedding text from an endpoint
 * Combines method, path, summary, description, tags, and parameters
 */
export function createEndpointText(endpoint: Endpoint): string {
  const parts: string[] = []

  // Method and path (core identity)
  parts.push(`${endpoint.method.toUpperCase()} ${endpoint.path}`)

  // Summary and description (semantic meaning)
  if (endpoint.summary) {
    parts.push(endpoint.summary)
  }
  if (endpoint.description) {
    parts.push(endpoint.description)
  }

  // Tags (categorization)
  if (endpoint.tags && endpoint.tags.length > 0) {
    parts.push(`Tags: ${endpoint.tags.join(", ")}`)
  }

  // Operation ID
  if (endpoint.operationId) {
    parts.push(`Operation: ${endpoint.operationId}`)
  }

  // Parameters (functionality)
  if (endpoint.parameters && endpoint.parameters.length > 0) {
    const paramNames = endpoint.parameters.map((p) => p.name)
    parts.push(`Parameters: ${paramNames.join(", ")}`)
  }

  return parts.join("\n")
}

/**
 * Local embedder class for generating endpoint embeddings
 */
export class LocalEmbedder {
  private modelName: string

  constructor(modelName: string = DEFAULT_MODEL) {
    this.modelName = modelName
  }

  /**
   * Generate embeddings for a parsed spec
   */
  async indexSpec(apiId: string, parsedSpec: ParsedSpec): Promise<IndexingResult> {
    const startTime = Date.now()
    const embeddings: EndpointEmbedding[] = []

    logger.info(`Indexing ${parsedSpec.endpoints.length} endpoints for ${apiId}`)

    // Create texts for all endpoints
    const texts = parsedSpec.endpoints.map((endpoint) => createEndpointText(endpoint))

    // Generate embeddings in batch
    const vectors = await embedBatch(texts)

    // Combine results
    for (let i = 0; i < parsedSpec.endpoints.length; i++) {
      const endpoint = parsedSpec.endpoints[i]
      embeddings.push({
        apiId,
        endpointId: endpoint.endpointId,
        text: texts[i],
        vector: vectors[i],
        metadata: {
          method: endpoint.method,
          path: endpoint.path,
          summary: endpoint.summary,
          tags: endpoint.tags || [],
        },
      })
    }

    const elapsedMs = Date.now() - startTime
    logger.info(`Indexed ${embeddings.length} endpoints for ${apiId} in ${elapsedMs}ms`)

    return {
      apiId,
      endpointCount: embeddings.length,
      embeddings,
      indexedAt: new Date().toISOString(),
    }
  }

  /**
   * Generate a query embedding for semantic search
   */
  async embedQuery(query: string): Promise<number[]> {
    return embed(query)
  }

  /**
   * Get the model name being used
   */
  getModelName(): string {
    return this.modelName
  }

  /**
   * Get embedding dimension (384 for all-MiniLM-L6-v2)
   */
  getDimension(): number {
    return 384
  }
}

/**
 * Create a LocalEmbedder instance
 */
export function createEmbedder(modelName?: string): LocalEmbedder {
  return new LocalEmbedder(modelName)
}

/**
 * Compute cosine similarity between two vectors
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vector dimensions must match: ${a.length} vs ${b.length}`)
  }

  let dotProduct = 0
  let normA = 0
  let normB = 0

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB)
  if (denominator === 0) {
    return 0
  }

  return dotProduct / denominator
}
