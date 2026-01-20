# openapi-mcp Design Document

## 1. Project Overview

### 1.1 Project Goals
`openapi-mcp` is a CLI tool that converts OpenAPI specification files into an MCP (Model Context Protocol) Server. With this tool, users can quickly expose any REST API conforming to the OpenAPI specification as MCP tools for AI assistants (such as Claude Desktop, VS Code Copilot, etc.) to invoke.

### 1.2 Core Features
- **OpenAPI Spec Parsing**: Support for JSON, YAML, TOML format OpenAPI 3.x specification files
- **Local/Remote Spec Support**: Support for local file paths and HTTP/HTTPS URLs
- **Automatic Tool Generation**: Automatically generate MCP tools based on OpenAPI specification
- **MCP Server**: Implement standard MCP protocol with STDIO transport
- **Easy Integration**: Easily integrate with MCP clients like VS Code, Claude Desktop

### 1.3 Technology Stack
- **Runtime**: Bun
- **Language**: TypeScript
- **Code Style**: Biome (lint + format)
- **Core Dependencies**:
  - `@modelcontextprotocol/sdk` - MCP TypeScript SDK
  - `yaml` - YAML parsing
  - `@iarna/toml` - TOML parsing
  - `commander` - CLI framework

## 2. System Architecture

### 2.1 Overall Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        MCP Clients                               │
│  (Claude Desktop, VS Code, Cursor, etc.)                        │
└─────────────────────────────────────────────────────────────────┘
                              │
                              │ STDIO (JSON-RPC)
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      openapi-mcp Server                          │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                    MCP Protocol Layer                       ││
│  │  - Tool Discovery (list_tools)                              ││
│  │  - Tool Execution (call_tool)                               ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                    Tool Adapter Layer                       ││
│  │  - OpenAPI → MCP Tool Conversion                            ││
│  │  - Request/Response Mapping                                 ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                   OpenAPI Parser                            ││
│  │  - Spec Parsing & Validation                                ││
│  │  - Operation Discovery                                      ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                   Spec Loader Layer                         ││
│  │  - Local File Loader (JSON/YAML/TOML)                       ││
│  │  - Remote URL Loader                                        ││
│  │  - Format Detection & Parsing                               ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
                              │
                              │ HTTP/HTTPS
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Target REST API Server                        │
│  (Defined in OpenAPI Spec)                                       │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 Module Design

#### 2.2.1 CLI Module (`src/cli.ts`)
Responsible for command-line argument parsing and program entry:
```typescript
interface CLIOptions {
  spec: string;           // OpenAPI spec path or URL
  name?: string;          // MCP server name
  baseUrl?: string;       // Override server URL in spec
  headers?: string[];     // Custom request headers
  timeout?: number;       // Request timeout
  verbose?: boolean;      // Verbose log output
}
```

#### 2.2.2 Spec Loader Module (`src/loader/`)
Responsible for loading and parsing OpenAPI specifications:

```typescript
// src/loader/types.ts
interface SpecLoader {
  load(source: string): Promise<OpenAPISpec>;
}

// src/loader/file-loader.ts
class FileLoader implements SpecLoader {
  async load(path: string): Promise<OpenAPISpec>;
}

// src/loader/url-loader.ts  
class UrlLoader implements SpecLoader {
  async load(url: string): Promise<OpenAPISpec>;
}

// src/loader/parser.ts
class SpecParser {
  parse(content: string, format: 'json' | 'yaml' | 'toml'): OpenAPISpec;
  detectFormat(content: string, filename?: string): 'json' | 'yaml' | 'toml';
}
```

#### 2.2.3 Tool Adapter Module (`src/adapter/`)
Responsible for converting OpenAPI operations to MCP tools:

```typescript
// src/adapter/openapi-adapter.ts
class OpenAPIAdapter {
  constructor(spec: OpenAPISpec, options?: AdapterOptions);
  
  // Get all available tool definitions in MCP format
  getToolDefinitions(): MCPTool[];
  
  // Execute tool invocation
  async executeTool(name: string, args: Record<string, unknown>): Promise<MCPToolResult>;
}

// src/adapter/types.ts
interface MCPTool {
  name: string;
  description: string;
  inputSchema: JSONSchema;
}

interface MCPToolResult {
  content: Array<{
    type: 'text' | 'image' | 'resource';
    text?: string;
    data?: string;
    mimeType?: string;
  }>;
  isError?: boolean;
}
```

