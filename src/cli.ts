// CLI implementation

import { Command } from "commander"
import { version } from "../package.json"
import { logger, setVerbose } from "./logger"
import { createMCPServer } from "./server"

export function createCLI(): Command {
  const program = new Command()

  program
    .name("openapi-mcp")
    .description("Convert OpenAPI specifications to MCP (Model Context Protocol) servers")
    .version(version)

  program
    .argument("<source>", "OpenAPI spec file path or URL (supports JSON, YAML, TOML)")
    .option("-b, --base-url <url>", "Override the base URL for API requests")
    .option("-H, --header <header...>", "Add custom headers (format: 'Name: Value')", [])
    .option("-t, --timeout <ms>", "Request timeout in milliseconds", "30000")
    .option("-n, --name <name>", "Server name", "openapi-mcp")
    .option("-v, --verbose", "Enable verbose logging")
    .action(async (source: string, options: CLIOptions) => {
      if (options.verbose) {
        setVerbose(true)
      }

      // Parse headers
      const headers: Record<string, string> = {}
      for (const header of options.header ?? []) {
        const colonIndex = header.indexOf(":")
        if (colonIndex > 0) {
          const name = header.substring(0, colonIndex).trim()
          const value = header.substring(colonIndex + 1).trim()
          headers[name] = value
        }
      }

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

interface CLIOptions {
  baseUrl?: string
  header?: string[]
  timeout: string
  name: string
  verbose?: boolean
}
