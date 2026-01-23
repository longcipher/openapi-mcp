# Dynamic API Registration & Orchestration Design

> **openapi-mcp v2.0** - Transform from static OpenAPI server to dynamic API orchestration system

---

## Executive Summary

This document describes the architectural changes needed to transform `openapi-mcp` from a static, single-spec MCP server into a dynamic, multi-API orchestration system. The key improvements are:

1. **Dynamic API Registration** - Register multiple OpenAPI specs at runtime instead of a fixed spec at startup
2. **Semantic Search** - Find relevant endpoints using vector embeddings (without external LLM for embeddings)
3. **Dependency Analysis** - Build and traverse dependency graphs between endpoints
4. **Workflow Planning** - Expose structured workflow data to the MCP client's LLM for intelligent orchestration
5. **Generic Execution** - Execute multi-step workflows with data flow between steps

### Key Design Decision: No External LLM Dependency

- Uses **local embeddings** via `@xenova/transformers` (ONNX-based, runs in-process)
- Relies on the **MCP client's LLM** for workflow planning and parameter extraction
- Provides **structured data** to enable the client LLM to make intelligent decisions

This eliminates the need for users to configure an additional API key.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Core Components](#2-core-components)
3. [Data Flow Pipelines](#3-data-flow-pipelines)
4. [Storage Layer](#4-storage-layer)
5. [MCP Tools](#5-mcp-tools)
6. [Embedding Strategy](#6-embedding-strategy)
7. [Workflow Execution](#7-workflow-execution)
8. [Migration Path](#8-migration-path)
9. [Example Walkthrough](#9-example-walkthrough)

---

## 1. Architecture Overview

### High-Level Architecture

```
                            OPENAPI-MCP v2.0 ARCHITECTURE

    +------------------+     +--------------------------------------------------+
    |   MCP Client     |     |              OPENAPI-MCP SERVER                  |
    |   (Claude/LLM)   |     |                                                  |
    |                  |     |  +------------+  +------------+  +------------+  |
    |  User: "Get      |────>|  |   MCP      |  | Retrieval  |  | Execution  |  |
    |   weather in     |     |  |  Tools     |  |  Pipeline  |  |  Pipeline  |  |
    |   Tokyo"         |     |  +-----+------+  +-----+------+  +-----+------+  |
    |                  |     |        |              |              |           |
    +------------------+     |        v              v              v           |
                             |  +------------+  +------------+  +------------+  |
                             |  | Ingestion  |  |  Storage   |  |   HTTP     |  |
                             |  |  Pipeline  |  |   Layer    |  |  Executor  |  |
                             |  +------------+  +------------+  +------------+  |
                             +--------------------------------------------------+
                                       |              |              |
                                       v              v              v
                             +------------+  +------------+  +------------+
                             |   Local    |  |   JSON     |  |  Target    |
                             | Embeddings |  |   Files    |  |  APIs      |
                             +------------+  +------------+  +------------+
```

### Design Principles

| Principle | Implementation |
|-----------|----------------|
| **No External LLM** | Uses local embeddings, client LLM does planning |
| **API-Agnostic** | Works with any OpenAPI 3.x or Swagger 2.0 spec |
| **Semantic Search** | Local ONNX embeddings for endpoint discovery |
| **Dependency-Aware** | Graph analysis tracks parameter flow between endpoints |
| **Generic Execution** | JSONPath-based data flow, no hardcoded logic |
| **Zero Config** | Works out of box with `bun openapi-mcp` |

---

## 2. Core Components

### 2.1 Directory Structure

```
src/
├── index.ts                      # Entry point
├── cli.ts                        # CLI with new dynamic mode
├── errors.ts                     # Error types
├── logger.ts                     # Logging utilities
│
├── adapter/                      # Existing OpenAPI adapter
│   ├── openapi-adapter.ts
│   └── types.ts
│
├── loader/                       # Existing spec loaders
│   ├── file-loader.ts
│   ├── url-loader.ts
│   ├── parser.ts
│   └── types.ts
│
├── server/                       # MCP Server (enhanced)
│   ├── mcp-server.ts            # Dynamic server with new tools
│   └── types.ts
│
├── ingestion/                    # NEW: API ingestion pipeline
│   ├── index.ts
│   ├── parser.ts                # Enhanced OpenAPI parser
│   ├── graph-builder.ts         # Dependency graph builder
│   ├── embedder.ts              # Local embedding generator
│   └── indexer.ts               # Orchestrates ingestion
│
├── stores/                       # NEW: Storage layer
│   ├── index.ts
│   ├── spec-store.ts            # Parsed specs & metadata
│   ├── vector-store.ts          # Embeddings with similarity search
│   └── graph-store.ts           # Dependency graphs
│
├── retrieval/                    # NEW: Retrieval pipeline
│   ├── index.ts
│   ├── vector-search.ts         # Semantic search
│   └── graph-expander.ts        # Dependency expansion
│
└── execution/                    # NEW: Execution layer
    ├── index.ts
    ├── http-executor.ts         # HTTP request handling
    ├── auth-handler.ts          # Credential management
    ├── schema-formatter.ts      # LLM-friendly schema formatting
    └── workflow-executor.ts     # Multi-step execution
```

### 2.2 Data Directory Structure

```
~/.openapi-mcp/                   # Default storage root (configurable)
├── specs/{api_id}.json           # Raw OpenAPI specs
├── endpoints/{api_id}.json       # Parsed endpoint data
├── graphs/{api_id}.json          # Dependency graphs
├── embeddings/{api_id}.json      # Endpoint embeddings
├── apis.json                     # API metadata index
└── auth.json                     # Authentication credentials
```

---

## 3. Data Flow Pipelines

### 3.1 Ingestion Pipeline (API Registration)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         INGESTION PIPELINE                               │
│                                                                          │
│   OpenAPI Spec (URL or File)                                             │
│         │                                                                │
│         ▼                                                                │
│   ┌─────────────────┐                                                   │
│   │  OpenAPIParser  │ ─── Fetch spec, parse endpoints, resolve $refs    │
│   │  (enhanced)     │     Extract required_params & returned_fields     │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   ┌─────────────────┐                                                   │
│   │   SpecStore     │ ─── Store raw spec + parsed endpoints as JSON     │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   ┌─────────────────┐                                                   │
│   │ GraphBuilder    │ ─── Analyze dependencies between endpoints        │
│   │                 │     Build directed graph (parameter flows)        │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   ┌─────────────────┐                                                   │
│   │  GraphStore     │ ─── Persist graph as JSON                         │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   ┌─────────────────┐                                                   │
│   │ LocalEmbedder   │ ─── Generate embeddings locally using             │
│   │                 │     @xenova/transformers (all-MiniLM-L6-v2)       │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   ┌─────────────────┐                                                   │
│   │  VectorStore    │ ─── Store embeddings in memory/JSON with index    │
│   └─────────────────┘                                                   │
└─────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Retrieval Pipeline (Query Processing)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         RETRIEVAL PIPELINE                               │
│                                                                          │
│   Query: "Get weather in Tokyo"                                          │
│         │                                                                │
│         ▼                                                                │
│   ┌─────────────────┐                                                   │
│   │ VectorSearcher  │ ─── Embed query locally, compute similarities     │
│   │                 │     Return top-K relevant endpoints                │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   ┌─────────────────┐                                                   │
│   │ GraphExpander   │ ─── Add dependent endpoints from graph            │
│   │                 │     E.g., weather needs geocoding first           │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   ┌─────────────────┐                                                   │
│   │ SchemaFormatter │ ─── Format endpoint schemas for LLM consumption   │
│   │                 │     Include parameter details & dependencies      │
│   └────────┬────────┘                                                   │
│            │                                                             │
│            ▼                                                             │
│   Return structured data to client LLM for planning                      │
└─────────────────────────────────────────────────────────────────────────┘
```

### 3.3 Execution Pipeline

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         EXECUTION PIPELINE                               │
│                                                                          │
│   Workflow Plan (from client LLM)                                        │
│         │                                                                │
│         ▼                                                                │
│   ┌─────────────────────────────────────────────────────────────────┐   │
│   │                    WorkflowExecutor                              │   │
│   │                                                                  │   │
│   │   For each step:                                                 │   │
│   │   ┌─────────────────┐                                           │   │
│   │   │ Resolve Params  │ ─── Literal values or JSONPath extraction │   │
│   │   └────────┬────────┘                                           │   │
│   │            │                                                     │   │
│   │            ▼                                                     │   │
│   │   ┌─────────────────┐                                           │   │
│   │   │ Categorize      │ ─── path_params, query_params, body       │   │
│   │   └────────┬────────┘                                           │   │
│   │            │                                                     │   │
│   │            ▼                                                     │   │
│   │   ┌─────────────────┐     ┌─────────────────┐                   │   │
│   │   │ HTTPExecutor    │◄────│  AuthHandler    │                   │   │
│   │   │                 │     │ (inject creds)  │                   │   │
│   │   └────────┬────────┘     └─────────────────┘                   │   │
│   │            │                                                     │   │
│   │            ▼                                                     │   │
│   │   ┌─────────────────┐                                           │   │
│   │   │ Extract Outputs │ ─── JSONPath on response                  │   │
│   │   └────────┬────────┘                                           │   │
│   │            │                                                     │   │
│   │            ▼                                                     │   │
│   │   Store for next step                                            │   │
│   └─────────────────────────────────────────────────────────────────┘   │
│            │                                                             │
│            ▼                                                             │
│   WorkflowResult {steps[], final_result}                                 │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Storage Layer

### 4.1 SpecStore

**Purpose:** Persists raw OpenAPI specs and parsed endpoint data

**Key Data Structures:**

```typescript
interface Endpoint {
  endpointId: string          // "GET /users/{id}"
  path: string                // "/users/{id}"
  method: string              // "GET"
  summary: string             // "Get user by ID"
  description: string
  parameters: Parameter[]
  requestBody?: RequestBody
  responses: Record<string, Response>
  tags: string[]
  operationId?: string
  deprecated: boolean
  servers: string[]
  requiredParams: string[]    // For dependency detection
  returnedFields: string[]    // For dependency detection
}

interface APIMetadata {
  apiId: string
  title: string
  version: string
  description: string
  baseUrl: string
  endpointCount: number
  specVersion: string
  sourceUrl?: string
  registeredAt: string
}
```

### 4.2 VectorStore

**Purpose:** Semantic search over endpoint embeddings

**Implementation:** In-memory with JSON persistence (no external DB needed)

**Features:**
- Cosine similarity search
- Metadata filtering (by API, method, tags)
- Configurable top-K results

### 4.3 GraphStore

**Purpose:** Endpoint dependency graph storage

**Implementation:** JSON serialization of graph structure

**Graph Structure:**
- **Nodes:** Endpoint IDs (e.g., `"POST /orders"`)
- **Edges:** Dependencies with metadata:
  ```json
  {
    "source": "POST /orders",
    "target": "GET /products/{id}",
    "parameter": "product_id",
    "type": "body_param",
    "confidence": 0.8
  }
  ```

---

## 5. MCP Tools

### 5.1 Available Tools

| Tool | Description | Key Parameters |
|------|-------------|----------------|
| `register_api` | Ingest OpenAPI spec | `api_id`, `spec_source` (URL or path) |
| `list_apis` | Show registered APIs | - |
| `delete_api` | Remove API and all data | `api_id` |
| `search_endpoints` | Semantic endpoint search | `query`, `api_id?`, `top_k?` |
| `get_endpoint_schema` | Get detailed endpoint info | `api_id`, `endpoint_id` |
| `get_workflow` | Get workflow with dependencies | `query`, `api_id`, `max_steps?` |
| `set_api_auth` | Configure authentication | `api_id`, `auth_type`, credentials |
| `call_endpoint` | Execute single endpoint | `api_id`, `endpoint_id`, params |
| `execute_workflow` | Run multi-step workflow | `workflow` object with steps |

### 5.2 Tool Flow Example

```
User: "What's the weather in Paris?"

Claude: [calls search_endpoints] query="weather coordinates geocoding"
        → Returns: geocoding endpoint + weather endpoint

Claude: [calls get_workflow] query="get weather in Paris"
        → Returns endpoints with dependency info and schemas

Claude: [calls set_api_auth] for weather API
        → Configures API key

Claude: [calls execute_workflow] with planned steps
        → Step 1: Geocode "Paris" → {lat: 48.8566, lon: 2.3522}
        → Step 2: Get weather at coordinates → weather data

Claude: "The current weather in Paris is 18°C with clear skies."
```

### 5.3 Workflow Schema

The `execute_workflow` tool accepts a structured workflow plan:

```typescript
interface WorkflowStep {
  stepNumber: number
  endpointId: string
  purpose: string
  parameters: Record<string, {
    value: unknown          // Literal value or null
    source: string          // "literal", "step_N.field"
  }>
  outputMapping: Record<string, string>  // JSONPath expressions
}

interface Workflow {
  apiId: string
  steps: WorkflowStep[]
}
```

---

## 6. Embedding Strategy

### 6.1 Local Embeddings with @xenova/transformers

We use `@xenova/transformers` to run the `all-MiniLM-L6-v2` model locally:

**Advantages:**
- No API key required
- Fast inference (~50ms per embedding)
- 384-dimensional vectors (compact)
- Good semantic quality for code/API search

**Embedding Text Format:**
```
{METHOD} {path} | {summary} | {description[:200]} | {operation_id_words} |
Category: {tags} | Parameters: {param_names}
```

**Example:**
```
POST /orders | Create order | Category: orders | Parameters: product_id, quantity
```

### 6.2 Similarity Search

```typescript
function cosineSimilarity(a: number[], b: number[]): number {
  let dotProduct = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB))
}
```

---

## 7. Workflow Execution

### 7.1 Parameter Resolution

**Source Types:**

| Source | Resolution |
|--------|------------|
| `"literal"` | Use the value directly |
| `"step_N.field"` | Extract from step N's output via JSONPath |

**JSONPath Evaluation:**
- Handles: `.field`, `[N]`, `[N].field`, nested paths
- Example: `$[0].lat` extracts first array element's `lat` field

### 7.2 Parameter Categorization

Based on endpoint definition, resolved parameters are categorized:

| Category | Location | Example |
|----------|----------|---------|
| Path | URL path | `/users/{id}` → `/users/123` |
| Query | URL params | `?lat=35.67&lon=139.65` |
| Body | Request body | `{"name": "Max", "status": "available"}` |
| Header | Request headers | `Authorization: Bearer token` |

### 7.3 Authentication

**Supported Auth Types:**

| Type | Header/Param | Example |
|------|--------------|---------|
| `api_key` | Custom header | `X-API-Key: abc123` |
| `api_key_query` | Query parameter | `?api_key=abc123` |
| `bearer` | Authorization header | `Bearer token123` |
| `basic` | Authorization header | `Basic base64(user:pass)` |
| `custom_header` | Any headers | `{"X-Custom": "value"}` |

---

## 8. Migration Path

### 8.1 Backward Compatibility

The existing static mode remains fully functional:

```bash
# Legacy mode (unchanged)
openapi-mcp ./api.yaml
openapi-mcp https://api.example.com/openapi.json

# New dynamic mode
openapi-mcp --dynamic
openapi-mcp --dynamic --storage-dir ~/.my-apis
```

### 8.2 CLI Changes

```bash
# New options
openapi-mcp [options] [source]

Options:
  --dynamic                   Start in dynamic mode (no fixed spec)
  --storage-dir <dir>         Data storage directory (default: ~/.openapi-mcp)
  --preload <api_id>=<source> Pre-register an API at startup
  
# Examples
openapi-mcp --dynamic
openapi-mcp --dynamic --preload weather=./weather-api.yaml
openapi-mcp --dynamic --preload petstore=https://petstore.swagger.io/v3/openapi.json
```

### 8.3 MCP Configuration

```json
{
  "mcpServers": {
    "openapi": {
      "command": "openapi-mcp",
      "args": ["--dynamic"],
      "env": {}
    }
  }
}
```

---

## 9. Example Walkthrough

### Scenario: "Get weather in Tokyo"

#### Step 1: Register Weather API

```
Claude: [calls register_api]
  api_id: "openweather"
  spec_source: "https://api.openweathermap.org/openapi.json"

Result:
  - Parsed 15 endpoints
  - Built dependency graph (geocoding → weather)
  - Generated embeddings for all endpoints
```

#### Step 2: User Query

```
User: "What's the weather in Tokyo?"
```

#### Step 3: Semantic Search

```
Claude: [calls search_endpoints]
  query: "weather city temperature"
  api_id: "openweather"
  top_k: 5

Result:
  1. GET /data/2.5/weather (score: 0.89)
  2. GET /geo/1.0/direct (score: 0.72)
  3. GET /data/2.5/forecast (score: 0.65)
```

#### Step 4: Get Workflow with Dependencies

```
Claude: [calls get_workflow]
  query: "get weather in Tokyo"
  api_id: "openweather"

Result:
  {
    "endpoints": [
      {
        "endpointId": "GET /geo/1.0/direct",
        "purpose": "Convert city name to coordinates",
        "dependsOn": [],
        "provides": ["lat", "lon"],
        "schema": { ... }
      },
      {
        "endpointId": "GET /data/2.5/weather",
        "purpose": "Get current weather data",
        "dependsOn": ["lat", "lon"],
        "provides": ["weather_data"],
        "schema": { ... }
      }
    ],
    "suggestedFlow": "geocoding → weather"
  }
```

#### Step 5: Configure Authentication

```
Claude: [calls set_api_auth]
  api_id: "openweather"
  auth_type: "api_key_query"
  api_key: "user's key"
  api_key_param: "appid"
```

#### Step 6: Execute Workflow

```
Claude: [calls execute_workflow]
  {
    "apiId": "openweather",
    "steps": [
      {
        "stepNumber": 1,
        "endpointId": "GET /geo/1.0/direct",
        "parameters": {
          "q": { "value": "Tokyo", "source": "literal" },
          "limit": { "value": 1, "source": "literal" }
        },
        "outputMapping": {
          "lat": "$[0].lat",
          "lon": "$[0].lon"
        }
      },
      {
        "stepNumber": 2,
        "endpointId": "GET /data/2.5/weather",
        "parameters": {
          "lat": { "value": null, "source": "step_1.lat" },
          "lon": { "value": null, "source": "step_1.lon" },
          "units": { "value": "metric", "source": "literal" }
        },
        "outputMapping": {}
      }
    ]
  }

Result:
  {
    "success": true,
    "steps": [
      {
        "stepNumber": 1,
        "response": [{"lat": 35.6762, "lon": 139.6503, "name": "Tokyo"}],
        "extractedData": {"lat": 35.6762, "lon": 139.6503}
      },
      {
        "stepNumber": 2,
        "response": {
          "main": {"temp": 22.5, "humidity": 65},
          "weather": [{"description": "clear sky"}]
        }
      }
    ],
    "finalResult": { ... }
  }
```

#### Step 7: Claude's Response

```
Claude: "The current weather in Tokyo is 22.5°C with clear skies and 65% humidity."
```

---

## 10. Dependencies

### New Runtime Dependencies

```json
{
  "@xenova/transformers": "^2.17.0",   // Local embeddings
  "jsonpath-plus": "^8.0.0"             // JSONPath evaluation
}
```

### No Additional External Services

- No ChromaDB (use in-memory + JSON persistence)
- No OpenAI API (use local embeddings)
- No external databases

---

## 11. Performance Considerations

### Embedding Generation

- First embedding takes ~2-3 seconds (model loading)
- Subsequent embeddings: ~50ms each
- Batch processing for multiple endpoints

### Storage

- JSON files for persistence (simple, portable)
- In-memory caching for active APIs
- Lazy loading of embeddings on demand

### Search

- Linear scan with cosine similarity (fast for <10K endpoints)
- Pre-computed norms for faster similarity calculation

---

## 12. Future Enhancements

1. **Persistent Vector Index** - HNSW or similar for larger scale
2. **Cross-API Workflows** - Chain endpoints across different APIs
3. **Caching Layer** - Cache API responses for repeated calls
4. **Rate Limiting** - Built-in rate limiting per API
5. **OpenAPI 3.1 Support** - Full JSON Schema support
6. **WebSocket Support** - For streaming APIs
