// Tests for graph store

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GraphStore } from "../../src/stores/graph-store"
import type { DependencyGraph } from "../../src/types"

describe("GraphStore", () => {
  let store: GraphStore
  let testDir: string

  beforeEach(() => {
    testDir = join(
      tmpdir(),
      `graph-store-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    )
    store = new GraphStore(testDir)
  })

  afterEach(() => {
    try {
      rmSync(testDir, { recursive: true, force: true })
    } catch {
      // Ignore cleanup errors
    }
  })

  function createTestGraph(apiId: string): DependencyGraph {
    return {
      apiId,
      nodes: [
        {
          endpointId: "GET /pets",
          requiredParams: [],
          returnedFields: ["id", "name", "tag"],
        },
        {
          endpointId: "GET /pets/{petId}",
          requiredParams: ["petId"],
          returnedFields: ["id", "name", "tag", "status"],
        },
        {
          endpointId: "POST /pets",
          requiredParams: ["name", "tag"],
          returnedFields: ["id"],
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
      ],
    }
  }

  describe("storeGraph", () => {
    test("should store a graph", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const retrieved = store.getGraph("petstore")
      expect(retrieved).toEqual(graph)
    })

    test("should overwrite existing graph", () => {
      const graph1 = createTestGraph("petstore")
      store.storeGraph(graph1)

      const graph2 = createTestGraph("petstore")
      graph2.nodes.push({
        endpointId: "DELETE /pets/{petId}",
        requiredParams: ["petId"],
        returnedFields: [],
      })
      store.storeGraph(graph2)

      const retrieved = store.getGraph("petstore")
      expect(retrieved?.nodes.length).toBe(4)
    })
  })

  describe("getGraph", () => {
    test("should return null for non-existent API", () => {
      const result = store.getGraph("nonexistent")
      expect(result).toBeNull()
    })

    test("should return stored graph", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const result = store.getGraph("petstore")
      expect(result).toBeDefined()
      expect(result?.apiId).toBe("petstore")
    })
  })

  describe("hasGraph", () => {
    test("should return false for non-existent API", () => {
      expect(store.hasGraph("nonexistent")).toBe(false)
    })

    test("should return true for existing graph", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      expect(store.hasGraph("petstore")).toBe(true)
    })
  })

  describe("deleteGraph", () => {
    test("should delete existing graph", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const result = store.deleteGraph("petstore")
      expect(result).toBe(true)
      expect(store.hasGraph("petstore")).toBe(false)
    })

    test("should return false for non-existent graph", () => {
      const result = store.deleteGraph("nonexistent")
      expect(result).toBe(false)
    })
  })

  describe("listGraphs", () => {
    test("should return empty list initially", () => {
      const result = store.listGraphs()
      expect(result).toEqual([])
    })

    test("should return all stored graph IDs", () => {
      store.storeGraph(createTestGraph("api1"))
      store.storeGraph(createTestGraph("api2"))
      store.storeGraph(createTestGraph("api3"))

      const result = store.listGraphs()
      expect(result.sort()).toEqual(["api1", "api2", "api3"])
    })
  })

  describe("getDependencies", () => {
    test("should return dependencies for an endpoint", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const deps = store.getDependencies("petstore", "GET /pets/{petId}")
      expect(deps.length).toBe(1)
      expect(deps[0].target).toBe("GET /pets")
      expect(deps[0].parameter).toBe("petId")
    })

    test("should return empty array for endpoint with no dependencies", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const deps = store.getDependencies("petstore", "GET /pets")
      expect(deps).toEqual([])
    })

    test("should return empty array for non-existent API", () => {
      const deps = store.getDependencies("nonexistent", "GET /pets")
      expect(deps).toEqual([])
    })
  })

  describe("getDependents", () => {
    test("should return dependents for an endpoint", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const dependents = store.getDependents("petstore", "GET /pets")
      expect(dependents.length).toBe(1)
      expect(dependents[0].source).toBe("GET /pets/{petId}")
    })

    test("should return empty array for endpoint with no dependents", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const dependents = store.getDependents("petstore", "GET /pets/{petId}")
      expect(dependents).toEqual([])
    })
  })

  describe("getNode", () => {
    test("should return node for existing endpoint", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const node = store.getNode("petstore", "GET /pets")
      expect(node).toBeDefined()
      expect(node?.returnedFields).toContain("id")
    })

    test("should return null for non-existent endpoint", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const node = store.getNode("petstore", "DELETE /pets")
      expect(node).toBeNull()
    })
  })

  describe("findProviders", () => {
    test("should find providers for a field", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const providers = store.findProviders("petstore", "id")
      expect(providers.length).toBe(3) // All endpoints return "id"
    })

    test("should find providers for specific field", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const providers = store.findProviders("petstore", "status")
      expect(providers.length).toBe(1)
      expect(providers[0].endpointId).toBe("GET /pets/{petId}")
    })

    test("should return empty for non-existent field", () => {
      const graph = createTestGraph("petstore")
      store.storeGraph(graph)

      const providers = store.findProviders("petstore", "nonexistent")
      expect(providers).toEqual([])
    })
  })

  describe("getStats", () => {
    test("should return zeros for empty store", () => {
      const stats = store.getStats()
      expect(stats).toEqual({ totalGraphs: 0, totalNodes: 0, totalEdges: 0 })
    })

    test("should return correct totals", () => {
      store.storeGraph(createTestGraph("api1"))
      store.storeGraph(createTestGraph("api2"))

      const stats = store.getStats()
      expect(stats.totalGraphs).toBe(2)
      expect(stats.totalNodes).toBe(6) // 3 nodes per graph
      expect(stats.totalEdges).toBe(2) // 1 edge per graph
    })
  })

  describe("clear", () => {
    test("should remove all graphs", () => {
      store.storeGraph(createTestGraph("api1"))
      store.storeGraph(createTestGraph("api2"))

      store.clear()

      expect(store.listGraphs()).toEqual([])
    })
  })
})
