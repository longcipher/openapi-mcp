// HTTP executor for making API calls

import { logger } from "../logger"
import type { APICallResult, Endpoint } from "../types"
import { AuthHandler } from "./auth-handler"

/**
 * Options for HTTP execution
 */
export interface ExecuteOptions {
  /** Request timeout in milliseconds */
  timeout?: number
  /** Custom headers to add */
  headers?: Record<string, string>
  /** Override base URL */
  baseUrl?: string
}

/**
 * HTTP executor for making API calls
 */
export class HttpExecutor {
  private authHandler: AuthHandler
  private defaultTimeout: number

  constructor(authHandler?: AuthHandler, defaultTimeout = 30000) {
    this.authHandler = authHandler ?? new AuthHandler()
    this.defaultTimeout = defaultTimeout
  }

  /**
   * Execute an API call
   */
  async execute(
    apiId: string,
    endpoint: Endpoint,
    params: Record<string, unknown>,
    options: ExecuteOptions = {},
  ): Promise<APICallResult> {
    const startTime = Date.now()

    try {
      // Build URL
      const baseUrl = options.baseUrl || endpoint.servers?.[0] || ""
      let path = endpoint.path

      // Replace path parameters
      for (const param of endpoint.parameters || []) {
        if (param.in === "path" && params[param.name] !== undefined) {
          path = path.replace(`{${param.name}}`, String(params[param.name]))
        }
      }

      const url = new URL(path, baseUrl)

      // Add query parameters
      for (const param of endpoint.parameters || []) {
        if (param.in === "query" && params[param.name] !== undefined) {
          url.searchParams.set(param.name, String(params[param.name]))
        }
      }

      // Apply query auth if needed
      const authUrl = this.authHandler.applyQueryAuth(apiId, url)

      // Build headers
      let headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...options.headers,
      }

      // Add header parameters
      for (const param of endpoint.parameters || []) {
        if (param.in === "header" && params[param.name] !== undefined) {
          headers[param.name] = String(params[param.name])
        }
      }

      // Apply auth headers
      headers = this.authHandler.applyAuth(apiId, headers)

      // Build request body
      let body: string | undefined
      if (
        endpoint.requestBody &&
        ["post", "put", "patch"].includes(endpoint.method.toLowerCase())
      ) {
        // Extract body parameters
        const bodyParams: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(params)) {
          // Exclude path, query, and header params
          const isNonBodyParam = (endpoint.parameters || []).some(
            (p) => p.name === key && ["path", "query", "header"].includes(p.in),
          )
          if (!isNonBodyParam) {
            bodyParams[key] = value
          }
        }
        body = JSON.stringify(bodyParams)
      }

      logger.debug(`Executing ${endpoint.method.toUpperCase()} ${authUrl.toString()}`)

      // Make request with timeout
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), options.timeout ?? this.defaultTimeout)

      const response = await fetch(authUrl.toString(), {
        method: endpoint.method.toUpperCase(),
        headers,
        body,
        signal: controller.signal,
      })

      clearTimeout(timeout)

      const latencyMs = Date.now() - startTime

      // Parse response
      let data: unknown
      const contentType = response.headers.get("content-type") || ""

      if (contentType.includes("application/json")) {
        data = await response.json()
      } else {
        data = await response.text()
      }

      logger.debug(`Response ${response.status} in ${latencyMs}ms`)

      return {
        success: response.ok,
        statusCode: response.status,
        data,
        headers: Object.fromEntries(response.headers.entries()),
        latencyMs,
        error: response.ok ? undefined : `HTTP ${response.status}: ${response.statusText}`,
      }
    } catch (error) {
      const latencyMs = Date.now() - startTime
      const errorMessage = error instanceof Error ? error.message : String(error)

      logger.error(`Request failed: ${errorMessage}`)

      return {
        success: false,
        statusCode: 0,
        data: null,
        headers: {},
        latencyMs,
        error: errorMessage,
      }
    }
  }

  /**
   * Execute multiple API calls in sequence
   */
  async executeSequence(
    apiId: string,
    calls: Array<{ endpoint: Endpoint; params: Record<string, unknown> }>,
    options: ExecuteOptions = {},
  ): Promise<APICallResult[]> {
    const results: APICallResult[] = []

    for (const call of calls) {
      const result = await this.execute(apiId, call.endpoint, call.params, options)
      results.push(result)

      // Stop on failure
      if (!result.success) {
        logger.warn(`Sequence stopped due to failure at step ${results.length}`)
        break
      }
    }

    return results
  }

  /**
   * Get the auth handler
   */
  getAuthHandler(): AuthHandler {
    return this.authHandler
  }
}

/**
 * Create an HttpExecutor instance
 */
export function createHttpExecutor(
  authHandler?: AuthHandler,
  defaultTimeout?: number,
): HttpExecutor {
  return new HttpExecutor(authHandler, defaultTimeout)
}
