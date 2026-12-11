import type { NavigatorActionRisk } from '../core/contracts';
import type { NavigatorNavigationDriver, NavigatorPlannedAction } from '../navigation/navigation-engine';

export const NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION = 1 as const;

export interface NavigatorQaRunnerActionRequest {
  protocolVersion: typeof NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION;
  runId: string;
  origin: string;
  featureId: string;
  workflowId: string;
  stepId: string;
  controlId: string;
  completionSignal: string;
  risk: NavigatorActionRisk;
}

export interface NavigatorQaRunnerActionReceipt {
  protocolVersion: typeof NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION;
  runId: string;
  controlId: string;
  status: 'PASS' | 'FAIL' | 'BLOCKED';
  /** Safe operational detail only. Must not contain credentials or clinical data. */
  message: string;
  /** Host-owned references; evidence content remains inside the authorized QA environment. */
  evidenceIds?: readonly string[];
}

/**
 * Host-provided transport to an authorized Node.js QA runner. The browser bundle sends registered
 * IDs only; selector resolution, synthetic values, Playwright, and evidence storage stay host-side.
 */
export interface NavigatorQaRunnerTransport {
  executeAction(
    request: NavigatorQaRunnerActionRequest,
    signal?: AbortSignal,
  ): Promise<NavigatorQaRunnerActionReceipt>;
  cleanupSession(runId: string, signal: AbortSignal): Promise<void>;
}

export interface NavigatorQaRunnerDriverOptions {
  runId: string;
  origin: string;
  transport: NavigatorQaRunnerTransport;
  onReceipt?(receipt: NavigatorQaRunnerActionReceipt): void;
}

/** Adapts the workflow engine to the validated host-side QA runner transport. */
export class NavigatorQaRunnerDriver implements NavigatorNavigationDriver {
  private readonly runId: string;
  private readonly origin: string;

  constructor(private readonly options: NavigatorQaRunnerDriverOptions) {
    this.runId = validId(options.runId, 'run ID');
    this.origin = validOrigin(options.origin);
  }

  async actionReady(
    action: NavigatorPlannedAction,
    _index: number,
    _total: number,
    signal: AbortSignal,
  ): Promise<void> {
    const request: NavigatorQaRunnerActionRequest = {
      protocolVersion: NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION,
      runId: this.runId,
      origin: this.origin,
      featureId: validId(action.featureId, 'feature ID'),
      workflowId: validId(action.workflowId, 'workflow ID'),
      stepId: validId(action.step.id, 'step ID'),
      controlId: validId(action.controlId, 'control ID'),
      completionSignal: validId(action.completionSignal, 'completion signal'),
      risk: action.step.risk,
    };
    const activeSignal = signal ?? new AbortController().signal;
    const receipt = validateReceipt(await this.options.transport.executeAction(request, activeSignal), request);
    this.options.onReceipt?.(receipt);
    if (receipt.status !== 'PASS') throw new Error(receipt.message);
  }

  async cleanup(signal: AbortSignal): Promise<void> {
    await this.options.transport.cleanupSession(this.runId, signal);
  }
}

function validateReceipt(
  value: NavigatorQaRunnerActionReceipt,
  request: NavigatorQaRunnerActionRequest,
): NavigatorQaRunnerActionReceipt {
  if (!value || value.protocolVersion !== NAVIGATOR_QA_RUNNER_PROTOCOL_VERSION ||
      value.runId !== request.runId || value.controlId !== request.controlId ||
      !['PASS', 'FAIL', 'BLOCKED'].includes(value.status) ||
      typeof value.message !== 'string' || !value.message.trim() || value.message.length > 500 ||
      value.evidenceIds?.some((id) => !isId(id)))
    throw new Error('The QA runner returned an invalid action receipt.');
  return { ...value, message: value.message.trim(), evidenceIds: value.evidenceIds ? [...value.evidenceIds] : undefined };
}

function validId(value: string, label: string): string {
  if (!isId(value)) throw new Error(`The Navigator QA ${label} is invalid.`);
  return value;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/.test(value);
}

function validOrigin(value: string): string {
  try {
    const url = new URL(value);
    if (url.origin !== value || url.username || url.password || !/^https?:$/.test(url.protocol)) throw new Error();
    return value;
  } catch {
    throw new Error('The Navigator QA origin is invalid.');
  }
}
