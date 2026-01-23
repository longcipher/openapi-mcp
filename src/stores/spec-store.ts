// Specification store for raw OpenAPI specs and parsed data

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { logger } from "../logger"
import type { APIMetadata, Endpoint, ParsedSpec } from "../types"

/**
 * Default storage directory
 */
export const DEFAULT_STORAGE_DIR = join(homedir(), ".openapi-mcp")

/**
 * Store for OpenAPI specifications and parsed endpoint data.
 *
 * Provides persistence for:
 * - Raw OpenAPI specs (JSON)
 * - Parsed endpoint data
 * - API metadata for quick listing
 */
export class SpecStore {
  private storageDir: string
  private specsDir: string
  private endpointsDir: string
  private metadataFile: string
  private metadata: Map<string, APIMetadata> = new Map()

  constructor(storageDir: string = DEFAULT_STORAGE_DIR) {
    this.storageDir = storageDir
    this.specsDir = join(storageDir, "specs")
    this.endpointsDir = join(storageDir, "endpoints")
    this.metadataFile = join(storageDir, "apis.json")

    this.ensureDirectories()
    this.loadMetadata()
  }

  /**
   * Ensure all required directories exist
   */
  private ensureDirectories(): void {
    mkdirSync(this.storageDir, { recursive: true })
    mkdirSync(this.specsDir, { recursive: true })
    mkdirSync(this.endpointsDir, { recursive: true })
  }

  /**
   * Load API metadata from disk
   */
  private loadMetadata(): void {
    try {
      if (existsSync(this.metadataFile)) {
        const data = JSON.parse(readFileSync(this.metadataFile, "utf-8"))
        for (const [apiId, meta] of Object.entries(data)) {
          this.metadata.set(apiId, meta as APIMetadata)
        }
        logger.debug(`Loaded metadata for ${this.metadata.size} APIs`)
      }
    } catch (error) {
      logger.warn(`Failed to load metadata: ${error}`)
    }
  }

  /**
   * Save API metadata to disk
   */
  private saveMetadata(): void {
    try {
      const data: Record<string, APIMetadata> = {}
      for (const [apiId, meta] of this.metadata.entries()) {
        data[apiId] = meta
      }
      writeFileSync(this.metadataFile, JSON.stringify(data, null, 2))
    } catch (error) {
      logger.error(`Failed to save metadata: ${error}`)
    }
  }

  /**
   * Store a parsed OpenAPI specification
   */
  storeSpec(apiId: string, parsedSpec: ParsedSpec, sourceUrl?: string): APIMetadata {
    // Store raw spec
    const specFile = join(this.specsDir, `${apiId}.json`)
    writeFileSync(specFile, JSON.stringify(parsedSpec.rawSpec, null, 2))

    // Store parsed endpoints
    const endpointsFile = join(this.endpointsDir, `${apiId}.json`)
    writeFileSync(endpointsFile, JSON.stringify(parsedSpec.endpoints, null, 2))

    // Create and store metadata
    const metadata: APIMetadata = {
      apiId,
      title: parsedSpec.title,
      version: parsedSpec.version,
      description: parsedSpec.description,
      baseUrl: parsedSpec.baseUrl,
      endpointCount: parsedSpec.endpoints.length,
      specVersion: parsedSpec.specVersion,
      sourceUrl,
      registeredAt: new Date().toISOString(),
    }

    this.metadata.set(apiId, metadata)
    this.saveMetadata()

    logger.info(`Stored API ${apiId} with ${parsedSpec.endpoints.length} endpoints`)
    return metadata
  }

  /**
   * Get the raw OpenAPI spec for an API
   */
  getRawSpec(apiId: string): Record<string, unknown> | null {
    const specFile = join(this.specsDir, `${apiId}.json`)
    if (!existsSync(specFile)) {
      return null
    }

    try {
      return JSON.parse(readFileSync(specFile, "utf-8"))
    } catch (error) {
      logger.error(`Failed to read spec for ${apiId}: ${error}`)
      return null
    }
  }

  /**
   * Get all parsed endpoints for an API
   */
  getEndpoints(apiId: string): Endpoint[] | null {
    const endpointsFile = join(this.endpointsDir, `${apiId}.json`)
    if (!existsSync(endpointsFile)) {
      return null
    }

    try {
      return JSON.parse(readFileSync(endpointsFile, "utf-8"))
    } catch (error) {
      logger.error(`Failed to read endpoints for ${apiId}: ${error}`)
      return null
    }
  }

  /**
   * Get a specific endpoint by ID
   */
  getEndpoint(apiId: string, endpointId: string): Endpoint | null {
    const endpoints = this.getEndpoints(apiId)
    if (!endpoints) {
      return null
    }

    return endpoints.find((e) => e.endpointId === endpointId) ?? null
  }

  /**
   * Get metadata for an API
   */
  getMetadata(apiId: string): APIMetadata | null {
    return this.metadata.get(apiId) ?? null
  }

  /**
   * List all registered APIs
   */
  listApis(): APIMetadata[] {
    return Array.from(this.metadata.values())
  }

  /**
   * Check if an API is registered
   */
  hasApi(apiId: string): boolean {
    return this.metadata.has(apiId)
  }

  /**
   * Delete an API and all its data
   */
  deleteApi(apiId: string): boolean {
    if (!this.metadata.has(apiId)) {
      return false
    }

    // Delete spec file
    const specFile = join(this.specsDir, `${apiId}.json`)
    if (existsSync(specFile)) {
      rmSync(specFile)
    }

    // Delete endpoints file
    const endpointsFile = join(this.endpointsDir, `${apiId}.json`)
    if (existsSync(endpointsFile)) {
      rmSync(endpointsFile)
    }

    // Remove from metadata
    this.metadata.delete(apiId)
    this.saveMetadata()

    logger.info(`Deleted API ${apiId}`)
    return true
  }

  /**
   * Get all endpoint IDs for an API
   */
  getEndpointIds(apiId: string): string[] {
    const endpoints = this.getEndpoints(apiId)
    if (!endpoints) {
      return []
    }

    return endpoints.map((e) => e.endpointId)
  }

  /**
   * Search endpoints by tag
   */
  getEndpointsByTag(apiId: string, tag: string): Endpoint[] {
    const endpoints = this.getEndpoints(apiId)
    if (!endpoints) {
      return []
    }

    return endpoints.filter((e) => e.tags.some((t) => t.toLowerCase() === tag.toLowerCase()))
  }

  /**
   * Get the storage directory
   */
  getStorageDir(): string {
    return this.storageDir
  }
}
