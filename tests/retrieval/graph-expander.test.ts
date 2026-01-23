// Tests for graph expander

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GraphExpander } from "../../src/retrieval/graph-expander"
import { GraphStore } from "../../src/stores/graph-store"
import type { DependencyGraph, SearchResult } from "../../src/types"

describe("GraphExpander", () => {
  let graphStore: GraphStore
  let expander: GraphExpander
  let testDir: string

  beforeEach(() => {
    testDir = join(
      tmpdir(),
      `graph-expander-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    )
    graphStore = new GraphStore(testDir)
    expander = new GraphExpander(graphStore)
  })

  afterEach(() => {
    try {
      rmSync(testDir, { recursive: true, force: true })
    } catch {
      // Ignore
    }
  })

  function createTestGraph(): DependencyGraph {
    return {
      apiId: "petstore",
      nodes: [
        {
          endpointId: "GET /pets",
          requiredParams: [],
          returnedFields: ["id", "name"],
        },
        {
          endpointId: "GET /pets/{petId}",
          requiredParams: ["petId"],
          returnedFields: ["id", "name", "status"],
        },
        {
          endpointId: "GET /users",
          requiredParams: [],
          returnedFields: ["id", "email"],
        },
        {
          endpointId: "POST /orders",
          requiredParams: ["petId", "userId"],
          returnedFields: ["orderId"],
        },
      ],
      edges: [
        {
          source: "GET /pets/{petId}",
          target: "GET /pets",
          parameter: "petId",
          field: "id",
          type: "path_param",
          confidence: 0.85,
        },
        {
          source: "POST /orders",
          target: "GET /pets",
          parameter: "petId",
          field: "id",
          type: "body_param",
          confidence: 0.8,
        },
        {
          source: "POST /orders",
          target: "GET /users",
          parameter: "userId",
          field: "id",
          type: "body_param",
          confidence: 0.8,
        },
      ],
    }
  }

  function createSearchResult(endpointId: string): SearchResult {
    return {
      apiId: "petstore",
      endpointId,
      score: 0.9,
      text: endpointId,
      metadata: {
        method: endpointId.split(" ")[0].toLowerCase(),
        path: endpointId.split(" ")[1],
        summary: "",
        tags: [],
      },
    }
  }

  describe("expand", () => {
    test("should expand endpoints with their dependencies", () => {
      graphStore.storeGraph(createTestGraph())

      const results = [createSearchResult("POST /orders")]
      const expansion = expander.expand(results)

      // Should include POST /orders and its dependencies
      expect(expansion.expanded.length).toBeGreaterThan(1)
      expect(expansion.totalEndpoints).toBeGreaterThan(1)
    })

    test("should include root endpoints in expansion", () => {
      graphStore.storeGraph(createTestGraph())

      const results = [createSearchResult("GET /pets")]
      const expansion = expander.expand(results)

      expect(expansion.roots).toEqual(results)
      expect(expansion.expanded.some((e) => e.endpoint.endpointId === "GET /pets")).toBe(true)
    })

    test("should not expand beyond maxDepth", () => {
      graphStore.storeGraph(createTestGraph())

      const results = [createSearchResult("POST /orders")]
      const expansion = expander.expand(results, { maxDepth: 1 })

      // Should only have direct dependencies, not transitive ones
      const depths = expansion.expanded.map((e) => e.depth)
      expect(Math.max(...depths)).toBeLessThanOrEqual(1)
    })

    test("should filter by confidence threshold", () => {
      graphStore.storeGraph(createTestGraph())

      const results = [createSearchResult("POST /orders")]
      const expansion = expander.expand(results, { minConfidence: 0.9 })

      // High confidence threshold should filter out some dependencies
      const deps = expansion.expanded
        .flatMap((e) => e.dependencies)
        .filter((d) => d.confidence < 0.9)
      expect(deps.length).toBe(0)
    })

    test("should compute execution order (dependencies first)", () => {
      graphStore.storeGraph(createTestGraph())

      const results = [createSearchResult("POST /orders")]
      const expansion = expander.expand(results)

      // Dependencies should come before POST /orders in execution order
      const ordersIndex = expansion.executionOrder.indexOf("POST /orders")
      const petsIndex = expansion.executionOrder.indexOf("GET /pets")
      const usersIndex = expansion.executionOrder.indexOf("GET /users")

      if (ordersIndex >= 0 && petsIndex >= 0) {
        expect(petsIndex).toBeLessThan(ordersIndex)
      }
      if (ordersIndex >= 0 && usersIndex >= 0) {
        expect(usersIndex).toBeLessThan(ordersIndex)
      }
    })

    test("should handle endpoints with no dependencies", () => {
      graphStore.storeGraph(createTestGraph())

      const results = [createSearchResult("GET /users")]
      const expansion = expander.expand(results)

      expect(expansion.expanded.length).toBe(1)
      expect(expansion.expanded[0].dependencies.length).toBe(0)
    })
  })

  describe("findProviders", () => {
    test("should find endpoints that provide a field", () => {
      graphStore.storeGraph(createTestGraph())

      const providers = expander.findProviders("petstore", "id")
      expect(providers.length).toBeGreaterThan(0)
    })

    test("should return empty for non-existent field", () => {
      graphStore.storeGraph(createTestGraph())

      const providers = expander.findProviders("petstore", "nonexistent")
      expect(providers.length).toBe(0)
    })
  })
})
