// Error definitions for openapi-mcp

export class OpenAPIMCPError extends Error {
  constructor(
    message: string,
    public code: string,
    public details?: unknown,
  ) {
    super(message)
    this.name = "OpenAPIMCPError"
  }
}

export class SpecLoadError extends OpenAPIMCPError {
  constructor(message: string, details?: unknown) {
    super(message, "SPEC_LOAD_ERROR", details)
    this.name = "SpecLoadError"
  }
}

export class SpecParseError extends OpenAPIMCPError {
  constructor(message: string, details?: unknown) {
    super(message, "SPEC_PARSE_ERROR", details)
    this.name = "SpecParseError"
  }
}

export class ToolExecutionError extends OpenAPIMCPError {
  constructor(message: string, details?: unknown) {
    super(message, "TOOL_EXECUTION_ERROR", details)
    this.name = "ToolExecutionError"
  }
}

export class HTTPError extends OpenAPIMCPError {
  constructor(
    message: string,
    public statusCode: number,
    public response?: unknown,
  ) {
    super(message, "HTTP_ERROR", { statusCode, response })
    this.name = "HTTPError"
  }
}