#### 2.2.4 MCP Server Module (`src/server/`)
Implements MCP protocol server:

```typescript
// src/server/mcp-server.ts
class OpenAPIMCPServer {
  private server: Server;
  private adapter: OpenAPIAdapter;
  
  constructor(adapter: OpenAPIAdapter, options: ServerOptions);
  
  // Start server (STDIO)
  async start(): Promise<void>;
  
  // Handle tool list request
  private handleListTools(): MCPTool[];
  
  // Handle tool call request
  private async handleCallTool(name: string, args: unknown): Promise<MCPToolResult>;
}
```

### 2.3 Data Flow

```
1. User starts CLI
   │
   ▼
2. Parse command-line arguments
   │
   ▼
3. Load OpenAPI spec
   ├── Local file: FileLoader
   └── Remote URL: UrlLoader
   │
   ▼
4. Parse spec content
   ├── JSON: JSON.parse()
   ├── YAML: yaml.parse()
   └── TOML: toml.parse()
   │
   ▼
5. Create OpenAPIAdapter
   │ (Parse operations, generate tool definitions)
   ▼
6. Create MCP Server
   │
   ▼
7. Start STDIO transport
   │
   ▼
8. Wait for MCP client requests
   │
   ├── list_tools → Return tool list
   └── call_tool → Execute API call
```

## 3. API Design

### 3.1 CLI Interface

```bash
# Basic usage
openapi-mcp --spec <path-or-url>

# Full options
openapi-mcp \
  --spec ./api-spec.yaml \           # Required: OpenAPI spec file path or URL
  --name my-api-server \             # Optional: MCP server name (default from spec info.title)
  --base-url https://api.example.com \ # Optional: Override server URL in spec
  --header "Authorization: Bearer xxx" \ # Optional: Add request header (can use multiple times)
  --timeout 30000 \                  # Optional: Request timeout (ms, default 30000)
  --verbose                          # Optional: Enable verbose logging

# Examples
openapi-mcp --spec https://api.github.com/openapi.json
openapi-mcp --spec ./petstore.yaml --name petstore
openapi-mcp --spec ./api.json --header "X-API-Key: secret"
```

### 3.2 MCP Protocol Interface

#### 3.2.1 Server Info
```json
{
  "name": "openapi-mcp",
  "version": "1.0.0"
}
```

#### 3.2.2 Tools
Each OpenAPI operation is converted to an MCP tool:

```json
{
  "name": "list_pets",
  "description": "List all pets in the store",
  "inputSchema": {
    "type": "object",
    "properties": {
      "limit": {
        "type": "integer",
        "description": "Maximum number of pets to return"
      },
      "status": {
        "type": "string",
        "enum": ["available", "pending", "sold"],
        "description": "Filter by status"
      }
    }
  }
}
```

#### 3.2.3 Tool Naming Rules
- Prefer `operationId` from OpenAPI spec
- If no `operationId`, generate from HTTP method and path
- Convert to `snake_case` format
- Maximum 60 characters

## 4. Configuration & Integration

### 4.1 Claude Desktop Integration

Config file location: `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)

```json
{
  "mcpServers": {
    "petstore-api": {
      "command": "bunx",
      "args": [
        "openapi-mcp",
        "--spec",
        "/path/to/petstore.yaml"
      ]
    },
    "github-api": {
      "command": "bunx",
      "args": [
        "openapi-mcp",
        "--spec",
        "https://api.github.com/openapi.json",
        "--header",
        "Authorization: Bearer ${GITHUB_TOKEN}"
      ],
      "env": {
        "GITHUB_TOKEN": "your-github-token"
      }
    }
  }
}
```

### 4.2 VS Code Integration

Configure in VS Code's settings.json or `.vscode/mcp.json`:

```json
{
  "mcp.servers": {
    "petstore": {
      "command": "bunx",
      "args": ["openapi-mcp", "--spec", "${workspaceFolder}/openapi.yaml"]
    }
  }
}
```

### 4.3 Environment Variables

Support configuration via environment variables:

| Environment Variable | Description | Default |
|---------------------|-------------|---------|
| `OPENAPI_MCP_TIMEOUT` | Request timeout (ms) | 30000 |
| `OPENAPI_MCP_VERBOSE` | Enable verbose logging | false |
| `OPENAPI_MCP_BASE_URL` | Override base URL | - |

## 5. Error Handling

### 5.1 Error Types

```typescript
// src/errors.ts
class OpenAPIMCPError extends Error {
  constructor(message: string, public code: string, public details?: unknown);
}

