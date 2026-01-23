# Dynamic API Implementation Tasks

> Task list for implementing dynamic API registration and orchestration in openapi-mcp

---

## Overview

Total estimated effort: ~15-20 tasks across 6 phases

**Legend:**
- ⬜ Not started
- 🔄 In progress
- ✅ Completed
- ⏸️ Blocked

---

## Phase 1: Core Infrastructure & Types

### Task 1.1: Define Core Types and Interfaces ⬜

**File:** `src/types/index.ts`

**Description:**
Create comprehensive TypeScript interfaces for all core data structures used throughout the system.

**Deliverables:**
- `Endpoint` interface with `requiredParams` and `returnedFields`
- `ParsedSpec` interface
- `APIMetadata` interface
- `DependencyEdge` interface
- `WorkflowStep` and `Workflow` interfaces
- `SearchResult` interface
- Auth-related types

**Acceptance Criteria:**
- All types are properly documented with JSDoc
- Types are exported from `src/types/index.ts`
- No `any` types except where absolutely necessary

---

### Task 1.2: Implement Enhanced OpenAPI Parser ⬜

**Files:**
- `src/ingestion/parser.ts`
- `src/ingestion/types.ts`

**Description:**
Enhance the existing parser to extract additional metadata needed for dependency analysis: `requiredParams` and `returnedFields` from response schemas.

**Deliverables:**
- `EnhancedParser` class
- Extract required parameters from path, query, body
- Extract returned fields from response schemas
- Handle `$ref` resolution
- Support OpenAPI 3.x and Swagger 2.0

**Acceptance Criteria:**
- Parser extracts all endpoint metadata
- Correctly identifies ID-like fields (e.g., `user_id`, `id`, `uuid`)
- Unit tests with petstore.yaml fixture
- `bun run build` passes

---

### Task 1.3: Implement SpecStore ⬜

**File:** `src/stores/spec-store.ts`

**Description:**
Storage layer for raw OpenAPI specs and parsed endpoint data.

**Deliverables:**
- `SpecStore` class
- Store/retrieve raw specs as JSON
- Store/retrieve parsed endpoints
- API metadata index management
- File-based persistence to `~/.openapi-mcp/`

**Methods:**
```typescript
class SpecStore {
  storeSpec(apiId: string, spec: ParsedSpec, sourceUrl?: string): APIMetadata
  getRawSpec(apiId: string): object | null
  getEndpoints(apiId: string): Endpoint[] | null
  getEndpoint(apiId: string, endpointId: string): Endpoint | null
  listApis(): APIMetadata[]
  deleteApi(apiId: string): boolean
}
```

**Acceptance Criteria:**
- Data persists across restarts
- Thread-safe file operations
- Unit tests for all CRUD operations

---

## Phase 2: Dependency Graph

### Task 2.1: Implement Dependency Graph Builder ⬜

**File:** `src/ingestion/graph-builder.ts`

**Description:**
Analyze parameter flows between endpoints to build a directed dependency graph.

**Deliverables:**
- `DependencyGraphBuilder` class
- Dependency detection strategies:
  - Direct field match (e.g., `product_id` matches `id` from products endpoint)
  - Entity mapping (e.g., `user_id` → `/users` endpoints)
  - Tag-based matching
- Confidence scoring for dependencies

**Dependency Detection Logic:**
```typescript
interface DependencyEdge {
  source: string        // endpoint that needs something
  target: string        // endpoint that provides something
  parameter: string     // what is needed
  type: 'path_param' | 'query_param' | 'body_param'
  confidence: number    // 0.0 to 1.0
}
```

**Acceptance Criteria:**
- Correctly identifies dependencies in petstore spec
- Handles complex parameter name variations
- Unit tests with various OpenAPI fixtures

---

### Task 2.2: Implement GraphStore ⬜

**File:** `src/stores/graph-store.ts`

**Description:**
Persist and query dependency graphs.

**Deliverables:**
- `GraphStore` class
- JSON serialization/deserialization
- Graph traversal methods

**Methods:**
```typescript
class GraphStore {
  storeGraph(apiId: string, graph: DependencyGraph): void
  getGraph(apiId: string): DependencyGraph | null
  getDependencies(apiId: string, endpointId: string): DependencyEdge[]
  getDependents(apiId: string, endpointId: string): DependencyEdge[]
  getFullDependencyChain(apiId: string, endpointId: string, maxDepth: number): string[]
  deleteGraph(apiId: string): boolean
}
```

**Acceptance Criteria:**
- Graph persists correctly to JSON
- Traversal methods work for various graph structures
- Unit tests for graph operations

---

## Phase 3: Embeddings & Semantic Search

### Task 3.1: Implement Local Embedder ⬜

**File:** `src/ingestion/embedder.ts`

**Description:**
Generate embeddings locally using `@xenova/transformers` with the `all-MiniLM-L6-v2` model.

