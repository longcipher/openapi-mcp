# openapi-mcp Task List

## Project Initialization

### T1: Project Basic Setup
- **Priority**: P0 (Highest)
- **Estimated Time**: 30 minutes
- **Dependencies**: None

#### Subtasks
- [x] T1.1: Create project directory structure
- [x] T1.2: Initialize `package.json`
- [x] T1.3: Configure TypeScript (`tsconfig.json`)
- [x] T1.4: Configure Biome (`biome.json`)
- [x] T1.5: Install core dependencies
- [x] T1.6: Create basic directory structure

#### Acceptance Criteria
- `bun run build` completes without errors
- `bun run lint` completes without errors
- Directory structure matches design document

---

### T2: CLI Framework Implementation
- **Priority**: P0
- **Estimated Time**: 1 hour
- **Dependencies**: T1

#### Subtasks
- [x] T2.1: Implement `src/cli.ts`
- [x] T2.2: Implement `src/logger.ts`
- [x] T2.3: Implement `src/errors.ts`
- [x] T2.4: Implement main entry `src/index.ts`

#### Acceptance Criteria
- `bunx openapi-mcp --help` shows correct help info
- `bunx openapi-mcp --version` shows version number
- Arguments parsed correctly

---

## Spec Loader Module

### T3: File Loader Implementation
- **Priority**: P0
- **Estimated Time**: 1 hour
- **Dependencies**: T1

#### Subtasks
- [x] T3.1: Define loader types `src/loader/types.ts`
- [x] T3.2: Implement format parser `src/loader/parser.ts`
- [x] T3.3: Implement file loader `src/loader/file-loader.ts`
- [x] T3.4: Export module `src/loader/index.ts`

#### Acceptance Criteria
- Can correctly load JSON format OpenAPI specs
- Can correctly load YAML format OpenAPI specs
- Throws `SpecLoadError` when file doesn't exist
- Throws `SpecParseError` for format errors

---

### T4: URL Loader Implementation
- **Priority**: P1
- **Estimated Time**: 1 hour
- **Dependencies**: T3

#### Subtasks
- [x] T4.1: Implement URL loader `src/loader/url-loader.ts`
- [x] T4.2: Implement timeout handling
- [x] T4.3: Update `src/loader/index.ts`

#### Acceptance Criteria
- Can load OpenAPI specs from HTTPS URLs
- Throws detailed error on timeout
- Friendly error message for network errors

---

### T5: TOML Format Support
- **Priority**: P2
- **Estimated Time**: 30 minutes
- **Dependencies**: T3

#### Subtasks
- [x] T5.1: Add TOML parsing in parser.ts
- [x] T5.2: Update format detection logic

#### Acceptance Criteria
- Can correctly load TOML format OpenAPI specs
- Format detection correctly identifies TOML files

---

## OpenAPI Adapter Module

### T6: OpenAPI Adapter Implementation
- **Priority**: P0
- **Estimated Time**: 3 hours
- **Dependencies**: T3

#### Subtasks
- [x] T6.1: Define adapter types `src/adapter/types.ts`
- [x] T6.2: Implement OpenAPI spec parsing
- [x] T6.3: Implement HTTP request executor
- [x] T6.4: Implement tool name generation
- [x] T6.5: Export module `src/adapter/index.ts`

#### Acceptance Criteria
- Can parse standard OpenAPI 3.0 specs
- Generated tool definitions comply with MCP protocol
- HTTP requests sent correctly and return results

---

## MCP Server Module

### T7: MCP Server Implementation
- **Priority**: P0
- **Estimated Time**: 2 hours
- **Dependencies**: T6

#### Subtasks
- [x] T7.1: Implement MCP Server `src/server/mcp-server.ts`
- [x] T7.2: Implement server initialization
- [x] T7.3: Implement tool call handling
- [x] T7.4: Export module `src/server/index.ts`

#### Acceptance Criteria
- MCP clients can connect to server
- `tools/list` returns correct tool list
- `tools/call` executes tools and returns results
- Error responses comply with MCP protocol

---

## Integration & Testing

### T8: End-to-End Integration
- **Priority**: P0
- **Estimated Time**: 1 hour
- **Dependencies**: T7

#### Subtasks
- [x] T8.1: Implement complete flow integration
- [x] T8.2: Create example OpenAPI specs

#### Acceptance Criteria
- Complete flow runs without errors
- Example APIs can be called normally

---

### T9: Unit Tests
- **Priority**: P1
- **Estimated Time**: 2 hours
- **Dependencies**: T8

#### Subtasks
- [x] T9.1: Configure test framework
- [x] T9.2: Loader module tests
- [x] T9.3: Adapter module tests

#### Acceptance Criteria
- All tests pass
- Core functionality covered

---

## Documentation & Release

### T10: README Documentation
- **Priority**: P0
- **Estimated Time**: 1 hour
- **Dependencies**: T8

#### Subtasks
- [x] T10.1: Write project introduction
- [x] T10.2: Write installation guide
- [x] T10.3: Write usage examples
- [x] T10.4: Write MCP client integration guide
- [x] T10.5: Write API reference

#### Acceptance Criteria
- README is clear and complete
- Examples are runnable
- Integration guide is accurate

---

### T11: NPM Publish Preparation
- **Priority**: P1
- **Estimated Time**: 30 minutes
- **Dependencies**: T10

#### Subtasks
- [x] T11.1: Configure `package.json` for publishing
- [x] T11.2: Add npm scripts
- [x] T11.3: Configure files for publishing

#### Acceptance Criteria
- `bun run build` generates correct package
- Package size is reasonable
- All necessary files included

---

## Progress Tracking

| Task | Status | Notes |
|------|--------|-------|
| T1 | 🟢 Completed | Project setup done |
| T2 | 🟢 Completed | CLI framework done |
| T3 | 🟢 Completed | File loader done |
| T4 | 🟢 Completed | URL loader done |
| T5 | 🟢 Completed | TOML support done |
| T6 | 🟢 Completed | OpenAPI adapter done |
| T7 | 🟢 Completed | MCP server done |
| T8 | 🟢 Completed | E2E integration done |
| T9 | 🟢 Completed | Unit tests done |
| T10 | 🟢 Completed | README done |
| T11 | 🟢 Completed | NPM publish ready |

**Legend**:
- ⚪ Not Started
- 🟡 In Progress
- 🟢 Completed
- 🔴 Blocked
