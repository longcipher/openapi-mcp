// OpenAPI Adapter tests

import { describe, expect, test } from "bun:test"
import { OpenAPIAdapter } from "../../src/adapter/openapi-adapter"
import type { OpenAPISpec } from "../../src/loader/types"

const createTestSpec = (): OpenAPISpec => ({
  openapi: "3.0.0",
  info: {
    title: "Test API",
    version: "1.0.0",
  },
  servers: [{ url: "https://api.example.com" }],
  paths: {
    "/users": {
      get: {
        operationId: "getUsers",
        summary: "List all users",
        parameters: [
          {
            name: "limit",
            in: "query",
            required: false,
            description: "Maximum number of users to return",
            schema: { type: "integer", minimum: 1, maximum: 100 },
          },
        ],
        responses: {
          "200": { description: "Success" },
        },
      },
      post: {
        operationId: "createUser",
        summary: "Create a new user",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "email"],
                properties: {
                  name: { type: "string" },
                  email: { type: "string", format: "email" },
                  age: { type: "integer" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Created" },
        },
      },
    },
    "/users/{userId}": {
      get: {
        operationId: "getUserById",
        summary: "Get a user by ID",
        parameters: [
          {
            name: "userId",
            in: "path",
            required: true,
            description: "User ID",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": { description: "Success" },
          "404": { description: "Not found" },
        },
      },
      delete: {
        operationId: "deleteUser",
        summary: "Delete a user",
        parameters: [
          {
            name: "userId",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
          {
            name: "X-Confirm",
            in: "header",
            required: true,
            description: "Confirmation header",
            schema: { type: "string" },
          },
        ],
        responses: {
          "204": { description: "Deleted" },
        },
      },
    },
  },
})

describe("OpenAPIAdapter", () => {
  test("extracts tool definitions from spec", () => {
    const spec = createTestSpec()
    const adapter = new OpenAPIAdapter(spec)
    const tools = adapter.getToolDefinitions()

    expect(tools.length).toBe(4)

    const toolNames = tools.map((t) => t.name)
    expect(toolNames).toContain("get_users")
    expect(toolNames).toContain("create_user")
    expect(toolNames).toContain("get_user_by_id")
    expect(toolNames).toContain("delete_user")
  })

  test("generates correct input schema for query parameters", () => {
    const spec = createTestSpec()
    const adapter = new OpenAPIAdapter(spec)
    const tools = adapter.getToolDefinitions()

    const getTool = tools.find((t) => t.name === "get_users")
    expect(getTool).toBeDefined()
    expect(getTool?.inputSchema.properties?.limit).toBeDefined()
    expect(getTool?.inputSchema.properties?.limit?.type).toBe("integer")
  })

  test("generates correct input schema for path parameters", () => {
    const spec = createTestSpec()
    const adapter = new OpenAPIAdapter(spec)
    const tools = adapter.getToolDefinitions()

    const getTool = tools.find((t) => t.name === "get_user_by_id")
    expect(getTool).toBeDefined()
    expect(getTool?.inputSchema.properties?.userId).toBeDefined()
    expect(getTool?.inputSchema.required).toContain("userId")
  })

  test("generates correct input schema for request body", () => {
    const spec = createTestSpec()
    const adapter = new OpenAPIAdapter(spec)
    const tools = adapter.getToolDefinitions()

    const createTool = tools.find((t) => t.name === "create_user")
    expect(createTool).toBeDefined()
    expect(createTool?.inputSchema.properties?.body).toBeDefined()
    expect(createTool?.inputSchema.required).toContain("body")
  })

  test("generates correct input schema for header parameters", () => {
    const spec = createTestSpec()
    const adapter = new OpenAPIAdapter(spec)
    const tools = adapter.getToolDefinitions()

    const deleteTool = tools.find((t) => t.name === "delete_user")
    expect(deleteTool).toBeDefined()
    expect(deleteTool?.inputSchema.properties?.["X-Confirm"]).toBeDefined()
    expect(deleteTool?.inputSchema.required).toContain("X-Confirm")
  })

  test("uses custom base URL when provided", () => {
    const spec = createTestSpec()
    const adapter = new OpenAPIAdapter(spec, {
      baseUrl: "https://custom.example.com/api/v2",
    })
    const tools = adapter.getToolDefinitions()

    expect(tools.length).toBe(4)
  })

  test("handles spec without servers", () => {
    const spec: OpenAPISpec = {
      openapi: "3.0.0",
      info: { title: "Test", version: "1.0.0" },
      paths: {
        "/test": {
          get: {
            operationId: "test",
            summary: "Test",
            responses: { "200": { description: "OK" } },
          },
        },
      },
    }

    const adapter = new OpenAPIAdapter(spec)
    const tools = adapter.getToolDefinitions()

    expect(tools.length).toBe(1)
  })

  test("returns error for unknown tool", async () => {
    const spec = createTestSpec()
    const adapter = new OpenAPIAdapter(spec)

    const result = await adapter.executeTool("unknown_tool", {})

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain("Tool not found")
  })

  test("truncates long operation IDs", () => {
    const spec: OpenAPISpec = {
      openapi: "3.0.0",
      info: { title: "Test", version: "1.0.0" },
      paths: {
        "/test": {
          get: {
            operationId:
              "thisIsAnExtremelyLongOperationIdThatShouldBeTruncatedToFitWithinTheLimits",
            summary: "Test",
            responses: { "200": { description: "OK" } },
          },
        },
      },
    }

    const adapter = new OpenAPIAdapter(spec)
    const tools = adapter.getToolDefinitions()

    expect(tools[0].name.length).toBeLessThanOrEqual(60)
  })
})
