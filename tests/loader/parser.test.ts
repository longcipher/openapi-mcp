// Parser tests

import { describe, expect, test } from "bun:test"
import { detectFormat, parse } from "../../src/loader/parser"

describe("detectFormat", () => {
  test("detects JSON format from extension", () => {
    expect(detectFormat("", "api.json")).toBe("json")
    expect(detectFormat("", "/path/to/api.JSON")).toBe("json")
    expect(detectFormat("", "https://example.com/api.json")).toBe("json")
  })

  test("detects YAML format from extension", () => {
    expect(detectFormat("", "api.yaml")).toBe("yaml")
    expect(detectFormat("", "api.yml")).toBe("yaml")
    expect(detectFormat("", "/path/to/api.YAML")).toBe("yaml")
  })

  test("detects TOML format from extension", () => {
    expect(detectFormat("", "api.toml")).toBe("toml")
    expect(detectFormat("", "/path/to/api.TOML")).toBe("toml")
  })

  test("detects JSON from content starting with {", () => {
    expect(detectFormat('{"openapi": "3.0.0"}')).toBe("json")
    expect(detectFormat('  { "openapi": "3.0.0" }')).toBe("json")
  })

  test("detects TOML from content with key = value", () => {
    expect(detectFormat('openapi = "3.0.0"')).toBe("toml")
  })

  test("defaults to YAML for unknown format", () => {
    expect(detectFormat("openapi: 3.0.0")).toBe("yaml")
  })
})

describe("parse", () => {
  test("parses JSON content", () => {
    const content = JSON.stringify({
      openapi: "3.0.0",
      info: { title: "Test API", version: "1.0.0" },
      paths: {},
    })
    const result = parse(content, "json")

    expect(result.openapi).toBe("3.0.0")
    expect(result.info?.title).toBe("Test API")
  })

  test("parses YAML content", () => {
    const content = `
openapi: "3.0.0"
info:
  title: Test API
  version: "1.0.0"
paths: {}
`
    const result = parse(content, "yaml")

    expect(result.openapi).toBe("3.0.0")
    expect(result.info?.title).toBe("Test API")
  })

  test("parses TOML content", () => {
    const content = `
openapi = "3.0.0"

[info]
title = "Test API"
version = "1.0.0"

[paths]
`
    const result = parse(content, "toml")

    expect(result.openapi).toBe("3.0.0")
    expect(result.info?.title).toBe("Test API")
  })

  test("throws on invalid JSON", () => {
    expect(() => parse("{invalid", "json")).toThrow()
  })

  test("throws on missing openapi version", () => {
    const content = JSON.stringify({
      info: { title: "Test", version: "1.0.0" },
      paths: {},
    })
    expect(() => parse(content, "json")).toThrow(/Missing 'openapi'/)
  })

  test("throws on missing paths", () => {
    const content = JSON.stringify({
      openapi: "3.0.0",
      info: { title: "Test", version: "1.0.0" },
    })
    expect(() => parse(content, "json")).toThrow(/Missing 'paths'/)
  })
})
