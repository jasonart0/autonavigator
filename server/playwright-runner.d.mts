import type {
  NavigatorQaRunnerActionReceipt,
  NavigatorQaRunnerActionRequest,
  NavigatorQaRunnerTransport,
} from 'auto-navigator';

export type NavigatorPlaywrightLocator =
  | { kind: 'testId'; value: string }
  | { kind: 'role'; value: string; name?: string }
  | { kind: 'label'; value: string }
  | { kind: 'css'; value: string };

export type NavigatorPlaywrightAction =
  | { kind: 'click' | 'check' | 'uncheck' }
  | { kind: 'press'; key: string }
  | { kind: 'fill' | 'selectOption'; value: string | ((request: NavigatorQaRunnerActionRequest, signal: AbortSignal) => string | Promise<string>) };

export interface NavigatorPlaywrightFormField {
  controlId: string;
  label: string;
  type: string;
  required: boolean;
  valid: boolean;
  optionCount: number;
}

export interface NavigatorPlaywrightControl {
  locator: NavigatorPlaywrightLocator;
  action: NavigatorPlaywrightAction;
}

export interface NavigatorPlaywrightRunnerOptions {
  /** The host's devDependency import, for example `import * as playwright from 'playwright'`. */
  playwright: { chromium: { launch(options: { headless: boolean }): Promise<any> } };
  /** Exact authorized demo/test origin. */
  baseURL: string;
  startPath?: string;
  controls: Readonly<Record<string, NavigatorPlaywrightControl>>;
  authorize(request: NavigatorQaRunnerActionRequest, signal: AbortSignal): boolean | Promise<boolean>;
  isSyntheticAccount(request: NavigatorQaRunnerActionRequest, signal: AbortSignal): boolean | Promise<boolean>;
  resolveFormValue?(
    field: NavigatorPlaywrightFormField,
    request: NavigatorQaRunnerActionRequest,
    signal: AbortSignal,
  ): string | boolean | undefined | Promise<string | boolean | undefined>;
  confirmAction?(request: NavigatorQaRunnerActionRequest, signal: AbortSignal): boolean | Promise<boolean>;
  allowMutations?: boolean;
  headless?: boolean;
  screenshot?: 'off' | 'on-failure' | 'always';
  evidenceDirectory?: string;
}

export interface NavigatorPlaywrightRunner extends NavigatorQaRunnerTransport {
  verifyControl(runId: string, controlId: string, expectation?: {
    visible?: boolean; enabled?: boolean; checked?: boolean; value?: string; valid?: boolean;
  }): Promise<boolean>;
  /** Inspects visible, labeled fields in an authorized synthetic-account session without reading field values. */
  discoverForm(
    request: NavigatorQaRunnerActionRequest,
    signal?: AbortSignal,
  ): Promise<readonly NavigatorPlaywrightFormField[]>;
  navigate(runId: string, destination: string): Promise<void>;
  closeAll(): Promise<void>;
  executeAction(request: NavigatorQaRunnerActionRequest, signal?: AbortSignal): Promise<NavigatorQaRunnerActionReceipt>;
}

/** Node-only adapter; never import this entry point from the Angular browser bundle. */
export function createNavigatorPlaywrightRunner(options: NavigatorPlaywrightRunnerOptions): NavigatorPlaywrightRunner;
