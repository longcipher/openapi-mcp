// File loader for local OpenAPI specs

import { resolve } from "node:path"
import { SpecLoadError } from "../errors"
import { logger } from "../logger"
import { detectFormat, parse } from "./parser"
import type { OpenAPISpec } from "./types"

/**
 * Load an OpenAPI spec from a local file
 */
export async function loadFromFile(filePath: string): Promise<OpenAPISpec> {
  const absolutePath = resolve(filePath)
  logger.debug(`Loading spec from file: ${absolutePath}`)

  try {
    const file = Bun.file(absolutePath)
    const exists = await file.exists()

    if (!exists) {
      throw new SpecLoadError(`File not found: ${absolutePath}`)
    }

    const content = await file.text()

    if (!content.trim()) {
      throw new SpecLoadError(`File is empty: ${absolutePath}`)
    }

    const format = detectFormat(content, absolutePath)
    logger.debug(`Detected format: ${format}`)

    const spec = parse(content, format)
    logger.debug(`Successfully loaded spec: ${spec.info.title} v${spec.info.version}`)

    return spec
  } catch (error) {
    if (error instanceof SpecLoadError) {
      throw error
    }
    throw new SpecLoadError(`Failed to load file: ${absolutePath}`, { originalError: error })
  }
}
