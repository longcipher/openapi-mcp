// Authentication handler for API requests

import type { AuthConfig } from "../types"

/**
 * Authentication handler for applying auth to API requests
 */
export class AuthHandler {
  private configs: Map<string, AuthConfig> = new Map()

  /**
   * Register an auth config for an API
   */
  registerAuth(apiId: string, config: AuthConfig): void {
    this.configs.set(apiId, config)
  }

  /**
   * Remove auth config for an API
   */
  removeAuth(apiId: string): void {
    this.configs.delete(apiId)
  }

  /**
   * Get auth config for an API
   */
  getAuth(apiId: string): AuthConfig | undefined {
    return this.configs.get(apiId)
  }

  /**
   * Check if API has auth configured
   */
  hasAuth(apiId: string): boolean {
    return this.configs.has(apiId)
  }

  /**
   * Apply authentication to request headers
   */
  applyAuth(apiId: string, headers: Record<string, string>): Record<string, string> {
    const config = this.configs.get(apiId)
    if (!config) return headers

    const result = { ...headers }

    switch (config.type) {
      case "api_key":
        if (config.in === "header") {
          result[config.name] = config.value
        }
        break

      case "bearer":
        result.Authorization = `Bearer ${config.token}`
        break

      case "basic": {
        const credentials = btoa(`${config.username}:${config.password}`)
        result.Authorization = `Basic ${credentials}`
        break
      }

      case "oauth2":
        if (config.accessToken) {
          result.Authorization = `Bearer ${config.accessToken}`
        }
        break
    }

    return result
  }

  /**
   * Apply authentication to URL query parameters
   */
  applyQueryAuth(apiId: string, url: URL): URL {
    const config = this.configs.get(apiId)
    if (!config) return url

    if (config.type === "api_key" && config.in === "query") {
      const newUrl = new URL(url.toString())
      newUrl.searchParams.set(config.name, config.value)
      return newUrl
    }

    return url
  }

  /**
   * List all APIs with auth configured
   */
  listAuthenticatedApis(): string[] {
    return Array.from(this.configs.keys())
  }

  /**
   * Clear all auth configs
   */
  clear(): void {
    this.configs.clear()
  }

  /**
   * Serialize auth configs for persistence
   * Note: Sensitive data - handle carefully
   */
  serialize(): Record<string, AuthConfig> {
    const result: Record<string, AuthConfig> = {}
    for (const [apiId, config] of this.configs) {
      result[apiId] = config
    }
    return result
  }

  /**
   * Load auth configs from serialized data
   */
  deserialize(data: Record<string, AuthConfig>): void {
    this.configs.clear()
    for (const [apiId, config] of Object.entries(data)) {
      this.configs.set(apiId, config)
    }
  }
}

/**
 * Create an AuthHandler instance
 */
export function createAuthHandler(): AuthHandler {
  return new AuthHandler()
}
