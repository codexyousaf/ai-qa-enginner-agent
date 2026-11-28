import fs from "node:fs";
import path from "node:path";
import { runQaSession } from "./runner.ts";
import type { EvalBug, EvalResults, EvalRunDetail, ProgressEvent, RunReport } from "./types.ts";

/**
 * Load the planted-bugs answer key. Only the evaluator reads this file;
 * the QA agent under test must never access eval/bugs.json.
 */
export function loadPlantedBugs(): EvalBug[] {
  const bugsPath = path.resolve("eval/bugs.json");
  const raw = fs.readFileSync(bugsPath, "utf-8");
  return JSON.parse(raw) as EvalBug[];
}

export function loadLatestEvalResults(): EvalResults | null {
  const resultsPath = path.resolve("eval/results.json");
  if (!fs.existsSync(resultsPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(resultsPath, "utf-8")) as EvalResults;
  } catch {
    return null;
  }
}

/**
 * Score a single QA run by matching failed test titles and judge reasons
 * against each planted bug's keyword list. Unmatched failures count as false positives.
 */
export function scoreReportAgainstBugs(
  report: RunReport,
  bugs: EvalBug[],
  runIndex: number
): EvalRunDetail {
  const failedCases = report.tests.filter((t) => t.verdict.verdict === "fail");
  const caughtIds = new Set<number>();
  let falsePositives = 0;

  for (const fc of failedCases) {
    const haystack = `${fc.test.name} ${fc.verdict.reason}`.toLowerCase();
    let matchedAny = false;
    for (const bug of bugs) {
      if (bug.keywords.some((kw) => haystack.includes(kw.toLowerCase()))) {
        caughtIds.add(bug.id);
        matchedAny = true;
      }
    }
    if (!matchedAny) {
      falsePositives += 1;
    }
  }

  return {
    run_index: runIndex,
    run_id: report.id,
    caught_ids: Array.from(caughtIds).sort((a, b) => a - b),
    caught_count: caughtIds.size,
    total_planted: bugs.length,
    false_positives: falsePositives,
    failed_reasons: failedCases.map((fc) => `${fc.test.name}: ${fc.verdict.reason}`),
    report_html_path: report.report_html_path,
  };
}

/**
 * Run the QA agent multiple times (default 3) against the target app and average
 * the scores, because LLM exploration and test generation are non-deterministic.
 */
export async function runEvalBenchmark(
  url: string,
  runsCount = 3,
  onProgress?: (event: ProgressEvent) => void
): Promise<EvalResults> {
  const bugs = loadPlantedBugs();
  const started = new Date().toISOString();
  const runs: EvalRunDetail[] = [];
  const emit = onProgress ?? (() => {});

  for (let i = 1; i <= runsCount; i++) {
    emit({
      type: "status",
      message: `Eval Run ${i}/${runsCount}: starting QA agent on ${url}...`,
    });

    const report = await runQaSession(url, {
      onProgress: (ev) => {
        emit({
          ...ev,
          message: `[Eval ${i}/${runsCount}] ${ev.message}`,
        });
      },
    });

    const detail = scoreReportAgainstBugs(report, bugs, i);
    runs.push(detail);

    emit({
      type: "status",
      message: `Eval Run ${i}/${runsCount} finished: caught ${detail.caught_count}/${detail.total_planted} planted bugs (${detail.false_positives} false positives).`,
      data: detail,
    });
  }

  const averageCaught =
    runs.length > 0 ? Number((runs.reduce((acc, r) => acc + r.caught_count, 0) / runs.length).toFixed(2)) : 0;
  const averageFalsePositives =
    runs.length > 0 ? Number((runs.reduce((acc, r) => acc + r.false_positives, 0) / runs.length).toFixed(2)) : 0;

  const evalResults: EvalResults = {
    started,
    url,
    runs_count: runsCount,
    total_planted: bugs.length,
    average_caught: averageCaught,
    average_false_positives: averageFalsePositives,
    runs,
    bugs,
  };

  // Persist results so both CLI and UI can inspect the latest benchmark.
  fs.writeFileSync(path.resolve("eval/results.json"), JSON.stringify(evalResults, null, 2), "utf-8");
  emit({
    type: "complete",
    message: `Eval complete: average ${averageCaught}/${bugs.length} planted bugs caught across ${runsCount} runs.`,
    data: evalResults,
  });

  return evalResults;
}
