// CLI implementation

import { Command } from "commander"
import { version } from "../package.json"
import { logger, setVerbose } from "./logger"
import { createDynamicMCPServer, createMCPServer } from "./server"

export function createCLI(): Command {
  const program = new Command()

  program
    .name("openapi-mcp")
    .description("Convert OpenAPI specifications to MCP (Model Context Protocol) servers")
    .version(version)

  // Static mode: serve a single OpenAPI spec (legacy/simple mode)
  program
    .command("serve")
    .description("Start MCP server with a single OpenAPI spec (static mode)")
    .argument("<source>", "OpenAPI spec file path or URL (supports JSON, YAML, TOML)")
    .option("-b, --base-url <url>", "Override the base URL for API requests")
    .option("-H, --header <header...>", "Add custom headers (format: 'Name: Value')", [])
    .option("-t, --timeout <ms>", "Request timeout in milliseconds", "30000")
    .option("-n, --name <name>", "Server name", "openapi-mcp")
    .option("-v, --verbose", "Enable verbose logging")
    .action(async (source: string, options: StaticModeOptions) => {
      if (options.verbose) {
        setVerbose(true)
      }

      const headers = parseHeaders(options.header ?? [])

      try {
        await createMCPServer({
          source,
          name: options.name,
          baseUrl: options.baseUrl,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
          timeout: Number.parseInt(options.timeout, 10),
        })
      } catch (error) {
        logger.error("Failed to start server:", error)
        process.exit(1)
      }
    })

  // Dynamic mode: start server that can register multiple APIs at runtime
  program
    .command("dynamic")
    .description("Start MCP server in dynamic mode (register APIs at runtime)")
    .option("-d, --data-dir <path>", "Data directory for storing API specs and embeddings")
    .option("-n, --name <name>", "Server name", "openapi-mcp-dynamic")
    .option("-v, --verbose", "Enable verbose logging")
    .action(async (options: DynamicModeOptions) => {
      if (options.verbose) {
        setVerbose(true)
      }

      try {
        await createDynamicMCPServer({
          name: options.name,
          dataDir: options.dataDir,
        })
      } catch (error) {
        logger.error("Failed to start dynamic server:", error)
        process.exit(1)
      }
    })

  // Default command (for backward compatibility): treat as static mode with source argument
  program
    .argument("[source]", "OpenAPI spec file path or URL (for static mode)")
    .option("-b, --base-url <url>", "Override the base URL for API requests")
    .option("-H, --header <header...>", "Add custom headers (format: 'Name: Value')", [])
    .option("-t, --timeout <ms>", "Request timeout in milliseconds", "30000")
    .option("-n, --name <name>", "Server name", "openapi-mcp")
    .option("-v, --verbose", "Enable verbose logging")
    .option("-d, --dynamic", "Start in dynamic mode (no source required)")
    .option("--data-dir <path>", "Data directory for dynamic mode")
    .action(async (source: string | undefined, options: CLIOptions) => {
      if (options.verbose) {
        setVerbose(true)
      }

      // If --dynamic flag or no source, start in dynamic mode
      if (options.dynamic || !source) {
        try {
          await createDynamicMCPServer({
            name: options.name ?? "openapi-mcp-dynamic",
            dataDir: options.dataDir,
          })
        } catch (error) {
          logger.error("Failed to start dynamic server:", error)
          process.exit(1)
        }
        return
      }

      // Static mode with source
      const headers = parseHeaders(options.header ?? [])

      try {
        await createMCPServer({
          source,
          name: options.name,
          baseUrl: options.baseUrl,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
          timeout: Number.parseInt(options.timeout, 10),
        })
      } catch (error) {
        logger.error("Failed to start server:", error)
        process.exit(1)
      }
    })

  return program
}

/**
 * Parse header strings into a record
 */
function parseHeaders(headerStrings: string[]): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const header of headerStrings) {
    const colonIndex = header.indexOf(":")
    if (colonIndex > 0) {
      const name = header.substring(0, colonIndex).trim()
      const value = header.substring(colonIndex + 1).trim()
      headers[name] = value
    }
  }
  return headers
}

interface StaticModeOptions {
  baseUrl?: string
  header?: string[]
  timeout: string
  name: string
  verbose?: boolean
}

interface DynamicModeOptions {
  dataDir?: string
  name: string
  verbose?: boolean
}

interface CLIOptions {
  baseUrl?: string
  header?: string[]
  timeout: string
  name?: string
  verbose?: boolean
  dynamic?: boolean
  dataDir?: string
}
