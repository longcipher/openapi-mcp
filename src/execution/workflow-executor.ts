// Workflow executor for orchestrating multi-step API calls

import { logger } from "../logger"
import type { SpecStore } from "../stores/spec-store"
import type { APICallResult, Workflow, WorkflowStep } from "../types"
import type { HttpExecutor } from "./http-executor"

/**
 * Result of a single workflow step execution
 */
export interface StepExecutionResult {
  step: WorkflowStep
  result: APICallResult
  extractedData: Record<string, unknown>
}

/**
 * Result of full workflow execution
 */
export interface WorkflowExecutionResult {
  success: boolean
  workflow: Workflow
  steps: StepExecutionResult[]
  finalData: Record<string, unknown>
  totalLatencyMs: number
  error?: string
}

/**
 * Workflow executor for multi-step API orchestration
 */
export class WorkflowExecutor {
  private httpExecutor: HttpExecutor
  private specStore: SpecStore

  constructor(httpExecutor: HttpExecutor, specStore: SpecStore) {
    this.httpExecutor = httpExecutor
    this.specStore = specStore
  }

  /**
   * Execute a workflow
   */
  async execute(workflow: Workflow): Promise<WorkflowExecutionResult> {
    const startTime = Date.now()
    const stepResults: StepExecutionResult[] = []
    const accumulatedData: Record<string, unknown> = {}

    logger.info(`Executing workflow: ${workflow.name} with ${workflow.steps.length} steps`)

    for (const step of workflow.steps) {
      logger.debug(`Executing step ${step.order}: ${step.endpointId}`)

      // Get endpoint details
      const endpoint = this.specStore.getEndpoint(step.apiId, step.endpointId)
      if (!endpoint) {
        const error = `Endpoint not found: ${step.apiId}/${step.endpointId}`
        logger.error(error)
        return {
          success: false,
          workflow,
          steps: stepResults,
          finalData: accumulatedData,
          totalLatencyMs: Date.now() - startTime,
          error,
        }
      }

      // Resolve parameter mappings from accumulated data
      const params = this.resolveParams(step, accumulatedData)

      // Execute the step
      const result = await this.httpExecutor.execute(step.apiId, endpoint, params)

      // Extract output data
      const extractedData = this.extractData(result, step.expectedOutputs)

      stepResults.push({
        step,
        result,
        extractedData,
      })

      // Accumulate data for subsequent steps
      Object.assign(accumulatedData, extractedData)

      // Stop on failure unless step is optional
      if (!result.success) {
        logger.warn(`Step ${step.order} failed: ${result.error}`)
        return {
          success: false,
          workflow,
          steps: stepResults,
          finalData: accumulatedData,
          totalLatencyMs: Date.now() - startTime,
          error: `Step ${step.order} failed: ${result.error}`,
        }
      }

      logger.debug(
        `Step ${step.order} completed, extracted: ${Object.keys(extractedData).join(", ")}`,
      )
    }

    const totalLatencyMs = Date.now() - startTime
    logger.info(`Workflow completed in ${totalLatencyMs}ms`)

    return {
      success: true,
      workflow,
      steps: stepResults,
      finalData: accumulatedData,
      totalLatencyMs,
    }
  }

  /**
   * Resolve parameters for a step using accumulated data
   */
  private resolveParams(
    step: WorkflowStep,
    accumulatedData: Record<string, unknown>,
  ): Record<string, unknown> {
    const params: Record<string, unknown> = {}

    for (const mapping of step.parameterMappings) {
      let value: unknown

      if (mapping.source === "input") {
        // Direct input value
        value = mapping.value
      } else if (mapping.source === "previous") {
        // From previous step output
        value = this.getNestedValue(accumulatedData, mapping.field || "")
      } else {
        // Unknown source, use value directly
        value = mapping.value
      }

      params[mapping.target] = value
    }

    return params
  }

  /**
   * Extract data from API response
   */
  private extractData(
    result: APICallResult,
    expectedOutputs: string[] = [],
  ): Record<string, unknown> {
    if (!result.success || !result.data) {
      return {}
    }

    const data = result.data as Record<string, unknown>
    const extracted: Record<string, unknown> = {}

    if (expectedOutputs.length === 0) {
      // No specific outputs - return all top-level fields
      return { ...data }
    }

    for (const output of expectedOutputs) {
      const value = this.getNestedValue(data, output)
      if (value !== undefined) {
        // Use the last part of the path as the key
        const key = output.split(".").pop() || output
        extracted[key] = value
      }
    }

    return extracted
  }

  /**
   * Get nested value from object using dot notation
   */
  private getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    if (!path) return obj

    const parts = path.split(".")
    let current: unknown = obj

    for (const part of parts) {
      if (current === null || current === undefined) {
        return undefined
      }

      if (typeof current === "object") {
        current = (current as Record<string, unknown>)[part]
      } else {
        return undefined
      }
    }

    return current
  }

  /**
   * Create a workflow from search results and execution order
   */
  createWorkflow(
    name: string,
    executionOrder: string[],
    apiId: string,
    inputParams: Record<string, unknown> = {},
  ): Workflow {
    const steps: WorkflowStep[] = []

    for (let i = 0; i < executionOrder.length; i++) {
      const endpointId = executionOrder[i]
      const endpoint = this.specStore.getEndpoint(apiId, endpointId)

      const parameterMappings: WorkflowStep["parameterMappings"] = []

      // Map input params for first step or any step that needs them
      if (i === 0) {
        for (const [key, value] of Object.entries(inputParams)) {
          parameterMappings.push({
            source: "input",
            target: key,
            value,
          })
        }
      }

      // For subsequent steps, map from previous outputs
      // This is simplified - real implementation would analyze dependencies
      if (endpoint) {
        for (const param of endpoint.requiredParams || []) {
          parameterMappings.push({
            source: "previous",
            target: param,
            field: param,
          })
        }
      }

      steps.push({
        order: i + 1,
        endpointId,
        apiId,
        parameterMappings,
        expectedOutputs: endpoint?.returnedFields || [],
      })
    }

    return {
      id: `workflow-${Date.now()}`,
      name,
      steps,
      createdAt: new Date().toISOString(),
    }
  }
}

/**
 * Create a WorkflowExecutor instance
 */
export function createWorkflowExecutor(
  httpExecutor: HttpExecutor,
  specStore: SpecStore,
): WorkflowExecutor {
  return new WorkflowExecutor(httpExecutor, specStore)
}
