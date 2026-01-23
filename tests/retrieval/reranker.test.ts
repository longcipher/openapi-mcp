// Tests for reranker

import { describe, expect, test } from "bun:test"
import { Reranker } from "../../src/retrieval/reranker"
import type { SearchResult } from "../../src/types"

describe("Reranker", () => {
  const reranker = new Reranker()

  function createResult(
    endpointId: string,
    score: number,
    options: { method?: string; path?: string; tags?: string[] } = {},
  ): SearchResult {
    const parts = endpointId.split(" ")
    return {
      apiId: "test",
      endpointId,
      score,
      text: endpointId,
      metadata: {
        method: options.method ?? parts[0].toLowerCase(),
        path: options.path ?? parts[1],
        summary: "",
        tags: options.tags ?? [],
      },
    }
  }

  describe("rerank", () => {
    test("should rerank results based on query", () => {
      const results = [
        createResult("POST /orders", 0.8),
        createResult("GET /pets", 0.9),
        createResult("GET /orders", 0.85),
      ]

      const reranked = reranker.rerank(results, "list all orders")

      // GET /orders should be ranked higher for "list orders" query
      expect(reranked[0].endpointId).toBe("GET /orders")
    })

    test("should boost GET for list/find queries", () => {
      const results = [createResult("POST /pets", 0.8), createResult("GET /pets", 0.8)]

      const reranked = reranker.rerank(results, "find pets")

      expect(reranked[0].endpointId).toBe("GET /pets")
    })

    test("should boost POST for create queries", () => {
      const results = [createResult("GET /pets", 0.8), createResult("POST /pets", 0.8)]

      const reranked = reranker.rerank(results, "create a new pet")

      expect(reranked[0].endpointId).toBe("POST /pets")
    })

    test("should boost DELETE for delete queries", () => {
      const results = [
        createResult("GET /pets/{petId}", 0.8),
        createResult("DELETE /pets/{petId}", 0.8),
      ]

      const reranked = reranker.rerank(results, "delete pet")

      expect(reranked[0].endpointId).toBe("DELETE /pets/{petId}")
    })

    test("should include score breakdown", () => {
      const results = [createResult("GET /pets", 0.8, { tags: ["pets"] })]

      const reranked = reranker.rerank(results, "list pets")

      expect(reranked[0].scoreBreakdown).toBeDefined()
      expect(reranked[0].scoreBreakdown.similarity).toBe(0.8)
      expect(reranked[0].originalScore).toBe(0.8)
    })

    test("should boost by path keyword match", () => {
      const results = [
        createResult("GET /orders", 0.7, { path: "/orders" }),
        createResult("GET /items", 0.8, { path: "/items" }),
      ]

      const reranked = reranker.rerank(results, "get orders")

      expect(reranked[0].endpointId).toBe("GET /orders")
    })

    test("should boost by tag match", () => {
      const results = [
        createResult("GET /pets", 0.7, { tags: ["pets"] }),
        createResult("GET /items", 0.8, { tags: ["inventory"] }),
      ]

      const reranked = reranker.rerank(results, "show pets", {
        requiredTags: ["pets"],
      })

      expect(reranked[0].endpointId).toBe("GET /pets")
    })
  })

  describe("diversify", () => {
    test("should limit results per tag", () => {
      const results = [
        createResult("GET /pets", 0.9, { tags: ["pets"] }),
        createResult("POST /pets", 0.85, { tags: ["pets"] }),
        createResult("PUT /pets/{id}", 0.8, { tags: ["pets"] }),
        createResult("DELETE /pets/{id}", 0.75, { tags: ["pets"] }),
        createResult("GET /orders", 0.7, { tags: ["orders"] }),
      ].map((r) => reranker.rerank([r], "")[0])

      const diversified = reranker.diversify(results, { maxPerTag: 2 })

      const petsCount = diversified.filter((r) => r.metadata.tags.includes("pets")).length
      expect(petsCount).toBeLessThanOrEqual(2)
    })

    test("should limit results per path prefix", () => {
      const results = [
        createResult("GET /users", 0.9, { path: "/users" }),
        createResult("POST /users", 0.85, { path: "/users" }),
        createResult("GET /users/{id}", 0.8, { path: "/users/{id}" }),
        createResult("GET /pets", 0.75, { path: "/pets" }),
      ].map((r) => reranker.rerank([r], "")[0])

      const diversified = reranker.diversify(results, { maxPerPath: 2 })

      // Count /users prefix
      const usersCount = diversified.filter((r) => r.metadata.path.startsWith("/users")).length
      expect(usersCount).toBeLessThanOrEqual(2)
    })
  })
})