**Deliverables:**
- `LocalEmbedder` class
- Lazy model loading (load on first use)
- Batch embedding support
- Text preparation from endpoint metadata

**Methods:**
```typescript
class LocalEmbedder {
  async embedEndpoint(endpoint: Endpoint, apiId: string): Promise<EndpointEmbedding>
  async embedEndpoints(endpoints: Endpoint[], apiId: string): Promise<EndpointEmbedding[]>
  async embedQuery(query: string): Promise<number[]>
}
```

**Embedding Text Format:**
```
{METHOD} {path} | {summary} | {description[:200]} |
Category: {tags} | Parameters: {param_names}
```

**Acceptance Criteria:**
- Model loads successfully
- Embeddings are 384-dimensional vectors
- Batch processing for efficiency
- Unit tests for embedding generation

---

### Task 3.2: Implement VectorStore ⬜

**File:** `src/stores/vector-store.ts`

**Description:**
In-memory vector store with JSON persistence for semantic search.

**Deliverables:**
- `VectorStore` class
- Cosine similarity search
- Metadata filtering
- JSON persistence

**Methods:**
```typescript
class VectorStore {
  addEndpoint(endpointId: string, apiId: string, embedding: number[], metadata: object): void
  addEndpointsBatch(endpoints: EndpointEmbedding[]): void
  search(queryEmbedding: number[], options: SearchOptions): SearchResult[]
  deleteByApiId(apiId: string): void
}

interface SearchOptions {
  apiId?: string
  topK?: number
  minScore?: number
  filterDeprecated?: boolean
}
```

**Acceptance Criteria:**
- Fast similarity search (<10ms for 1000 endpoints)
- Correct cosine similarity implementation
- Persistence works across restarts
- Unit tests for search operations

---

### Task 3.3: Implement VectorSearcher ⬜

**File:** `src/retrieval/vector-search.ts`

**Description:**
High-level semantic search interface with query expansion.

**Deliverables:**
- `VectorSearcher` class
- Query expansion (synonyms)
- Result enhancement with endpoint metadata
- Filtering by method, tags

**Methods:**
```typescript
class VectorSearcher {
  search(query: string, options?: SearchOptions): Promise<VectorSearchResult[]>
  searchWithExpansion(query: string, options?: SearchOptions): Promise<VectorSearchResult[]>
  searchByMethod(query: string, method: string, options?: SearchOptions): Promise<VectorSearchResult[]>
}
```

**Acceptance Criteria:**
- Search returns relevant endpoints
- Query expansion improves recall
- Proper score ordering
- Unit tests

---

## Phase 4: Retrieval Pipeline

### Task 4.1: Implement Graph Expander ⬜

**File:** `src/retrieval/graph-expander.ts`

**Description:**
Augment search results with dependent endpoints from the dependency graph.

**Deliverables:**
- `GraphExpander` class
- Expand search results with dependencies
- Score adjustment for dependencies
- Max depth limiting

**Logic:**
1. Take vector search results
2. For each endpoint, find dependencies in graph
3. Add dependencies to result set
4. Adjust scores: `dependency_score = base_score * 0.8 * confidence`

**Acceptance Criteria:**
- Dependencies are correctly added
- Scores are properly adjusted
- No duplicate endpoints in results
- Unit tests

---

### Task 4.2: Implement Schema Formatter ⬜

**File:** `src/execution/schema-formatter.ts`

**Description:**
Format endpoint schemas in an LLM-friendly way for the client to use in workflow planning.

**Deliverables:**
- `SchemaFormatter` class
- Clean, readable schema representation
- Parameter grouping by location
- Dependency information inclusion

**Output Format:**
```typescript
interface FormattedEndpoint {
  endpointId: string
  method: string
  path: string
  summary: string
  parameters: {
    path: FormattedParam[]
    query: FormattedParam[]
    body?: FormattedBodySchema
  }
  responses: FormattedResponse[]
  dependencies: string[]
  provides: string[]
}
```

**Acceptance Criteria:**
- Output is clear and actionable for LLM
- All parameter details are included
- Unit tests

---

### Task 4.3: Implement API Indexer ⬜

**File:** `src/ingestion/indexer.ts`

**Description:**
Orchestrates the entire ingestion pipeline: parse → store → graph → embed.

**Deliverables:**
- `APIIndexer` class
- Coordinate all ingestion steps
- Error handling and rollback
- Progress reporting

**Methods:**
```typescript
class APIIndexer {
  async indexApi(apiId: string, specSource: string): Promise<IndexingResult>
  async reindexApi(apiId: string): Promise<IndexingResult>
  async deleteApi(apiId: string): Promise<boolean>
}

interface IndexingResult {
  success: boolean
  apiId: string
  endpointCount: number
  edgeCount: number
  embeddingCount: number
  errors?: string[]
}
```

