export type AllowedAction = "goto" | "fill" | "click" | "press" | "wait" | "screenshot";

export interface ElementInfo {
  selector: string;
  tag: string;
  type: string;
  text: string;
  placeholder: string;
  value?: string;
  visible: boolean;
}

export interface OverflowingElement {
  selector: string;
  textSample: string;
  overflowPx: number;
}

export interface LayoutMetrics {
  viewportWidth: number;
  docScrollWidth: number;
  horizontalOverflowPx: number;
  overflowingElements: OverflowingElement[];
}

export interface PageState {
  url: string;
  title: string;
  elements: ElementInfo[];
  text: string;
  layout: LayoutMetrics;
}

export interface TestStep {
  action: AllowedAction;
  selector?: string;
  value?: string;
}

export interface TestCase {
  name: string;
  steps: TestStep[];
  expected: string;
}

export interface StepExecution extends TestStep {
  ok: boolean;
  note?: string;
}

export interface TestResult {
  name: string;
  steps_run: StepExecution[];
  error: string | null;
  console_errors: string[];
  screenshot: string | null;
  screenshot_base64: string | null;
  page_text_before: string;
  page_text_after: string;
  elements_after: ElementInfo[];
  layout_after: LayoutMetrics | null;
}

export interface Verdict {
  verdict: "pass" | "fail";
  reason: string;
  severity: "low" | "medium" | "high";
}

export interface TestedCase {
  test: TestCase;
  result: TestResult;
  verdict: Verdict;
}

export interface ExploreStep {
  step: number;
  action: string;
  selector?: string;
  value?: string;
  reason?: string;
  page_url: string;
  page_text_snippet: string;
  elements_count: number;
  error?: string | null;
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  high: number;
  medium: number;
  low: number;
}

export interface RunReport {
  id: string;
  url: string;
  started: string;
  finished: string;
  duration_ms: number;
  explore_log: ExploreStep[];
  tests: TestedCase[];
  report_html_path: string;
  run_json_path: string;
  summary: RunSummary;
}

export interface EvalBug {
  id: number;
  name: string;
  keywords: string[];
}

export interface EvalRunDetail {
  run_index: number;
  run_id: string;
  caught_ids: number[];
  caught_count: number;
  total_planted: number;
  false_positives: number;
  failed_reasons: string[];
  report_html_path: string;
}

export interface EvalResults {
  started: string;
  url: string;
  runs_count: number;
  total_planted: number;
  average_caught: number;
  average_false_positives: number;
  runs: EvalRunDetail[];
  bugs: EvalBug[];
}

export interface ProgressEvent {
  type: "status" | "explore" | "tests_planned" | "test_result" | "complete" | "error";
  message: string;
  data?: unknown;
}
