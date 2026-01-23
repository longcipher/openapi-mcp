// Tests for vector store

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { VectorStore } from "../../src/stores/vector-store"
import type { EndpointEmbedding } from "../../src/types"

describe("VectorStore", () => {
  let store: VectorStore
  let testDir: string

  beforeEach(() => {
    testDir = join(
      tmpdir(),
      `vector-store-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    )
    store = new VectorStore(testDir)
  })

  afterEach(() => {
    try {
      rmSync(testDir, { recursive: true, force: true })
    } catch {
      // Ignore cleanup errors
    }
  })

  // Helper to create test embeddings with normalized vectors
  function createTestEmbeddings(apiId: string): EndpointEmbedding[] {
    // Create orthogonal unit vectors for distinct endpoints
    return [
      {
        apiId,
        endpointId: "GET /pets",
        text: "GET /pets\nList all pets",
        vector: normalize([1, 0, 0, 0]), // Unit vector
        metadata: { method: "get", path: "/pets", summary: "List all pets", tags: ["pets"] },
      },
      {
        apiId,
        endpointId: "POST /pets",
        text: "POST /pets\nCreate a pet",
        vector: normalize([0, 1, 0, 0]),
        metadata: { method: "post", path: "/pets", summary: "Create a pet", tags: ["pets"] },
      },
      {
        apiId,
        endpointId: "GET /orders",
        text: "GET /orders\nList orders",
        vector: normalize([0, 0, 1, 0]),
        metadata: { method: "get", path: "/orders", summary: "List orders", tags: ["orders"] },
      },
    ]
  }

  // Normalize a vector to unit length
  function normalize(v: number[]): number[] {
    const magnitude = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0))
    return v.map((x) => x / magnitude)
  }

  describe("storeEmbeddings", () => {
    test("should store embeddings", () => {
      const embeddings = createTestEmbeddings("petstore")
      store.storeEmbeddings("petstore", embeddings)

      const retrieved = store.getEmbeddings("petstore")
      expect(retrieved).toEqual(embeddings)
    })

    test("should persist embeddings to disk", () => {
      const embeddings = createTestEmbeddings("petstore")
      store.storeEmbeddings("petstore", embeddings)

      // Create new store instance
      const store2 = new VectorStore(testDir)
      const retrieved = store2.getEmbeddings("petstore")
      expect(retrieved).toEqual(embeddings)
    })
  })

  describe("getEmbeddings", () => {
    test("should return null for non-existent API", () => {
      expect(store.getEmbeddings("nonexistent")).toBeNull()
    })

    test("should return stored embeddings", () => {
      const embeddings = createTestEmbeddings("petstore")
      store.storeEmbeddings("petstore", embeddings)

      const result = store.getEmbeddings("petstore")
      expect(result?.length).toBe(3)
    })
  })

  describe("hasEmbeddings", () => {
    test("should return false for non-existent API", () => {
      expect(store.hasEmbeddings("nonexistent")).toBe(false)
    })

    test("should return true for existing API", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))
      expect(store.hasEmbeddings("petstore")).toBe(true)
    })
  })

  describe("deleteEmbeddings", () => {
    test("should delete embeddings", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))
      const result = store.deleteEmbeddings("petstore")

      expect(result).toBe(true)
      expect(store.hasEmbeddings("petstore")).toBe(false)
    })

    test("should return false for non-existent API", () => {
      expect(store.deleteEmbeddings("nonexistent")).toBe(false)
    })
  })

  describe("listApis", () => {
    test("should return empty list initially", () => {
      expect(store.listApis()).toEqual([])
    })

    test("should return all stored APIs", () => {
      store.storeEmbeddings("api1", createTestEmbeddings("api1"))
      store.storeEmbeddings("api2", createTestEmbeddings("api2"))

      const apis = store.listApis()
      expect(apis.sort()).toEqual(["api1", "api2"])
    })
  })

  describe("search", () => {
    test("should find exact match with highest score", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))

      // Query with same vector as GET /pets
      const queryVector = normalize([1, 0, 0, 0])
      const results = store.search(queryVector)

      expect(results.length).toBeGreaterThan(0)
      expect(results[0].endpointId).toBe("GET /pets")
      expect(results[0].score).toBeCloseTo(1.0, 5)
    })

    test("should rank similar vectors higher", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))

      // Query similar to GET /pets but not exact
      const queryVector = normalize([0.9, 0.1, 0, 0])
      const results = store.search(queryVector)

      expect(results[0].endpointId).toBe("GET /pets")
      expect(results[0].score).toBeGreaterThan(0.9)
    })

    test("should respect topK limit", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))

      const queryVector = normalize([1, 1, 1, 1])
      const results = store.search(queryVector, { topK: 2 })

      expect(results.length).toBe(2)
    })

    test("should filter by threshold", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))

      // Query orthogonal to all but one
      const queryVector = normalize([1, 0, 0, 0])
      const results = store.search(queryVector, { threshold: 0.99 })

      expect(results.length).toBe(1)
      expect(results[0].endpointId).toBe("GET /pets")
    })

    test("should search across multiple APIs", () => {
      store.storeEmbeddings("api1", createTestEmbeddings("api1"))
      store.storeEmbeddings("api2", createTestEmbeddings("api2"))

      const queryVector = normalize([1, 0, 0, 0])
      const results = store.search(queryVector)

      // Should find matches from both APIs
      const api1Results = results.filter((r) => r.apiId === "api1")
      const api2Results = results.filter((r) => r.apiId === "api2")

      expect(api1Results.length).toBeGreaterThan(0)
      expect(api2Results.length).toBeGreaterThan(0)
    })

    test("should filter to specific APIs", () => {
      store.storeEmbeddings("api1", createTestEmbeddings("api1"))
      store.storeEmbeddings("api2", createTestEmbeddings("api2"))

      const queryVector = normalize([1, 0, 0, 0])
      const results = store.search(queryVector, { apiIds: ["api1"] })

      expect(results.every((r) => r.apiId === "api1")).toBe(true)
    })
  })

  describe("searchApi", () => {
    test("should search within single API", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))

      const queryVector = normalize([1, 0, 0, 0])
      const results = store.searchApi("petstore", queryVector)

      expect(results.every((r) => r.apiId === "petstore")).toBe(true)
    })
  })

  describe("getEmbedding", () => {
    test("should get specific embedding", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))

      const emb = store.getEmbedding("petstore", "GET /pets")
      expect(emb).toBeDefined()
      expect(emb?.endpointId).toBe("GET /pets")
    })

    test("should return null for non-existent endpoint", () => {
      store.storeEmbeddings("petstore", createTestEmbeddings("petstore"))

      const emb = store.getEmbedding("petstore", "DELETE /pets")
      expect(emb).toBeNull()
    })
  })

  describe("getStats", () => {
    test("should return zeros for empty store", () => {
      const stats = store.getStats()
      expect(stats).toEqual({ totalApis: 0, totalEmbeddings: 0, dimension: null })
    })

    test("should return correct stats", () => {
      store.storeEmbeddings("api1", createTestEmbeddings("api1"))
      store.storeEmbeddings("api2", createTestEmbeddings("api2"))

      const stats = store.getStats()
      expect(stats.totalApis).toBe(2)
      expect(stats.totalEmbeddings).toBe(6) // 3 per API
      expect(stats.dimension).toBe(4) // Test vectors are 4D
    })
  })

  describe("clear", () => {
    test("should remove all embeddings", () => {
      store.storeEmbeddings("api1", createTestEmbeddings("api1"))
      store.storeEmbeddings("api2", createTestEmbeddings("api2"))

      store.clear()

      expect(store.listApis()).toEqual([])
    })
  })
})
