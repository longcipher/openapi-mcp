#!/usr/bin/env node

// openapi-mcp main entry point

import { createCLI } from "./cli"

const cli = createCLI()
cli.parse()