**Acceptance Criteria:**
- Full pipeline works end-to-end
- Errors are properly reported
- Partial failures handled gracefully
- Integration tests

---

## Phase 5: Execution Layer

### Task 5.1: Implement Auth Handler ⬜

**File:** `src/execution/auth-handler.ts`

**Description:**
Manage API credentials and inject them into requests.

**Deliverables:**
- `AuthHandler` class
- Credential storage (encrypted or plain JSON)
- Support for multiple auth types
- Request modification for auth

**Supported Auth Types:**
```typescript
type AuthType = 
  | 'api_key'        // Header: X-API-Key
  | 'api_key_query'  // Query param: ?api_key=xxx
  | 'bearer'         // Header: Authorization: Bearer xxx
  | 'basic'          // Header: Authorization: Basic xxx
  | 'custom_header'  // Custom headers
```

**Methods:**
```typescript
class AuthHandler {
  setAuth(apiId: string, config: AuthConfig): void
  getAuth(apiId: string): AuthConfig | null
  applyAuth(apiId: string, request: RequestConfig): RequestConfig
  deleteAuth(apiId: string): boolean
}
```

**Acceptance Criteria:**
- All auth types work correctly
- Credentials persist to disk
- Request modification is correct
- Unit tests

---

### Task 5.2: Implement HTTP Executor ⬜

**File:** `src/execution/http-executor.ts`

**Description:**
Execute HTTP requests to target APIs with proper parameter handling.

**Deliverables:**
- `HTTPExecutor` class
- Path parameter substitution
- Query parameter encoding
- Body serialization
- Response parsing
- Error extraction

**Methods:**
```typescript
class HTTPExecutor {
  async callEndpoint(
    endpoint: Endpoint,
    apiId: string,
    pathParams: Record<string, unknown>,
    queryParams: Record<string, unknown>,
    body?: unknown
  ): Promise<APICallResult>
}

interface APICallResult {
  success: boolean
  statusCode: number
  body: unknown
  headers: Record<string, string>
  errorMessage?: string
}
```

**Acceptance Criteria:**
- Correct URL construction
- Proper parameter encoding
- Error extraction from responses
- Timeout handling
- Unit tests with mock server

---

### Task 5.3: Implement Workflow Executor ⬜

**File:** `src/execution/workflow-executor.ts`

**Description:**
Execute multi-step workflows with parameter resolution and data flow.

**Deliverables:**
- `WorkflowExecutor` class
- Parameter resolution from previous steps
- JSONPath evaluation for data extraction
- Step-by-step execution with error handling

**Methods:**
```typescript
class WorkflowExecutor {
  async execute(
    workflow: Workflow,
    apiId: string,
    additionalParams?: Record<string, unknown>
  ): Promise<WorkflowResult>
}

interface WorkflowResult {
  success: boolean
  steps: StepResult[]
  finalResult: unknown
  error?: string
}
```

**JSONPath Support:**
- `$.field` - Direct field access
- `$[0]` - Array index
- `$[0].field` - Array index + field
- `$.nested.field` - Nested access

**Acceptance Criteria:**
- Multi-step workflows execute correctly
- Data flows between steps via JSONPath
- Errors stop execution and report properly
- Unit tests with mock HTTP

---

## Phase 6: MCP Server Integration

### Task 6.1: Implement Dynamic MCP Server ⬜

**File:** `src/server/mcp-server.ts` (enhanced)

**Description:**
Enhance the MCP server to support dynamic API registration and the new tools.

**Deliverables:**
- `DynamicMCPServer` class
- Initialize all stores and pipelines
- Register new tools
- Handle both static and dynamic modes

**New Tools:**
1. `register_api` - Ingest OpenAPI spec
2. `list_apis` - Show registered APIs
3. `delete_api` - Remove API
4. `search_endpoints` - Semantic search
5. `get_endpoint_schema` - Detailed endpoint info
6. `get_workflow` - Get workflow with dependencies
7. `set_api_auth` - Configure authentication
8. `call_endpoint` - Execute single endpoint
9. `execute_workflow` - Run multi-step workflow

**Acceptance Criteria:**
- All tools are properly registered
- Tool input validation works
- Error handling is consistent
- Backward compatible with static mode

---

### Task 6.2: Implement Tool Handlers ⬜

**File:** `src/server/tool-handlers.ts`

**Description:**
Implement handlers for all MCP tools.

**Deliverables:**
- Handler functions for each tool
- Input validation with Zod
- Consistent error responses
- Proper result formatting

**Tool Implementations:**
```typescript
// register_api
async function handleRegisterApi(params: RegisterApiParams): Promise<ToolResult>

// list_apis
async function handleListApis(): Promise<ToolResult>

// search_endpoints
async function handleSearchEndpoints(params: SearchParams): Promise<ToolResult>

// get_workflow
async function handleGetWorkflow(params: WorkflowParams): Promise<ToolResult>

// execute_workflow
async function handleExecuteWorkflow(params: ExecuteParams): Promise<ToolResult>

// ... etc
```

