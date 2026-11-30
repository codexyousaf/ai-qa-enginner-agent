import fs from "node:fs";
import path from "node:path";
import { explore } from "./agentLoop.ts";
import { launchBrowser } from "./browser.ts";
import { runTest } from "./executor.ts";
import { judgeTest } from "./judge.ts";
import { readPage } from "./pageReader.ts";
import { generateTests } from "./planner.ts";
import { buildReport } from "./reporter.ts";
import type { ProgressEvent, RunReport, TestedCase } from "./types.ts";

function formatTimestampId(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

export interface RunOptions {
  maxExploreSteps?: number;
  maxTests?: number;
  bugFocus?: string;
  onProgress?: (event: ProgressEvent) => void;
}

export async function runQaSession(url: string, options: RunOptions = {}): Promise<RunReport> {
  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("Target URL must start with http:// or https://");
  }

  const startedDate = new Date();
  const runId = formatTimestampId(startedDate);
  const maxExploreSteps = options.maxExploreSteps ?? 10;
  const maxTests = options.maxTests ?? 5;
  const bugFocus = options.bugFocus?.trim() || undefined;
  const emit = options.onProgress ?? (() => {});

  fs.mkdirSync("reports/screenshots", { recursive: true });

  emit({ type: "status", message: `Launching headless Chromium for ${url}...` });
  if (bugFocus) {
    emit({ type: "status", message: `Custom bug focus active: ${bugFocus}` });
  }
  const browser = await launchBrowser();

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    emit({ type: "status", message: "Exploring application screens and interactive controls..." });
    const { log: exploreLog, discoveredStates } = await explore(
      page,
      url,
      maxExploreSteps,
      (step) => {
        const target = [step.selector, step.value !== undefined ? `"${step.value}"` : ""]
          .filter(Boolean)
          .join(" ");
        const detail = step.error
          ? `ERR: ${step.error}`
          : step.reason || "";
        emit({
          type: "explore",
          message: `Step #${step.step}: ${step.action}${target ? ` ${target}` : ""}${detail ? ` — ${detail}` : ""}`,
          data: step,
        });
      },
      bugFocus
    );

    if (discoveredStates.length === 0) {
      discoveredStates.push(await readPage(page));
    }

    emit({
      type: "status",
      message: `Discovered ${discoveredStates.length} screen state(s). Generating QA test suite...`,
    });

    const tests = await generateTests(discoveredStates, exploreLog, maxTests, bugFocus);
    emit({
      type: "tests_planned",
      message: `Planned ${tests.length} test case(s). Executing in Playwright...`,
      data: tests,
    });

    const testedCases: TestedCase[] = [];
    for (let i = 0; i < tests.length; i++) {
      const test = tests[i];
      emit({
        type: "status",
        message: `Running test ${i + 1}/${tests.length}: ${test.name}`,
      });

      const result = await runTest(page, test, url, "reports/screenshots");
      emit({
        type: "status",
        message: `Judging test ${i + 1}/${tests.length}: ${test.name}`,
      });

      const verdict = await judgeTest(test, result);
      const tested: TestedCase = { test, result, verdict };
      testedCases.push(tested);

      emit({
        type: "test_result",
        message: `[${verdict.verdict.toUpperCase()}] ${test.name} — ${verdict.reason}`,
        data: tested,
      });
    }

    const finishedDate = new Date();
    const summary = {
      total: testedCases.length,
      passed: testedCases.filter((t) => t.verdict.verdict === "pass").length,
      failed: testedCases.filter((t) => t.verdict.verdict === "fail").length,
      high: testedCases.filter((t) => t.verdict.verdict === "fail" && t.verdict.severity === "high").length,
      medium: testedCases.filter((t) => t.verdict.verdict === "fail" && t.verdict.severity === "medium").length,
      low: testedCases.filter((t) => t.verdict.verdict === "fail" && t.verdict.severity === "low").length,
    };

    const reportHtmlPath = path.posix.join("reports", `report_${runId}.html`);
    const runJsonPath = path.posix.join("reports", `run_${runId}.json`);

    const report: RunReport = {
      id: runId,
      url,
      started: startedDate.toISOString(),
      finished: finishedDate.toISOString(),
      duration_ms: finishedDate.getTime() - startedDate.getTime(),
      explore_log: exploreLog,
      tests: testedCases,
      report_html_path: reportHtmlPath,
      run_json_path: runJsonPath,
      summary,
    };

    buildReport(report, reportHtmlPath);

    // Save JSON run log (omit bulky base64 in JSON log to keep run_<timestamp>.json readable)
    const jsonLog = {
      ...report,
      tests: report.tests.map((t) => ({
        ...t,
        result: { ...t.result, screenshot_base64: undefined },
      })),
    };
    fs.writeFileSync(runJsonPath, JSON.stringify(jsonLog, null, 2), "utf-8");

    emit({
      type: "complete",
      message: `Run complete: ${summary.failed} bug(s) found across ${summary.total} tests.`,
      data: report,
    });

    return report;
  } finally {
    await browser.close();
  }
}
