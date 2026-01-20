// URL loader for remote OpenAPI specs

import { SpecLoadError } from "../errors"
import { logger } from "../logger"
import { detectFormat, parse } from "./parser"
import type { LoaderOptions, OpenAPISpec } from "./types"

const DEFAULT_TIMEOUT = 30000 // 30 seconds

/**
 * Load an OpenAPI spec from a URL
 */
export async function loadFromUrl(url: string, options?: LoaderOptions): Promise<OpenAPISpec> {
  const timeout = options?.timeout ?? DEFAULT_TIMEOUT

  logger.debug(`Loading spec from URL: ${url}`)

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)

  try {
    const headers: Record<string, string> = {
      Accept: "application/json, application/yaml, text/yaml, */*",
      "User-Agent": "openapi-mcp/1.0.0",
      ...(options?.headers ?? {}),
    }

    const response = await fetch(url, {
      signal: controller.signal,
      headers,
    })

    clearTimeout(timeoutId)

    if (!response.ok) {
      throw new SpecLoadError(`HTTP ${response.status}: ${response.statusText}`, {
        status: response.status,
        statusText: response.statusText,
      })
    }

    const content = await response.text()

    if (!content.trim()) {
      throw new SpecLoadError(`Response is empty from: ${url}`)
    }

    // Detect format from Content-Type or URL
    const contentType = response.headers.get("content-type") ?? ""
    let format = detectFormat(content, url)

    if (contentType.includes("application/json")) {
      format = "json"
    } else if (contentType.includes("yaml")) {
      format = "yaml"
    }

    logger.debug(`Detected format: ${format}`)

    const spec = parse(content, format)
    logger.debug(`Successfully loaded spec: ${spec.info.title} v${spec.info.version}`)

    return spec
  } catch (error) {
    clearTimeout(timeoutId)

    if (error instanceof SpecLoadError) {
      throw error
    }

    if (error instanceof Error && error.name === "AbortError") {
      throw new SpecLoadError(`Request timeout after ${timeout}ms: ${url}`)
    }

    throw new SpecLoadError(`Failed to load URL: ${url}`, { originalError: error })
  }
}
