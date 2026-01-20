// Logger utility - outputs to stderr for MCP STDIO compatibility

let verboseMode = false

export function setVerbose(verbose: boolean): void {
  verboseMode = verbose
}

export function isVerbose(): boolean {
  return verboseMode
}

export const logger = {
  debug: (msg: string, ...args: unknown[]): void => {
    if (verboseMode) {
      const formatted = args.length > 0 ? `${msg} ${JSON.stringify(args)}` : msg
      process.stderr.write(`[DEBUG] ${formatted}\n`)
    }
  },
  info: (msg: string, ...args: unknown[]): void => {
    const formatted = args.length > 0 ? `${msg} ${JSON.stringify(args)}` : msg
    process.stderr.write(`[INFO] ${formatted}\n`)
  },
  warn: (msg: string, ...args: unknown[]): void => {
    const formatted = args.length > 0 ? `${msg} ${JSON.stringify(args)}` : msg
    process.stderr.write(`[WARN] ${formatted}\n`)
  },
  error: (msg: string, ...args: unknown[]): void => {
    const formatted = args.length > 0 ? `${msg} ${JSON.stringify(args)}` : msg
    process.stderr.write(`[ERROR] ${formatted}\n`)
  },
}
