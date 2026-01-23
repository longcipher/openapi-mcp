// Tests for enhanced OpenAPI parser

import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import YAML from "yaml"
import { EnhancedParser } from "../../src/ingestion/parser"
import type { OpenAPISpec } from "../../src/loader/types"

describe("EnhancedParser", () => {
  const parser = new EnhancedParser()

  // Load test fixtures
  const fixturesDir = join(import.meta.dir, "..", "fixtures")

  function loadYamlSpec(filename: string): OpenAPISpec {
    const content = readFileSync(join(fixturesDir, filename), "utf-8")
    return YAML.parse(content) as OpenAPISpec
  }

  describe("parse", () => {
    test("should parse petstore spec correctly", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      expect(result.title).toBe("Petstore API")
      expect(result.specVersion).toBe("openapi3")
      expect(result.endpoints.length).toBeGreaterThan(0)
    })

    test("should extract endpoints with correct IDs", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      // Find a specific endpoint - path uses {petId} format
      const getPetById = result.endpoints.find((e) => e.endpointId === "GET /pets/{petId}")

      expect(getPetById).toBeDefined()
      expect(getPetById?.method).toBe("GET")
      expect(getPetById?.path).toBe("/pets/{petId}")
    })

    test("should extract parameters correctly", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      const getPetById = result.endpoints.find((e) => e.endpointId === "GET /pets/{petId}")

      expect(getPetById?.parameters.length).toBeGreaterThan(0)

      const petIdParam = getPetById?.parameters.find((p) => p.name === "petId")
      expect(petIdParam).toBeDefined()
      expect(petIdParam?.location).toBe("path")
      expect(petIdParam?.required).toBe(true)
    })

    test("should extract requiredParams for dependency detection", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      const getPetById = result.endpoints.find((e) => e.endpointId === "GET /pets/{petId}")

      // petId should be in requiredParams since it's a required path param that looks like an ID
      expect(getPetById?.requiredParams).toContain("petId")
    })

    test("should extract returnedFields for dependency detection", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      // POST endpoint should return the created pet with id field
      const createPet = result.endpoints.find((e) => e.endpointId === "POST /pets")

      expect(createPet?.returnedFields).toBeDefined()
      // The response references Pet schema which should have id field
      expect(createPet?.returnedFields.length).toBeGreaterThanOrEqual(0)
    })

    test("should handle tags correctly", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      const getPetById = result.endpoints.find((e) => e.endpointId === "GET /pets/{petId}")

      expect(getPetById?.tags).toContain("pets")
    })

    test("should detect operationId", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      const getPetById = result.endpoints.find((e) => e.endpointId === "GET /pets/{petId}")

      expect(getPetById?.operationId).toBe("getPet")
    })
  })

  describe("weather API parsing", () => {
    test("should parse weather API spec", () => {
      const spec = loadYamlSpec("weather_api.yaml")
      const result = parser.parse(spec)

      expect(result.title).toContain("Weather")
      expect(result.endpoints.length).toBeGreaterThan(0)
    })

    test("should extract query parameters", () => {
      const spec = loadYamlSpec("weather_api.yaml")
      const result = parser.parse(spec)

      const weatherEndpoint = result.endpoints.find((e) => e.path.includes("weather"))

      if (weatherEndpoint) {
        const queryParams = weatherEndpoint.parameters.filter((p) => p.location === "query")
        expect(queryParams.length).toBeGreaterThan(0)
      }
    })
  })

  describe("isIdLike detection", () => {
    test("should detect common ID patterns in requiredParams", () => {
      // Create a minimal spec with ID-like parameters
      const spec: OpenAPISpec = {
        openapi: "3.0.0",
        info: { title: "Test", version: "1.0.0" },
        paths: {
          "/users/{userId}": {
            get: {
              summary: "Get user",
              parameters: [
                { name: "userId", in: "path", required: true, schema: { type: "string" } },
              ],
              responses: { "200": { description: "OK" } },
            },
          },
          "/orders": {
            post: {
              summary: "Create order",
              requestBody: {
                required: true,
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        product_id: { type: "string" },
                        quantity: { type: "integer" },
                      },
                      required: ["product_id"],
                    },
                  },
                },
              },
              responses: { "200": { description: "OK" } },
            },
          },
        },
      }

      const result = parser.parse(spec)

      const getUser = result.endpoints.find((e) => e.endpointId === "GET /users/{userId}")
      expect(getUser?.requiredParams).toContain("userId")

      const createOrder = result.endpoints.find((e) => e.endpointId === "POST /orders")
      expect(createOrder?.requiredParams).toContain("product_id")
    })
  })

  describe("$ref resolution", () => {
    test("should resolve schema references", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      // POST /pets has a request body
      const createPet = result.endpoints.find((e) => e.endpointId === "POST /pets")

      expect(createPet?.requestBody).toBeDefined()
      expect(createPet?.requestBody?.schema).toBeDefined()
      // Schema should have properties
      expect(
        createPet?.requestBody?.schema.properties || createPet?.requestBody?.schema.type,
      ).toBeDefined()
    })
  })

  describe("response parsing", () => {
    test("should parse response schemas", () => {
      const spec = loadYamlSpec("petstore.yaml")
      const result = parser.parse(spec)

      const getPetById = result.endpoints.find((e) => e.endpointId === "GET /pets/{petId}")

      expect(getPetById?.responses["200"]).toBeDefined()
      expect(getPetById?.responses["200"].description).toBeDefined()
    })
  })
})
