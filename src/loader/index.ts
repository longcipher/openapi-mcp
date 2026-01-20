// Loader module exports

import { loadFromFile } from "./file-loader"
import type { LoaderOptions, OpenAPISpec } from "./types"
import { loadFromUrl } from "./url-loader"

export { loadFromFile } from "./file-loader"
export * from "./parser"
export * from "./types"
export { loadFromUrl } from "./url-loader"

/**
 * Check if the source is a URL
 */
function isUrl(source: string): boolean {
  return source.startsWith("http://") || source.startsWith("https://")
}

/**
 * Load an OpenAPI spec from a file path or URL
 */
export async function loadSpec(source: string, options?: LoaderOptions): Promise<OpenAPISpec> {
  if (isUrl(source)) {
    return loadFromUrl(source, options)
  }
  return loadFromFile(source)
}
