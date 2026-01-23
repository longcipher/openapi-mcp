// Tests for SpecStore

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SpecStore } from "../../src/stores/spec-store"
import type { ParsedSpec } from "../../src/types"

describe("SpecStore", () => {
  let testDir: string
  let store: SpecStore

  beforeEach(() => {
    // Create a temp directory for tests
    testDir = join(tmpdir(), `spec-store-test-${Date.now()}`)
    mkdirSync(testDir, { recursive: true })
    store = new SpecStore(testDir)
  })

  afterEach(() => {
    // Clean up
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true })
    }
  })

  const createMockSpec = (title = "Test API"): ParsedSpec => ({
    title,
    version: "1.0.0",
    description: "Test API description",
    baseUrl: "https://api.example.com",
    specVersion: "openapi3",
    endpoints: [
      {
        endpointId: "GET /users",
        path: "/users",
        method: "GET",
        summary: "List users",
        description: "Get all users",
        parameters: [],
        responses: {},
        tags: ["users"],
        deprecated: false,
        servers: [],
        requiredParams: [],
        returnedFields: ["id", "name", "email"],
      },
      {
        endpointId: "GET /users/{userId}",
        path: "/users/{userId}",
        method: "GET",
        summary: "Get user",
        description: "Get user by ID",
        parameters: [
          {
            name: "userId",
            location: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {},
        tags: ["users"],
        deprecated: false,
        servers: [],
        requiredParams: ["userId"],
        returnedFields: ["id", "name", "email"],
      },
    ],
    rawSpec: { openapi: "3.0.0", info: { title, version: "1.0.0" }, paths: {} },
  })

  describe("storeSpec", () => {
    test("should store a spec and return metadata", () => {
      const spec = createMockSpec()
      const metadata = store.storeSpec("test-api", spec)

      expect(metadata.apiId).toBe("test-api")
      expect(metadata.title).toBe("Test API")
      expect(metadata.version).toBe("1.0.0")
      expect(metadata.endpointCount).toBe(2)
    })

    test("should persist spec to disk", () => {
      const spec = createMockSpec()
      store.storeSpec("test-api", spec)

      expect(existsSync(join(testDir, "specs", "test-api.json"))).toBe(true)
      expect(existsSync(join(testDir, "endpoints", "test-api.json"))).toBe(true)
      expect(existsSync(join(testDir, "apis.json"))).toBe(true)
    })

    test("should store sourceUrl in metadata", () => {
      const spec = createMockSpec()
      const metadata = store.storeSpec("test-api", spec, "https://example.com/spec.yaml")

      expect(metadata.sourceUrl).toBe("https://example.com/spec.yaml")
    })
  })

  describe("getRawSpec", () => {
    test("should return stored raw spec", () => {
      const spec = createMockSpec()
      store.storeSpec("test-api", spec)

      const rawSpec = store.getRawSpec("test-api")
      expect(rawSpec).not.toBeNull()
      expect(rawSpec?.openapi).toBe("3.0.0")
    })

    test("should return null for non-existent API", () => {
      const rawSpec = store.getRawSpec("non-existent")
      expect(rawSpec).toBeNull()
    })
  })

  describe("getEndpoints", () => {
    test("should return stored endpoints", () => {
      const spec = createMockSpec()
      store.storeSpec("test-api", spec)

      const endpoints = store.getEndpoints("test-api")
      expect(endpoints).not.toBeNull()
      expect(endpoints?.length).toBe(2)
      expect(endpoints?.[0].endpointId).toBe("GET /users")
    })

    test("should return null for non-existent API", () => {
      const endpoints = store.getEndpoints("non-existent")
      expect(endpoints).toBeNull()
    })
  })

  describe("getEndpoint", () => {
    test("should return specific endpoint", () => {
      const spec = createMockSpec()
      store.storeSpec("test-api", spec)

      const endpoint = store.getEndpoint("test-api", "GET /users/{userId}")
      expect(endpoint).not.toBeNull()
      expect(endpoint?.path).toBe("/users/{userId}")
    })

    test("should return null for non-existent endpoint", () => {
      const spec = createMockSpec()
      store.storeSpec("test-api", spec)

      const endpoint = store.getEndpoint("test-api", "GET /nonexistent")
      expect(endpoint).toBeNull()
    })
  })

  describe("listApis", () => {
    test("should return empty list initially", () => {
      const apis = store.listApis()
      expect(apis).toEqual([])
    })

    test("should return all registered APIs", () => {
      store.storeSpec("api-1", createMockSpec("API 1"))
      store.storeSpec("api-2", createMockSpec("API 2"))

      const apis = store.listApis()
      expect(apis.length).toBe(2)
      expect(apis.map((a) => a.apiId).sort()).toEqual(["api-1", "api-2"])
    })
  })

  describe("hasApi", () => {
    test("should return true for registered API", () => {
      store.storeSpec("test-api", createMockSpec())
      expect(store.hasApi("test-api")).toBe(true)
    })

    test("should return false for non-existent API", () => {
      expect(store.hasApi("non-existent")).toBe(false)
    })
  })

  describe("deleteApi", () => {
    test("should delete an API and its files", () => {
      store.storeSpec("test-api", createMockSpec())
      expect(store.hasApi("test-api")).toBe(true)

      const result = store.deleteApi("test-api")
      expect(result).toBe(true)
      expect(store.hasApi("test-api")).toBe(false)
      expect(existsSync(join(testDir, "specs", "test-api.json"))).toBe(false)
      expect(existsSync(join(testDir, "endpoints", "test-api.json"))).toBe(false)
    })

    test("should return false for non-existent API", () => {
      const result = store.deleteApi("non-existent")
      expect(result).toBe(false)
    })
  })

  describe("getEndpointsByTag", () => {
    test("should return endpoints by tag", () => {
      const spec: ParsedSpec = {
        ...createMockSpec(),
        endpoints: [
          {
            endpointId: "GET /pets",
            path: "/pets",
            method: "GET",
            summary: "List pets",
            description: "",
            parameters: [],
            responses: {},
            tags: ["pets"],
            deprecated: false,
            servers: [],
            requiredParams: [],
            returnedFields: [],
          },
          {
            endpointId: "GET /users",
            path: "/users",
            method: "GET",
            summary: "List users",
            description: "",
            parameters: [],
            responses: {},
            tags: ["users"],
            deprecated: false,
            servers: [],
            requiredParams: [],
            returnedFields: [],
          },
        ],
      }
      store.storeSpec("test-api", spec)

      const petsEndpoints = store.getEndpointsByTag("test-api", "pets")
      expect(petsEndpoints.length).toBe(1)
      expect(petsEndpoints[0].endpointId).toBe("GET /pets")
    })
  })

  describe("persistence", () => {
    test("should persist and reload metadata across instances", () => {
      store.storeSpec("test-api", createMockSpec())

      // Create new instance pointing to same directory
      const newStore = new SpecStore(testDir)
      expect(newStore.hasApi("test-api")).toBe(true)

      const metadata = newStore.getMetadata("test-api")
      expect(metadata?.title).toBe("Test API")
    })
  })
})
