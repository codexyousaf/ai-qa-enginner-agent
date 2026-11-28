import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Trophy,
  X,
  XCircle,
} from "lucide-react";
import type {
  EvalBug,
  EvalResults,
  ProgressEvent,
  RunReport,
  TestedCase,
} from "./agent/types.ts";

type ActiveTab = "report" | "explore" | "eval" | "target";
type VerdictFilter = "all" | "fail" | "pass";

function getDefaultTargetUrl(): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/target-app/index.html`;
  }
  return "http://127.0.0.1:3000/target-app/index.html";
}

function severityTextClass(severity: string): string {
  switch (severity) {
    case "high":
      return "text-red-700";
    case "medium":
      return "text-amber-700";
    default:
      return "text-sky-700";
  }
}

export default function App() {
  const [url, setUrl] = useState<string>(getDefaultTargetUrl);
  const [isRunning, setIsRunning] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("report");
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [logs, setLogs] = useState<ProgressEvent[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [currentReport, setCurrentReport] = useState<RunReport | null>(null);
  const [pastRuns, setPastRuns] = useState<RunReport[]>([]);
  const [evalBugs, setEvalBugs] = useState<EvalBug[]>([]);
  const [evalResults, setEvalResults] = useState<EvalResults | null>(null);
  const [lightboxShot, setLightboxShot] = useState<{ src: string; title: string } | null>(null);
  const [highlightedBugIdx, setHighlightedBugIdx] = useState<number | null>(null);

  const logEndRef = useRef<HTMLDivElement | null>(null);
  const reproStepRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  useEffect(() => {
    void loadInitialData();
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  function focusBugSteps(bugIdx: number) {
    setHighlightedBugIdx(bugIdx);
    const target = reproStepRefs.current[bugIdx];
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedBugIdx((prev) => (prev === bugIdx ? null : prev));
    }, 2600);
  }

  async function loadInitialData() {
    try {
      const [runsRes, evalRes] = await Promise.all([
        fetch("/api/runs"),
        fetch("/api/eval/latest"),
      ]);
      if (runsRes.ok) {
        const runs = (await runsRes.json()) as RunReport[];
        setPastRuns(runs);
        if (runs.length > 0 && !currentReport) {
          setCurrentReport(runs[0]);
        }
      }
      if (evalRes.ok) {
        const data = (await evalRes.json()) as {
          bugs: EvalBug[];
          latest: EvalResults | null;
        };
        setEvalBugs(data.bugs || []);
        setEvalResults(data.latest || null);
      }
    } catch {
      // Non-fatal on initial boot
    }
  }

  async function streamSseEndpoint(
    endpoint: string,
    body: Record<string, unknown>,
    onEvent: (event: ProgressEvent) => void
  ) {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      const errData = (await resp.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Request failed (${resp.status})`);
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      throw new Error("Streaming response unavailable.");
    }

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() || "";

      for (const chunk of chunks) {
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr) continue;
          try {
            onEvent(JSON.parse(jsonStr) as ProgressEvent);
          } catch {
            // Ignore malformed SSE chunk
          }
        }
      }
    }
  }

  async function handleRunAgent() {
    if (!url.trim() || isRunning || isEvaluating) return;
    setIsRunning(true);
    setErrorMsg(null);
    setLogs([]);
    setActiveTab("report");

    try {
      await streamSseEndpoint("/api/run", { url: url.trim() }, (event) => {
        setLogs((prev) => [...prev, event]);
        if (event.type === "error") {
          setErrorMsg(event.message);
        } else if (event.type === "complete" && event.data) {
          const report = event.data as RunReport;
          setCurrentReport(report);
          setPastRuns((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
        }
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
    }
  }

  async function handleRunEval(runsCount: number) {
    if (!url.trim() || isRunning || isEvaluating) return;
    setIsEvaluating(true);
    setErrorMsg(null);
    setLogs([]);
    setActiveTab("eval");

    try {
      await streamSseEndpoint("/api/eval", { url: url.trim(), runs: runsCount }, (event) => {
        setLogs((prev) => [...prev, event]);
        if (event.type === "error") {
          setErrorMsg(event.message);
        } else if (event.type === "complete" && event.data) {
          setEvalResults(event.data as EvalResults);
        }
      });
      await loadInitialData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsEvaluating(false);
    }
  }

  const failedTests: TestedCase[] = useMemo(
    () => currentReport?.tests.filter((t) => t.verdict.verdict === "fail") ?? [],
    [currentReport]
  );

  const filteredTests: TestedCase[] = useMemo(() => {
    const list = currentReport?.tests ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((item) => {
      if (verdictFilter !== "all" && item.verdict.verdict !== verdictFilter) return false;
      if (!q) return true;
      return (
        item.test.name.toLowerCase().includes(q) ||
        item.verdict.reason.toLowerCase().includes(q)
      );
    });
  }, [currentReport, verdictFilter, searchQuery]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-8 px-6">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            AI QA Engineer
          </span>

          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {(
              [
                { id: "report", label: "Bug Report" },
                { id: "explore", label: "Exploration" },
                { id: "eval", label: "Eval Benchmark" },
                { id: "target", label: "Target App" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`border-b-2 py-4 text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none ${
                  activeTab === tab.id
                    ? "border-slate-900 font-semibold text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            {currentReport?.report_html_path ? (
              <a
                href={`/${currentReport.report_html_path}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                Open HTML Report
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab("target")}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                Inspect Target App
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row">
        {/* Left Workspace Sidebar: Live Agent Log & Run History */}
        <aside className="w-full border-b border-slate-200 bg-white lg:min-h-[calc(100vh-3.5rem)] lg:w-80 lg:shrink-0 lg:border-r lg:border-b-0">
          <div className="border-b border-slate-200 p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wide text-slate-500">
                Live Agent Log
              </h2>
              {(isRunning || isEvaluating) && (
                <span className="text-xs font-medium text-blue-700">Running</span>
              )}
            </div>
            <div className="h-72 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200">
              {logs.length === 0 ? (
                <p className="text-slate-400">
                  Run the agent to watch exploration steps, test generation, and judge verdicts stream live.
                </p>
              ) : (
                logs.map((entry, idx) => (
                  <div key={idx} className="mb-2 break-words">
                    <span
                      className={
                        entry.type === "error"
                          ? "text-red-400"
                          : entry.type === "complete"
                            ? "font-semibold text-emerald-400"
                            : entry.type === "test_result"
                              ? "text-amber-300"
                              : "text-sky-300"
                      }
                    >
                      {entry.type}
                    </span>
                    <span className="text-slate-500"> · </span>
                    <span>{entry.message}</span>
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </div>

          <div className="p-4">
            <h2 className="mb-3 text-xs font-semibold tracking-wide text-slate-500">
              Recent Runs
            </h2>
            {pastRuns.length === 0 ? (
              <p className="text-xs text-slate-500">No saved runs yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                {pastRuns.slice(0, 8).map((run) => {
                  const selected = currentReport?.id === run.id;
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => {
                        setCurrentReport(run);
                        setActiveTab("report");
                      }}
                      className={`w-full px-2 py-2.5 text-left transition-colors ${
                        selected ? "bg-slate-100" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                        <span className="truncate">{run.url}</span>
                        <span className="shrink-0 font-mono tabular-nums text-red-700">
                          {run.summary?.failed ?? 0} bugs
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                        <span>{new Date(run.started).toLocaleTimeString()}</span>
                        <span aria-hidden="true">·</span>
                        <span>{run.summary?.total ?? 0} tests</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Main Workspace Content */}
        <main className="min-w-0 flex-1 p-6">
          {/* Action Toolbar */}
          <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="flex-1">
                <label
                  htmlFor="target-url"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Target Application URL
                </label>
                <input
                  id="target-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="http://127.0.0.1:3000/target-app/index.html"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleRunAgent}
                  disabled={isRunning || isEvaluating}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isRunning ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  {isRunning ? "Running QA..." : "Run QA Agent"}
                </button>

                <button
                  type="button"
                  onClick={() => handleRunEval(3)}
                  disabled={isRunning || isEvaluating}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isEvaluating ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trophy className="h-4 w-4 text-amber-600" />
                  )}
                  {isEvaluating ? "Evaluating..." : "Run 3x Eval"}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </section>

          {activeTab === "report" && (
            <div className="space-y-6">
              {!currentReport ? (
                <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
                  <h2 className="text-base font-semibold text-slate-900">
                    No QA run selected
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                    Enter any web app URL above or test the built-in TaskBox app to generate tests, run Playwright, and inspect bug screenshots.
                  </p>
                  <button
                    type="button"
                    onClick={handleRunAgent}
                    disabled={isRunning || isEvaluating}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Play className="h-4 w-4" />
                    Run First QA Check
                  </button>
                </div>
              ) : (
                <>
                  {/* Metrics Strip */}
                  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-3 xl:grid-cols-6">
                    <div className="bg-white p-4">
                      <div className="text-xs font-medium text-slate-500">Tests Executed</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                        {currentReport.summary.total}
                      </div>
                    </div>
                    <div className="bg-white p-4">
                      <div className="text-xs font-medium text-slate-500">Bugs Found</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-600">
                        {currentReport.summary.failed}
                      </div>
                    </div>
                    <div className="bg-white p-4">
                      <div className="text-xs font-medium text-slate-500">Passed</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-600">
                        {currentReport.summary.passed}
                      </div>
                    </div>
                    <div className="bg-white p-4">
                      <div className="text-xs font-medium text-slate-500">Bug Density</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700">
                        {currentReport.summary.total > 0
                          ? (currentReport.summary.failed / currentReport.summary.total).toFixed(2)
                          : "0.00"}
                      </div>
                    </div>
                    <div className="bg-white p-4">
                      <div className="text-xs font-medium text-slate-500">Success Rate</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                        {currentReport.summary.total > 0
                          ? `${Math.round((currentReport.summary.passed / currentReport.summary.total) * 100)}%`
                          : "0%"}
                      </div>
                    </div>
                    <div className="bg-white p-4">
                      <div className="text-xs font-medium text-slate-500">Duration</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                        {(currentReport.duration_ms / 1000).toFixed(1)}s
                      </div>
                    </div>
                  </div>

                  {/* Detected Bugs */}
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold text-slate-900">
                        Detected Bugs ({failedTests.length})
                      </h2>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {currentReport.summary.high} high · {currentReport.summary.medium} medium ·{" "}
                        {currentReport.summary.low} low
                      </span>
                    </div>

                    {failedTests.length === 0 ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                        No bugs detected in this run.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Clickable Bug List */}
                        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
                          {failedTests.map((item, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => focusBugSteps(idx)}
                              className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                            >
                              <div className="flex min-w-0 items-baseline gap-3">
                                <span className="font-mono text-xs font-semibold tabular-nums text-slate-400">
                                  {String(idx + 1).padStart(2, "0")}
                                </span>
                                <span className="truncate text-sm font-medium text-slate-900">
                                  {item.test.name}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-3 text-xs">
                                <span className={`font-semibold uppercase ${severityTextClass(item.verdict.severity)}`}>
                                  {item.verdict.severity}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="font-medium text-blue-600 whitespace-nowrap">
                                  Jump to steps
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>

                        {failedTests.map((item, idx) => {
                          const shotSrc = item.result.screenshot_base64
                            ? `data:image/png;base64,${item.result.screenshot_base64}`
                            : item.result.screenshot
                              ? `/${item.result.screenshot}`
                              : null;
                          const isHighlighted = highlightedBugIdx === idx;

                          return (
                            <article
                              key={idx}
                              className="rounded-xl border border-slate-200 bg-white p-5"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h3 className="text-base font-bold text-slate-900">
                                  {idx + 1}. {item.test.name}
                                </h3>
                                <div className="flex items-center gap-2 text-xs font-semibold">
                                  <span className={severityTextClass(item.verdict.severity)}>
                                    {item.verdict.severity.toUpperCase()} SEVERITY
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span className="font-mono text-slate-500 tabular-nums">
                                    {item.test.steps.length} steps
                                  </span>
                                </div>
                              </div>

                              <div className="mt-3 grid grid-cols-1 gap-6 lg:grid-cols-12">
                                <div className="space-y-3 text-sm text-slate-700 lg:col-span-7">
                                  <div>
                                    <span className="font-semibold text-slate-900">Expected: </span>
                                    {item.test.expected}
                                  </div>
                                  <div>
                                    <span className="font-semibold text-slate-900">Actual: </span>
                                    {item.verdict.reason}
                                  </div>
                                  <div
                                    ref={(el) => {
                                      reproStepRefs.current[idx] = el;
                                    }}
                                    className={`rounded-lg border p-3 transition-colors duration-200 ${
                                      isHighlighted
                                        ? "border-blue-400 bg-blue-50/75 ring-2 ring-blue-500/40"
                                        : "border-slate-100 bg-slate-50/60"
                                    }`}
                                  >
                                    <div className="mb-1.5 text-xs font-semibold text-slate-500">
                                      Steps to Reproduce
                                    </div>
                                    <ol className="list-decimal space-y-1 pl-5 font-mono text-xs text-slate-700">
                                      {item.test.steps.map((step, sIdx) => (
                                        <li key={sIdx}>
                                          {step.action}{" "}
                                          {step.selector ? (
                                            <span className="text-blue-700">{step.selector}</span>
                                          ) : null}{" "}
                                          {step.value !== undefined ? (
                                            <span className="text-slate-900">
                                              = &quot;{step.value}&quot;
                                            </span>
                                          ) : null}
                                        </li>
                                      ))}
                                    </ol>
                                  </div>
                                </div>

                                {shotSrc && (
                                  <div className="lg:col-span-5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setLightboxShot({ src: shotSrc, title: item.test.name })
                                      }
                                      className="group relative block w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-left"
                                    >
                                      <img
                                        src={shotSrc}
                                        alt={`Screenshot for ${item.test.name}`}
                                        className="max-h-56 w-full object-cover object-top"
                                      />
                                      <span className="flex items-center justify-between border-t border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 group-hover:text-slate-900">
                                        <span>Captured page screenshot</span>
                                        <Maximize2 className="h-3.5 w-3.5" />
                                      </span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Filterable Test Results Table */}
                  <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                        {(
                          [
                            { id: "all", label: `All (${currentReport.tests.length})` },
                            { id: "fail", label: `Failed (${currentReport.summary.failed})` },
                            { id: "pass", label: `Passed (${currentReport.summary.passed})` },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setVerdictFilter(opt.id)}
                            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              verdictFilter === opt.id
                                ? "bg-white text-slate-900 shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="relative w-full sm:w-64">
                        <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                        <input
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Filter test cases..."
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5">Test Case</th>
                            <th className="px-4 py-2.5">Verdict</th>
                            <th className="px-4 py-2.5">Severity</th>
                            <th className="px-4 py-2.5">Judge Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {filteredTests.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-6 text-center text-sm text-slate-500">
                                No matching test cases.
                              </td>
                            </tr>
                          ) : (
                            filteredTests.map((item, idx) => {
                              const isFail = item.verdict.verdict === "fail";
                              const failedIdx = isFail ? failedTests.indexOf(item) : -1;
                              return (
                                <tr
                                  key={idx}
                                  onClick={failedIdx >= 0 ? () => focusBugSteps(failedIdx) : undefined}
                                  className={`align-top transition-colors ${
                                    failedIdx >= 0
                                      ? "cursor-pointer hover:bg-blue-50/50"
                                      : "hover:bg-slate-50/70"
                                  }`}
                                >
                                  <td className="px-4 py-3 font-medium text-slate-900">
                                    {item.test.name}
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    {isFail ? (
                                      <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                                        <XCircle className="h-4 w-4" /> Fail
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
                                        <CheckCircle2 className="h-4 w-4" /> Pass
                                      </span>
                                    )}
                                  </td>
                                  <td
                                    className={`px-4 py-3 text-xs font-semibold uppercase ${
                                      isFail ? severityTextClass(item.verdict.severity) : "text-slate-400"
                                    }`}
                                  >
                                    {isFail ? item.verdict.severity : "—"}
                                  </td>
                                  <td className="px-4 py-3 text-slate-600">{item.verdict.reason}</td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}
            </div>
          )}

          {activeTab === "explore" && (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h2 className="text-base font-bold text-slate-900">
                  Autonomous Exploration Trace
                </h2>
                <p className="text-xs text-slate-500">
                  Step-by-step actions chosen by the agent while mapping interactive controls.
                </p>
              </div>
              {!currentReport || currentReport.explore_log.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">
                  Run the QA agent to record exploration steps.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Step</th>
                        <th className="px-4 py-2.5">Action</th>
                        <th className="px-4 py-2.5">Target / Value</th>
                        <th className="px-4 py-2.5">Agent Reasoning</th>
                        <th className="px-4 py-2.5 text-right">Elements</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {currentReport.explore_log.map((step) => (
                        <tr key={step.step} className="align-top hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500">
                            {step.step}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                            {step.action}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            {step.selector || "—"}{" "}
                            {step.value !== undefined ? `= "${step.value}"` : ""}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {step.error ? (
                              <span className="text-red-700">Error: {step.error}</span>
                            ) : (
                              step.reason || "—"
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-600">
                            {step.elements_count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === "eval" && (
            <div className="space-y-6">
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Planted Bugs Benchmark
                    </h2>
                    <p className="text-xs text-slate-500">
                      Scores failed test verdicts against ground-truth keywords in eval/bugs.json.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRunEval(1)}
                    disabled={isRunning || isEvaluating}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Quick 1x Eval
                  </button>
                </div>

                {evalResults ? (
                  <div className="mt-5 space-y-5">
                    <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                      <div className="p-4">
                        <div className="text-xs text-slate-500">Average Caught</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
                          {evalResults.average_caught} / {evalResults.total_planted}
                        </div>
                      </div>
                      <div className="p-4">
                        <div className="text-xs text-slate-500">Avg False Positives</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                          {evalResults.average_false_positives}
                        </div>
                      </div>
                      <div className="p-4">
                        <div className="text-xs text-slate-500">Runs Completed</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                          {evalResults.runs_count}
                        </div>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                      {evalResults.runs.map((r) => (
                        <div
                          key={r.run_index}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                        >
                          <div className="tabular-nums">
                            <span className="font-semibold text-slate-900">Run {r.run_index}</span>
                            <span className="mx-2 text-slate-300">·</span>
                            <span className="font-mono font-semibold text-blue-700">
                              Caught {r.caught_count}/{r.total_planted}
                            </span>
                            <span className="mx-2 text-slate-300">·</span>
                            <span className="text-slate-600">
                              IDs: {r.caught_ids.join(", ") || "none"}
                            </span>
                            <span className="mx-2 text-slate-300">·</span>
                            <span className="text-slate-600">
                              {r.false_positives} false positives
                            </span>
                          </div>
                          <a
                            href={`/${r.report_html_path}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap"
                          >
                            View HTML Report
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-slate-500">
                    No evaluation benchmark results saved yet. Run &quot;Run 3x Eval&quot; or &quot;Quick 1x Eval&quot; to measure detection accuracy.
                  </p>
                )}
              </section>

              {evalBugs.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="mb-3 text-sm font-bold text-slate-900">
                    Answer Key Bugs ({evalBugs.length})
                  </h3>
                  <div className="divide-y divide-slate-100">
                    {evalBugs.map((b) => (
                      <div key={b.id} className="flex items-baseline gap-3 py-2 text-sm">
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-400">
                          0{b.id}
                        </span>
                        <span className="text-slate-800">{b.name}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === "target" && (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Target App Preview (TaskBox)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Valid login: admin / 1234 · Served locally at /target-app/index.html
                  </p>
                </div>
                <a
                  href="/target-app/index.html"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap"
                >
                  Open standalone <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              <iframe
                title="TaskBox Target App"
                src="/target-app/index.html"
                className="h-[540px] w-full border-0 bg-slate-100"
              />
            </section>
          )}
        </main>
      </div>

      {/* Screenshot Lightbox Modal */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          onClick={() => setLightboxShot(null)}
        >
          <div
            className="max-h-[90vh] max-w-4xl overflow-hidden rounded-xl border border-slate-200 bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <span className="text-sm font-semibold text-slate-900">{lightboxShot.title}</span>
              <button
                type="button"
                onClick={() => setLightboxShot(null)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close screenshot preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[80vh] overflow-auto bg-slate-100 p-4">
              <img
                src={lightboxShot.src}
                alt={lightboxShot.title}
                className="mx-auto max-w-full rounded border border-slate-200"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
