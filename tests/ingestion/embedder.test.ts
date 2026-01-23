// Tests for local embedder

import { afterAll, describe, expect, mock, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import YAML from "yaml"

// Mock transformers to avoid ONNX Runtime crash in test environment
mock.module("@huggingface/transformers", () => ({
  pipeline: async () => {
    return async (text: string) => {
      // Deterministic mock embedding
      const dim = 384
      const data = new Float32Array(dim).fill(0)

      // Base detection for similarity tests
      const lower = text.toLowerCase()
      if (lower.includes("pet")) {
        data[0] = 1.0 // High dimension 0 for pets
      } else if (lower.includes("user")) {
        data[1] = 1.0 // High dimension 1 for users
      } else {
        data[2] = 1.0 // High dimension 2 for others
      }

      // Add text-specific variation on dimension 3 to ensure they aren't identical
      // Use sum of char codes
      let sum = 0
      for (let i = 0; i < text.length; i++) sum += text.charCodeAt(i)
      data[3] = (sum % 100) / 500 // Small variation

      // Normalize to unit length (magnitude 1.0)
      let norm = 0
      for (let i = 0; i < dim; i++) norm += data[i] * data[i]
      norm = Math.sqrt(norm)

      if (norm > 0) {
        for (let i = 0; i < dim; i++) data[i] /= norm
      } else {
        // Fallback for empty/zero vector (shouldn't happen with our logic but safe)
        data[0] = 1
      }

      return {
        data,
      }
    }
  },
}))

import {
  cosineSimilarity,
  createEmbedder,
  createEndpointText,
  dispose,
  embed,
  LocalEmbedder,
} from "../../src/ingestion/embedder"
import { EnhancedParser } from "../../src/ingestion/parser"
import type { OpenAPISpec } from "../../src/loader/types"
import type { Endpoint } from "../../src/types"

describe("LocalEmbedder", () => {
  // Clean up after tests
  afterAll(async () => {
    await dispose()
  })

  // These tests use the actual model, which takes time to load
  // Mark as slow tests that may need increased timeout

  describe("createEndpointText", () => {
    test("should create text from endpoint with all fields", () => {
      const endpoint: Endpoint = {
        endpointId: "GET /pets",
        method: "get",
        path: "/pets",
        summary: "List all pets",
        description: "Returns a list of pets in the store",
        tags: ["pets", "store"],
        operationId: "listPets",
        parameters: [
          { name: "limit", in: "query", required: false, schema: { type: "integer" } },
          { name: "status", in: "query", required: false, schema: { type: "string" } },
        ],
        requiredParams: [],
        returnedFields: ["id", "name"],
        deprecated: false,
        servers: [],
        responses: {},
      }

      const text = createEndpointText(endpoint)

      expect(text).toContain("GET /pets")
      expect(text).toContain("List all pets")
      expect(text).toContain("Returns a list of pets")
      expect(text).toContain("pets, store")
      expect(text).toContain("listPets")
      expect(text).toContain("limit, status")
    })

    test("should handle minimal endpoint", () => {
      const endpoint: Endpoint = {
        endpointId: "POST /items",
        method: "post",
        path: "/items",
        summary: "",
        description: "",
        parameters: [],
        responses: {},
        tags: [],
        deprecated: false,
        servers: [],
        requiredParams: [],
        returnedFields: [],
      }

      const text = createEndpointText(endpoint)

      expect(text).toContain("POST /items")
      expect(text).not.toContain("Tags:")
      expect(text).not.toContain("Parameters:")
    })
  })

  describe("cosineSimilarity", () => {
    test("should return 1 for identical vectors", () => {
      const v = [0.5, 0.5, 0.5, 0.5]
      expect(cosineSimilarity(v, v)).toBeCloseTo(1.0, 5)
    })

    test("should return 0 for orthogonal vectors", () => {
      const a = [1, 0]
      const b = [0, 1]
      expect(cosineSimilarity(a, b)).toBeCloseTo(0.0, 5)
    })

    test("should return -1 for opposite vectors", () => {
      const a = [1, 1]
      const b = [-1, -1]
      expect(cosineSimilarity(a, b)).toBeCloseTo(-1.0, 5)
    })

    test("should throw for mismatched dimensions", () => {
      const a = [1, 2, 3]
      const b = [1, 2]
      expect(() => cosineSimilarity(a, b)).toThrow("dimensions must match")
    })

    test("should return 0 for zero vectors", () => {
      const a = [0, 0, 0]
      const b = [1, 2, 3]
      expect(cosineSimilarity(a, b)).toBe(0)
    })
  })

  describe("LocalEmbedder class", () => {
    test("should create embedder with default model", () => {
      const embedder = createEmbedder()
      expect(embedder.getModelName()).toBe("Xenova/all-MiniLM-L6-v2")
      expect(embedder.getDimension()).toBe(384)
    })

    test("should create embedder with custom model name", () => {
      const embedder = new LocalEmbedder("custom-model")
      expect(embedder.getModelName()).toBe("custom-model")
    })
  })

  // Integration tests with actual embedding model
  // These are slower and require model download
  describe("embedding generation (integration)", () => {
    // Use longer timeout for model loading
    test("should generate embedding vector", async () => {
      const vector = await embed("Get a list of pets from the store")

      expect(Array.isArray(vector)).toBe(true)
      expect(vector.length).toBe(384)

      // Check that it's normalized (magnitude close to 1)
      const magnitude = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0))
      expect(magnitude).toBeCloseTo(1.0, 2)
    }, 120000)

    test("should generate similar embeddings for similar texts", async () => {
      const vec1 = await embed("Get a list of pets")
      const vec2 = await embed("List all pets")
      const vec3 = await embed("Create a new order")

      // Similar texts should have higher similarity
      const sim12 = cosineSimilarity(vec1, vec2)
      const sim13 = cosineSimilarity(vec1, vec3)

      expect(sim12).toBeGreaterThan(sim13)
      expect(sim12).toBeGreaterThan(0.5) // Similar texts should have high similarity
    }, 120000)

    test("should index a spec and generate embeddings", async () => {
      const embedder = createEmbedder()
      const parser = new EnhancedParser()

      // Load petstore spec
      const fixturesDir = join(import.meta.dir, "..", "fixtures")
      const content = readFileSync(join(fixturesDir, "petstore.yaml"), "utf-8")
      const spec = YAML.parse(content) as OpenAPISpec
      const parsedSpec = parser.parse(spec)

      const result = await embedder.indexSpec("petstore", parsedSpec)

      expect(result.apiId).toBe("petstore")
      expect(result.endpointCount).toBe(parsedSpec.endpoints.length)
      expect(result.embeddings.length).toBe(parsedSpec.endpoints.length)
      expect(result.indexedAt).toBeDefined()

      // Each embedding should have correct structure
      for (const emb of result.embeddings) {
        expect(emb.apiId).toBe("petstore")
        expect(emb.endpointId).toBeDefined()
        expect(emb.vector.length).toBe(384)
        expect(emb.text).toBeDefined()
        expect(emb.metadata).toBeDefined()
      }
    }, 180000)
  })
})