class SpecLoadError extends OpenAPIMCPError {
  // Spec loading failed
}

class SpecParseError extends OpenAPIMCPError {
  // Spec parsing failed
}

class ToolExecutionError extends OpenAPIMCPError {
  // Tool execution failed
}

class HTTPError extends OpenAPIMCPError {
  constructor(message: string, public statusCode: number, public response?: unknown);
}
```

### 5.2 Error Response Format

```json
{
  "content": [
    {
      "type": "text",
      "text": "Error executing tool 'create_pet': HTTP 401 Unauthorized"
    }
  ],
  "isError": true
}
```

## 6. Logging & Debugging

### 6.1 Log Levels

Since MCP uses STDIO transport, all logs must be output to STDERR:

```typescript
// src/logger.ts
const logger = {
  debug: (msg: string) => process.stderr.write(`[DEBUG] ${msg}\n`),
  info: (msg: string) => process.stderr.write(`[INFO] ${msg}\n`),
  warn: (msg: string) => process.stderr.write(`[WARN] ${msg}\n`),
  error: (msg: string) => process.stderr.write(`[ERROR] ${msg}\n`),
};
```

### 6.2 Debug Mode

Use `--verbose` flag to enable detailed logging:
- Spec loading progress
- Tool discovery logs
- API request/response details
- Error stack traces

## 7. Security Considerations

### 7.1 Sensitive Information Handling
- API keys and sensitive info should be passed via environment variables
- Auto-mask Authorization headers and API keys in logs
- Support reading header values from env vars (`${ENV_VAR}` syntax)

### 7.2 Request Validation
- Validate OpenAPI spec legality
- Validate tool parameters against JSON Schema
- Limit request timeout

### 7.3 Network Security
- Only allow HTTPS URLs for loading remote specs (configurable to allow HTTP)
- Support custom CA certificates

## 8. Performance Optimization

### 8.1 Spec Caching
- Remote specs can optionally be cached locally
- Support ETag/Last-Modified conditional requests

### 8.2 Connection Reuse
- HTTP connection pool reuse
- Keep-Alive support

## 9. Project Structure

```
openapi-mcp/
├── src/
│   ├── index.ts              # Main entry
│   ├── cli.ts                # CLI parsing
│   ├── logger.ts             # Logging utility
│   ├── errors.ts             # Error definitions
│   ├── loader/
│   │   ├── index.ts          # Loader exports
│   │   ├── types.ts          # Type definitions
│   │   ├── file-loader.ts    # File loading
│   │   ├── url-loader.ts     # URL loading
│   │   └── parser.ts         # Format parsing
│   ├── adapter/
│   │   ├── index.ts          # Adapter exports
│   │   ├── types.ts          # Type definitions
│   │   └── openapi-adapter.ts # OpenAPI adapter
│   └── server/
│       ├── index.ts          # Server exports
│       └── mcp-server.ts     # MCP server implementation
├── tests/
│   ├── loader/
│   ├── adapter/
│   └── server/
├── examples/
│   ├── petstore.yaml         # Example OpenAPI spec
│   └── httpbin.json          # HTTPBin API example
├── docs/
│   ├── design.md             # Design document
│   └── tasks.md              # Task list
├── package.json
├── tsconfig.json
├── biome.json
└── README.md
```

## 10. Dependency Management

### 10.1 Production Dependencies

```json
{
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.2.0",
    "commander": "^12.0.0",
    "yaml": "^2.4.0",
    "@iarna/toml": "^2.2.5"
  }
}
```

### 10.2 Development Dependencies

```json
{
  "devDependencies": {
    "typescript": "^5.9.0",
    "@types/bun": "latest",
    "@biomejs/biome": "^1.9.0"
  }
}
```

## 11. Version Plan

### v1.0.0 (MVP)
- [x] Design document
- [x] Basic CLI framework
- [x] Local file loading (JSON/YAML/TOML)
- [x] URL remote loading
- [x] OpenAPI parsing and tool generation
- [x] MCP Server implementation
- [x] Claude Desktop integration docs

### v1.1.0
- [ ] Spec caching
- [ ] Authentication scheme support (API Key, OAuth)
- [ ] VS Code integration docs

### v2.0.0
- [ ] HTTP/SSE transport support
- [ ] Multiple spec merging
- [ ] Configuration file support