**Acceptance Criteria:**
- All tools work as documented
- Input validation catches errors
- Results are well-formatted
- Integration tests

---

### Task 6.3: Update CLI for Dynamic Mode ⬜

**File:** `src/cli.ts` (enhanced)

**Description:**
Add CLI support for the new dynamic mode.

**New Options:**
```bash
openapi-mcp [options] [source]

Options:
  --dynamic                   Start in dynamic mode (no fixed spec required)
  --storage-dir <dir>         Data storage directory (default: ~/.openapi-mcp)
  --preload <api_id>=<source> Pre-register an API at startup (can be repeated)
```

**Examples:**
```bash
# Dynamic mode
openapi-mcp --dynamic

# With preloaded APIs
openapi-mcp --dynamic --preload weather=./weather.yaml --preload pets=https://petstore.io/api.json

# Legacy mode (unchanged)
openapi-mcp ./api.yaml
```

**Acceptance Criteria:**
- New options are parsed correctly
- Backward compatibility maintained
- Help text is updated
- Dynamic mode starts successfully

---

## Phase 7: Testing & Documentation

### Task 7.1: Integration Tests ⬜

**Files:**
- `tests/integration/workflow.test.ts`
- `tests/integration/search.test.ts`
- `tests/integration/ingestion.test.ts`

**Description:**
End-to-end integration tests for the complete workflow.

**Test Scenarios:**
1. Register API → Search → Execute workflow
2. Multi-step workflow with data flow
3. Dependency graph traversal
4. Auth configuration and usage
5. Error handling at various stages

**Acceptance Criteria:**
- All integration tests pass
- Tests use real OpenAPI fixtures
- Mock HTTP server for external calls
- Coverage for happy path and error cases

---

### Task 7.2: Update README.md ⬜

**File:** `README.md`

**Description:**
Update documentation to cover new features.

**Sections to Add/Update:**
1. New Features (Dynamic API Registration)
2. Quick Start for Dynamic Mode
3. Tool Reference (all 9 tools)
4. Workflow Examples
5. Authentication Configuration
6. Storage Location
7. Migration Guide

**Acceptance Criteria:**
- Clear documentation for new features
- Examples for common use cases
- Updated CLI reference
- Badge/version updates if needed

---

### Task 7.3: Update Design Docs ⬜

**Files:**
- `docs/design.md` (update existing)
- `docs/dynamic_api_design.md` (finalize)

**Description:**
Finalize and update design documentation based on implementation.

**Acceptance Criteria:**
- Design docs reflect actual implementation
- Architecture diagrams are accurate
- API reference is complete

---

## Summary

| Phase | Tasks | Status |
|-------|-------|--------|
| Phase 1: Core Infrastructure | 3 tasks | ⬜ |
| Phase 2: Dependency Graph | 2 tasks | ⬜ |
| Phase 3: Embeddings & Search | 3 tasks | ⬜ |
| Phase 4: Retrieval Pipeline | 3 tasks | ⬜ |
| Phase 5: Execution Layer | 3 tasks | ⬜ |
| Phase 6: MCP Server | 3 tasks | ⬜ |
| Phase 7: Testing & Docs | 3 tasks | ⬜ |

**Total: 20 tasks**

---

## Implementation Order

Recommended implementation sequence:

1. **Task 1.1** - Types (foundation for everything)
2. **Task 1.2** - Enhanced Parser (needed for ingestion)
3. **Task 1.3** - SpecStore (persistence layer)
4. **Task 2.1** - Graph Builder (dependency analysis)
5. **Task 2.2** - GraphStore (persist graphs)
6. **Task 3.1** - Local Embedder (embeddings)
7. **Task 3.2** - VectorStore (store embeddings)
8. **Task 3.3** - VectorSearcher (search interface)
9. **Task 4.1** - Graph Expander (add dependencies)
10. **Task 4.2** - Schema Formatter (LLM-friendly output)
11. **Task 4.3** - API Indexer (orchestrate ingestion)
12. **Task 5.1** - Auth Handler (credentials)
13. **Task 5.2** - HTTP Executor (make API calls)
14. **Task 5.3** - Workflow Executor (multi-step)
15. **Task 6.1** - Dynamic MCP Server
16. **Task 6.2** - Tool Handlers
17. **Task 6.3** - CLI Updates
18. **Task 7.1** - Integration Tests
19. **Task 7.2** - README Updates
20. **Task 7.3** - Design Docs

---

## Notes

- Each task should include unit tests
- Run `bun run build` and `bun run lint` after each task
- Commit after each completed task
- Update task status in this document as work progresses
