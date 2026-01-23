// Tests for execution module

import { describe, expect, test } from "bun:test"
import { AuthHandler } from "../../src/execution/auth-handler"
import { SchemaFormatter } from "../../src/execution/schema-formatter"
import type { Endpoint } from "../../src/types"

describe("AuthHandler", () => {
  describe("registerAuth", () => {
    test("should register API key auth", () => {
      const handler = new AuthHandler()
      handler.registerAuth("test-api", {
        type: "api_key",
        name: "X-API-Key",
        value: "secret123",
        in: "header",
      })

      expect(handler.hasAuth("test-api")).toBe(true)
    })

    test("should register bearer token auth", () => {
      const handler = new AuthHandler()
      handler.registerAuth("test-api", {
        type: "bearer",
        token: "jwt-token-here",
      })

      expect(handler.getAuth("test-api")).toEqual({
        type: "bearer",
        token: "jwt-token-here",
      })
    })
  })

  describe("applyAuth", () => {
    test("should apply API key to headers", () => {
      const handler = new AuthHandler()
      handler.registerAuth("test-api", {
        type: "api_key",
        name: "X-API-Key",
        value: "secret123",
        in: "header",
      })

      const headers = handler.applyAuth("test-api", { Accept: "application/json" })

      expect(headers["X-API-Key"]).toBe("secret123")
      expect(headers.Accept).toBe("application/json")
    })

    test("should apply bearer token", () => {
      const handler = new AuthHandler()
      handler.registerAuth("test-api", {
        type: "bearer",
        token: "my-token",
      })

      const headers = handler.applyAuth("test-api", {})

      expect(headers.Authorization).toBe("Bearer my-token")
    })

    test("should apply basic auth", () => {
      const handler = new AuthHandler()
      handler.registerAuth("test-api", {
        type: "basic",
        username: "user",
        password: "pass",
      })

      const headers = handler.applyAuth("test-api", {})

      expect(headers.Authorization).toStartWith("Basic ")
    })

    test("should not modify headers for unknown API", () => {
      const handler = new AuthHandler()
      const headers = handler.applyAuth("unknown", { Accept: "application/json" })

      expect(headers).toEqual({ Accept: "application/json" })
    })
  })

  describe("applyQueryAuth", () => {
    test("should add API key to query params", () => {
      const handler = new AuthHandler()
      handler.registerAuth("test-api", {
        type: "api_key",
        name: "api_key",
        value: "secret123",
        in: "query",
      })

      const url = new URL("https://api.example.com/data")
      const result = handler.applyQueryAuth("test-api", url)

      expect(result.searchParams.get("api_key")).toBe("secret123")
    })
  })

  describe("serialize/deserialize", () => {
    test("should serialize and deserialize auth configs", () => {
      const handler = new AuthHandler()
      handler.registerAuth("api1", { type: "bearer", token: "token1" })
      handler.registerAuth("api2", { type: "bearer", token: "token2" })

      const serialized = handler.serialize()
      expect(Object.keys(serialized)).toHaveLength(2)

      const handler2 = new AuthHandler()
      handler2.deserialize(serialized)

      expect(handler2.getAuth("api1")).toEqual({ type: "bearer", token: "token1" })
      expect(handler2.getAuth("api2")).toEqual({ type: "bearer", token: "token2" })
    })
  })
})

describe("SchemaFormatter", () => {
  const formatter = new SchemaFormatter()

  function createTestEndpoint(): Endpoint {
    return {
      endpointId: "GET /pets",
      method: "get",
      path: "/pets",
      summary: "List all pets",
      description: "Returns a list of pets from the store",
      parameters: [
        {
          name: "limit",
          in: "query",
          required: false,
          schema: { type: "integer" },
          description: "Maximum number of results",
        },
        {
          name: "status",
          in: "query",
          required: false,
          schema: { type: "string", enum: ["available", "sold"] },
        },
      ],
      requestBody: undefined,
      responses: {
        "200": {
          description: "A list of pets",
          content: {
            "application/json": {
              schema: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "integer" },
                    name: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
      tags: ["pets"],
      operationId: "listPets",
      deprecated: false,
      servers: ["https://api.petstore.com"],
      requiredParams: [],
      returnedFields: ["id", "name"],
    }
  }

  describe("formatEndpoint", () => {
    test("should format endpoint with all fields", () => {
      const endpoint = createTestEndpoint()
      const formatted = formatter.formatEndpoint(endpoint)

      expect(formatted.endpointId).toBe("GET /pets")
      expect(formatted.method).toBe("GET")
      expect(formatted.path).toBe("/pets")
      expect(formatted.summary).toBe("List all pets")
      expect(formatted.parameters).toHaveLength(2)
      expect(formatted.tags).toContain("pets")
    })

    test("should format parameters correctly", () => {
      const endpoint = createTestEndpoint()
      const formatted = formatter.formatEndpoint(endpoint)

      const limitParam = formatted.parameters.find((p) => p.name === "limit")
      expect(limitParam?.type).toBe("integer")
      expect(limitParam?.in).toBe("query")
      expect(limitParam?.required).toBe(false)

      const statusParam = formatted.parameters.find((p) => p.name === "status")
      expect(statusParam?.type).toBe("enum(available|sold)")
    })

    test("should format response schema", () => {
      const endpoint = createTestEndpoint()
      const formatted = formatter.formatEndpoint(endpoint)

      expect(formatted.responseSchema).toBeDefined()
      expect(formatted.responseSchema?.type).toBe("array")
    })
  })

  describe("toMarkdown", () => {
    test("should generate markdown documentation", () => {
      const endpoint = createTestEndpoint()
      const formatted = formatter.formatEndpoint(endpoint)
      const markdown = formatter.toMarkdown(formatted)

      expect(markdown).toContain("## GET /pets")
      expect(markdown).toContain("List all pets")
      expect(markdown).toContain("### Parameters")
      expect(markdown).toContain("`limit`")
      expect(markdown).toContain("### Response")
    })
  })

  describe("toToolDescription", () => {
    test("should generate concise tool description", () => {
      const endpoint = createTestEndpoint()
      const formatted = formatter.formatEndpoint(endpoint)
      const description = formatter.toToolDescription(formatted)

      expect(description).toContain("GET /pets")
      expect(description).toContain("List all pets")
    })
  })
})
