// Format parser for OpenAPI specs

import TOML from "@iarna/toml"
import YAML from "yaml"
import { SpecParseError } from "../errors"
import type { OpenAPISpec, SpecFormat } from "./types"

/**
 * Detect the format of the spec content based on filename or content
 */
export function detectFormat(content: string, filename?: string): SpecFormat {
  // Check by file extension first
  if (filename) {
    const ext = filename.toLowerCase().split(".").pop()
    if (ext === "json") return "json"
    if (ext === "yaml" || ext === "yml") return "yaml"
    if (ext === "toml") return "toml"
  }

  // Try to detect by content
  const trimmed = content.trim()

  // JSON starts with { or [
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return "json"
  }

  // TOML typically has [section] headers or key = value pairs
  if (/^\[[\w.-]+\]/m.test(trimmed) || /^\w+\s*=\s*/m.test(trimmed)) {
    // Check if it looks more like TOML than YAML
    if (!trimmed.includes(":") || /^\w+\s*=\s*["[{]/m.test(trimmed)) {
      return "toml"
    }
  }

  // Default to YAML
  return "yaml"
}

/**
 * Parse spec content based on format
 */
export function parse(content: string, format: SpecFormat): OpenAPISpec {
  try {
    let parsed: unknown

    switch (format) {
      case "json":
        parsed = JSON.parse(content)
        break
      case "yaml":
        parsed = YAML.parse(content)
        break
      case "toml":
        parsed = TOML.parse(content)
        break
      default:
        throw new SpecParseError(`Unsupported format: ${format}`)
    }

    // Basic validation
    if (!parsed || typeof parsed !== "object") {
      throw new SpecParseError("Parsed content is not an object")
    }

    const spec = parsed as Record<string, unknown>

    if (!spec.openapi && !spec.swagger) {
      throw new SpecParseError("Missing 'openapi' or 'swagger' field in spec")
    }

    if (!spec.info) {
      throw new SpecParseError("Missing 'info' field in spec")
    }

    if (!spec.paths) {
      throw new SpecParseError("Missing 'paths' field in spec")
    }

    return spec as unknown as OpenAPISpec
  } catch (error) {
    if (error instanceof SpecParseError) {
      throw error
    }
    throw new SpecParseError(`Failed to parse ${format.toUpperCase()} content: ${error}`, {
      originalError: error,
    })
  }
}
