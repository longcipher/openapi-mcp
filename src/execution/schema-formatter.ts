// Schema formatter for preparing endpoint schemas for LLM consumption

import type { Endpoint, FormattedEndpoint, Parameter } from "../types"

/**
 * Format endpoints for LLM consumption
 * Produces clean, readable schemas for planning
 */
export class SchemaFormatter {
  /**
   * Format a single endpoint for display/planning
   */
  formatEndpoint(endpoint: Endpoint): FormattedEndpoint {
    return {
      endpointId: endpoint.endpointId,
      method: endpoint.method.toUpperCase(),
      path: endpoint.path,
      summary: endpoint.summary || "",
      description: endpoint.description || "",
      parameters: this.formatParameters(endpoint.parameters || []),
      requestBody: this.formatRequestBody(endpoint.requestBody),
      responseSchema: this.formatResponseSchema(endpoint.responses),
      tags: endpoint.tags || [],
      operationId: endpoint.operationId,
    }
  }

  /**
   * Format multiple endpoints
   */
  formatEndpoints(endpoints: Endpoint[]): FormattedEndpoint[] {
    return endpoints.map((e) => this.formatEndpoint(e))
  }

  /**
   * Format parameters for display
   */
  private formatParameters(parameters: Parameter[]): FormattedEndpoint["parameters"] {
    return parameters.map((p) => ({
      name: p.name,
      in: p.in,
      required: p.required,
      type: this.extractType(p.schema),
      description: p.description,
    }))
  }

  /**
   * Format request body for display
   */
  private formatRequestBody(
    requestBody: Endpoint["requestBody"],
  ): FormattedEndpoint["requestBody"] {
    if (!requestBody) return undefined

    // Get JSON content schema
    const jsonContent = requestBody.content?.["application/json"]
    if (!jsonContent?.schema) return undefined

    return {
      required: requestBody.required ?? false,
      contentType: "application/json",
      schema: this.simplifySchema(jsonContent.schema),
    }
  }

  /**
   * Format response schema
   */
  private formatResponseSchema(
    responses: Endpoint["responses"],
  ): FormattedEndpoint["responseSchema"] {
    // Get 200 or 201 response
    const successResponse = responses?.["200"] || responses?.["201"]
    if (!successResponse) return undefined

    const jsonContent = successResponse.content?.["application/json"]
    if (!jsonContent?.schema) return undefined

    return this.simplifySchema(jsonContent.schema)
  }

  /**
   * Extract type string from schema
   */
  private extractType(schema: Parameter["schema"]): string {
    if (!schema) return "unknown"

    if (schema.type === "array") {
      const itemType = schema.items
        ? this.extractType(schema.items as Parameter["schema"])
        : "unknown"
      return `array<${itemType}>`
    }

    if (schema.enum) {
      return `enum(${schema.enum.join("|")})`
    }

    return schema.type || "unknown"
  }

  /**
   * Simplify a JSON schema for display
   */
  private simplifySchema(schema: Record<string, unknown>): Record<string, unknown> {
    if (!schema) return {}

    const simplified: Record<string, unknown> = {}

    if (schema.type) {
      simplified.type = schema.type
    }

    if (schema.properties) {
      simplified.properties = {}
      for (const [key, value] of Object.entries(schema.properties as Record<string, unknown>)) {
        ;(simplified.properties as Record<string, unknown>)[key] = this.simplifySchema(
          value as Record<string, unknown>,
        )
      }
    }

    if (schema.items) {
      simplified.items = this.simplifySchema(schema.items as Record<string, unknown>)
    }

    if (schema.required) {
      simplified.required = schema.required
    }

    if (schema.enum) {
      simplified.enum = schema.enum
    }

    if (schema.description) {
      simplified.description = schema.description
    }

    return simplified
  }

  /**
   * Create a markdown representation of an endpoint
   */
  toMarkdown(endpoint: FormattedEndpoint): string {
    const lines: string[] = []

    lines.push(`## ${endpoint.method} ${endpoint.path}`)
    lines.push("")

    if (endpoint.summary) {
      lines.push(`**${endpoint.summary}**`)
      lines.push("")
    }

    if (endpoint.description) {
      lines.push(endpoint.description)
      lines.push("")
    }

    if (endpoint.parameters.length > 0) {
      lines.push("### Parameters")
      lines.push("")
      for (const param of endpoint.parameters) {
        const required = param.required ? " (required)" : ""
        lines.push(`- \`${param.name}\` (${param.in}, ${param.type})${required}`)
        if (param.description) {
          lines.push(`  - ${param.description}`)
        }
      }
      lines.push("")
    }

    if (endpoint.requestBody) {
      lines.push("### Request Body")
      lines.push("")
      lines.push("```json")
      lines.push(JSON.stringify(endpoint.requestBody.schema, null, 2))
      lines.push("```")
      lines.push("")
    }

    if (endpoint.responseSchema) {
      lines.push("### Response")
      lines.push("")
      lines.push("```json")
      lines.push(JSON.stringify(endpoint.responseSchema, null, 2))
      lines.push("```")
      lines.push("")
    }

    return lines.join("\n")
  }

  /**
   * Create a concise tool description for MCP
   */
  toToolDescription(endpoint: FormattedEndpoint): string {
    const parts: string[] = []

    parts.push(`${endpoint.method} ${endpoint.path}`)

    if (endpoint.summary) {
      parts.push(`: ${endpoint.summary}`)
    }

    if (endpoint.parameters.length > 0) {
      const requiredParams = endpoint.parameters.filter((p) => p.required).map((p) => p.name)
      if (requiredParams.length > 0) {
        parts.push(` [requires: ${requiredParams.join(", ")}]`)
      }
    }

    return parts.join("")
  }
}

/**
 * Create a SchemaFormatter instance
 */
export function createSchemaFormatter(): SchemaFormatter {
  return new SchemaFormatter()
}
