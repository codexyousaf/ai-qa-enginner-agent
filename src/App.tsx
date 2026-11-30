import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Trophy,
  X,
  XCircle,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  EvalBug,
  EvalResults,
  ProgressEvent,
  RunReport,
  TestedCase,
} from "./agent/types.ts";

type ActiveTab = "report" | "explore" | "eval" | "target";
type VerdictFilter = "all" | "fail" | "pass";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

function apiUrl(assetOrApiPath: string): string {
  const normalized = assetOrApiPath.startsWith("/") ? assetOrApiPath : `/${assetOrApiPath}`;
  return API_BASE ? `${API_BASE}${normalized}` : normalized;
}

function getTargetPresetUrl(fileName: string): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/target-app/${fileName}`;
  }
  return `http://127.0.0.1:3000/target-app/${fileName}`;
}

function getDefaultTargetUrl(): string {
  return getTargetPresetUrl("index.html");
}

function severityTextClass(severity: string): string {
  switch (severity) {
    case "high":
      return "text-[#E11D48]";
    case "medium":
      return "text-[#B45309]";
    default:
      return "text-[#1E4C80]";
  }
}

function severityDotClass(severity: string): string {
  switch (severity) {
    case "high":
      return "bg-[#E11D48]";
    case "medium":
      return "bg-[#B45309]";
    default:
      return "bg-[#1E4C80]";
  }
}

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
  title?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully by fallback UI
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: "" });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-[#FDA4AF] bg-[#FFF1F2]/95 p-6 text-[#9F1239] shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#E11D48]" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-[#881337]">
                {this.props.title ?? "Unable to render this view"}
              </h2>
              <p className="mt-1 break-words font-mono text-xs text-[#9F1239]">
                {this.state.errorMessage || "Unexpected rendering error."}
              </p>
              <button
                type="button"
                onClick={this.handleRecover}
                className="mt-3 rounded-lg border border-[#FDA4AF] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#881337] hover:bg-[#FFF5F7]"
              >
                Reset View
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function QaDashboard() {
  const [url, setUrl] = useState<string>(getDefaultTargetUrl);
  const [bugFocus, setBugFocus] = useState<string>("");
  const [iterations, setIterations] = useState<number>(1);
  const [stepLimit, setStepLimit] = useState<number>(10);
  const [activeIteration, setActiveIteration] = useState<number>(0);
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

  function handleExportJson() {
    if (!currentReport) return;
    const exportPayload = {
      ...currentReport,
      tests: currentReport.tests.map((entry) => ({
        ...entry,
        result: {
          ...entry.result,
          screenshot_base64: undefined,
        },
      })),
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: "application/json",
    });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `qa-report-${currentReport.id}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  }

  async function handleClearWorkspace() {
    if (isRunning || isEvaluating) return;
    setLogs([]);
    setErrorMsg(null);
    setCurrentReport(null);
    setPastRuns([]);
    setSearchQuery("");
    setVerdictFilter("all");
    setHighlightedBugIdx(null);
    setLightboxShot(null);

    try {
      await fetch(apiUrl("/api/runs"), { method: "DELETE" });
    } catch {
      // Non-fatal if server request fails
    }
  }

  async function loadInitialData() {
    try {
      const [runsRes, evalRes] = await Promise.all([
        fetch(apiUrl("/api/runs")),
        fetch(apiUrl("/api/eval/latest")),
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
    const resp = await fetch(apiUrl(endpoint), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      const errData = (await resp.json().catch(() => ({}))) as { error?: string };
      if (resp.status === 404) {
        throw new Error(
          errData.error ||
            "Backend API not found (404). Vercel static hosting does not run the Playwright Express server (server.ts) — deploy server.ts on a Node host (e.g. Cloud Run/Render/Railway) and set VITE_API_BASE_URL, or use the Shared App URL."
        );
      }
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
    const count = Math.min(10, Math.max(1, Math.floor(iterations) || 1));
    const maxSteps = Math.min(30, Math.max(1, Math.floor(stepLimit) || 10));
    const focus = bugFocus.trim();
    setIsRunning(true);
    setActiveIteration(1);
    setErrorMsg(null);
    setLogs([]);
    setActiveTab("report");

    try {
      await streamSseEndpoint(
        "/api/run",
        {
          url: url.trim(),
          iterations: count,
          maxSteps,
          ...(focus ? { bugFocus: focus } : {}),
        },
        (event) => {
          setLogs((prev) => [...prev, event]);
          if (
            event.type === "status" &&
            event.data &&
            typeof event.data === "object" &&
            "iteration" in event.data
          ) {
            const iterNum = Number((event.data as { iteration?: number }).iteration);
            if (iterNum > 0) setActiveIteration(iterNum);
          } else if (event.type === "error") {
            setErrorMsg(event.message);
          } else if (event.type === "complete" && event.data) {
            const report = event.data as RunReport;
            setCurrentReport(report);
            setPastRuns((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
          }
        }
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
      setActiveIteration(0);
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
    () =>
      currentReport?.tests?.filter(
        (t) => (t?.verdict?.verdict ?? "unjudged") === "fail"
      ) ?? [],
    [currentReport]
  );

  const completionStats = useMemo(() => {
    const total = currentReport?.summary?.total ?? 0;
    const completed = currentReport?.tests?.filter((t) => !t?.result?.error).length ?? 0;
    const percentage = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
    return { completed, total, percentage };
  }, [currentReport]);

  const filteredTests: TestedCase[] = useMemo(() => {
    const list = currentReport?.tests ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((item) => {
      const verdictStatus = item?.verdict?.verdict ?? "unjudged";
      if (verdictFilter !== "all" && verdictStatus !== verdictFilter) return false;
      if (!q) return true;
      return (
        (item?.test?.name ?? "").toLowerCase().includes(q) ||
        (item?.verdict?.reason ?? "").toLowerCase().includes(q)
      );
    });
  }, [currentReport, verdictFilter, searchQuery]);

  const durationTrendData = useMemo(() => {
    return pastRuns
      .slice(0, 10)
      .reverse()
      .map((run, idx) => ({
        index: idx + 1,
        label: new Date(run.started).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        durationSec: Number(((run.duration_ms || 0) / 1000).toFixed(2)),
        tests: run.summary?.total ?? 0,
        bugs: run.summary?.failed ?? 0,
      }));
  }, [pastRuns]);

  return (
    <div className="relative min-h-screen overflow-x-hidden text-[#081426]">
      {/* Atmospheric glacial-blue and coral-glow ambient backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            "radial-gradient(circle at 82% 24%, rgba(255, 94, 126, 0.24) 0%, rgba(11, 31, 58, 0.14) 26%, rgba(141, 187, 232, 0.35) 55%, rgba(237, 244, 252, 0.92) 100%)",
        }}
      />

      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/70 bg-[#EFF5FC]/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-6 px-4 sm:px-5">
          <span className="text-base font-semibold tracking-tight text-[#081426] whitespace-nowrap shrink-0">
            AI QA Engineer
          </span>

          <nav className="flex items-center gap-7 overflow-x-auto text-sm font-medium">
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
                    ? "border-[#FF5E7E] font-semibold text-[#081426]"
                    : "border-transparent text-[#355070] hover:text-[#081426]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            {currentReport?.report_html_path ? (
              <a
                href={apiUrl(currentReport.report_html_path)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#BDD6EE] bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#081426] transition-colors hover:bg-white whitespace-nowrap shrink-0"
              >
                Open HTML Report
                <ExternalLink className="h-3.5 w-3.5 text-[#355070]" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab("target")}
                className="rounded-lg border border-[#BDD6EE] bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#081426] transition-colors hover:bg-white whitespace-nowrap shrink-0"
              >
                Inspect Target App
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-col-reverse md:flex-row">
        {/* Left Workspace Sidebar: Live Agent Log & Run History */}
        <aside className="w-full border-t border-white/70 bg-white/60 backdrop-blur-md md:min-h-[calc(100vh-3.5rem)] md:w-72 md:shrink-0 md:border-t-0 md:border-r lg:w-80">
          <div className="border-b border-[#D6E6F5] p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wide text-[#355070]">
                Live Agent Log
              </h2>
              {(isRunning || isEvaluating) && (
                <span className="text-xs font-semibold text-[#FF5E7E]">Running</span>
              )}
            </div>
            <div className="h-48 overflow-y-auto rounded-xl border border-[#1E3B63] bg-[#081426] p-2.5 font-mono text-[11px] leading-relaxed text-[#E2EDF9] md:h-60">
              {logs.length === 0 ? (
                <p className="text-[#8AA8CA]">
                  Run the agent to watch exploration steps, test generation, and judge verdicts stream live.
                </p>
              ) : (
                logs.map((entry, idx) => (
                  <div key={idx} className="mb-1 break-words">
                    <span
                      className={
                        entry.type === "error"
                          ? "text-[#FF7A93]"
                          : entry.type === "complete"
                            ? "font-semibold text-[#6EE7B7]"
                            : entry.type === "test_result"
                              ? "text-[#FCD34D]"
                              : "text-[#93C5FD]"
                      }
                    >
                      {entry.type}
                    </span>
                    <span className="text-[#4F6D91]"> · </span>
                    <span>{entry.message}</span>
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </div>

          <div className="p-3">
            <h2 className="mb-2.5 text-xs font-semibold tracking-wide text-[#355070]">
              Recent Runs
            </h2>
            {pastRuns.length === 0 ? (
              <p className="text-xs text-[#4C688A]">No saved runs yet.</p>
            ) : (
              <div className="divide-y divide-[#DCEAF7] border-t border-b border-[#DCEAF7]">
                {pastRuns.slice(0, 15).map((run) => {
                  const selected = currentReport?.id === run.id;
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => {
                        setCurrentReport(run);
                        setActiveTab("report");
                      }}
                      className={`w-full px-2.5 py-2 text-left transition-colors ${
                        selected ? "bg-white/90" : "hover:bg-white/55"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#081426]">
                        <span className="truncate">{run.url}</span>
                        <span className="shrink-0 font-mono tabular-nums text-[#E11D48]">
                          {run.summary?.failed ?? 0} bugs
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#4C688A] tabular-nums">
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
        <main className="min-w-0 flex-1 p-3 sm:p-4">
          {/* Glacial Hero + Launch Command Strip */}
          <section className="relative mb-4 overflow-hidden rounded-2xl border border-white/80 bg-gradient-to-br from-[#F4F9FF]/95 via-[#E2EFFB]/90 to-[#B8D7F4]/85 p-4 shadow-sm backdrop-blur-md sm:p-5">
            {/* Fluted-glass + Midnight/Coral Sphere Motif (pure CSS, right side) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 hidden w-56 overflow-hidden lg:block xl:w-72"
            >
              {/* Luminous blue-to-coral orb */}
              <div
                className="absolute -right-12 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full xl:h-64 xl:w-64"
                style={{
                  background:
                    "radial-gradient(circle at 28% 36%, #FF6B86 0%, #3E6D9C 42%, #081426 78%, #DDEDFC 100%)",
                  boxShadow: "inset -18px -12px 36px rgba(255,255,255,0.65)",
                }}
              />
              {/* Vertical fluted glass refraction bars */}
              <div className="fluted-glass absolute inset-y-0 left-0 w-28 border-l border-white/50 xl:w-32" />
            </div>

            <div className="relative z-10 w-full">
              <h1 className="text-3xl leading-[1.08] tracking-tight text-[#081426] sm:text-4xl">
                <span className="font-light">Autonomous</span>{" "}
                <span className="italic font-semibold">QA Intelligence</span>
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#355070]">
                Explore web interfaces in a live browser, synthesize adversarial test cases, and capture reproducible bug evidence automatically.
              </p>

              <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-end">
                <div className="flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="target-url"
                      className="text-xs font-semibold text-[#233E5E]"
                    >
                      Target Application URL
                    </label>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-[#4C688A]">Try built-in demo:</span>
                      <button
                        type="button"
                        disabled={isRunning || isEvaluating}
                        onClick={() => setUrl(getTargetPresetUrl("index.html"))}
                        className="rounded border border-[#BDD6EE] bg-white/80 px-2 py-0.5 font-medium text-[#081426] hover:bg-white disabled:opacity-50"
                      >
                        TaskBox (5 bugs)
                      </button>
                      <button
                        type="button"
                        disabled={isRunning || isEvaluating}
                        onClick={() => setUrl(getTargetPresetUrl("notes-demo.html"))}
                        className="rounded border border-[#BDD6EE] bg-white/80 px-2 py-0.5 font-medium text-[#081426] hover:bg-white disabled:opacity-50"
                      >
                        QuickNotes (5 bugs)
                      </button>
                    </div>
                  </div>
                  <input
                    id="target-url"
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="http://127.0.0.1:3000/target-app/index.html"
                    className="w-full rounded-lg border border-[#BDD6EE] bg-white/90 px-3.5 py-2.5 text-sm text-[#081426] placeholder:text-[#6B86A6] focus:border-[#FF5E7E] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label
                      htmlFor="step-limit"
                      className="mb-1.5 block text-xs font-semibold text-[#233E5E] whitespace-nowrap"
                    >
                      Step Limit
                    </label>
                    <input
                      id="step-limit"
                      type="number"
                      min={1}
                      max={30}
                      value={stepLimit}
                      disabled={isRunning || isEvaluating}
                      onChange={(e) =>
                        setStepLimit(
                          Math.min(30, Math.max(1, Math.floor(Number(e.target.value) || 1)))
                        )
                      }
                      className="h-10 w-24 rounded-lg border border-[#BDD6EE] bg-white/90 px-3 font-mono text-sm tabular-nums text-[#081426] focus:border-[#FF5E7E] focus:bg-white focus:outline-none disabled:opacity-50"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="run-iterations"
                      className="mb-1.5 block text-xs font-semibold text-[#233E5E]"
                    >
                      Runs
                    </label>
                    <input
                      id="run-iterations"
                      type="number"
                      min={1}
                      max={10}
                      value={iterations}
                      disabled={isRunning || isEvaluating}
                      onChange={(e) =>
                        setIterations(
                          Math.min(10, Math.max(1, Math.floor(Number(e.target.value) || 1)))
                        )
                      }
                      className="h-10 w-20 rounded-lg border border-[#BDD6EE] bg-white/90 px-3 font-mono text-sm tabular-nums text-[#081426] focus:border-[#FF5E7E] focus:bg-white focus:outline-none disabled:opacity-50"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleRunAgent}
                    disabled={isRunning || isEvaluating}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#000000] px-5 text-right text-sm font-bold not-italic text-[#ce0000] no-underline shadow-[0_8px_20px_-6px_rgba(255,94,126,0.6)] transition-all disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isRunning ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    {isRunning
                      ? iterations > 1
                        ? `Running ${activeIteration}/${iterations}...`
                        : "Running QA..."
                      : iterations > 1
                        ? `Run QA Agent (${iterations}x)`
                        : "Run QA Agent"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRunEval(3)}
                    disabled={isRunning || isEvaluating}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#BDD6EE] bg-white/90 px-4 text-sm font-semibold text-[#081426] transition-all duration-150 hover:bg-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isEvaluating ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trophy className="h-4 w-4 text-[#FF5E7E]" />
                    )}
                    {isEvaluating ? "Evaluating..." : "Run 3x Eval"}
                  </button>

                  <button
                    type="button"
                    onClick={handleClearWorkspace}
                    disabled={
                      isRunning ||
                      isEvaluating ||
                      (logs.length === 0 && !currentReport && pastRuns.length === 0 && !errorMsg)
                    }
                    title="Clear logs, active report, and saved run history"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#BDD6EE] bg-white/90 px-3.5 text-sm font-semibold text-[#355070] transition-all duration-150 hover:border-[#FDA4AF] hover:bg-[#FFF1F2] hover:text-[#E11D48] active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                    Clear
                  </button>
                </div>
              </div>

              <div className="mt-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="bug-focus"
                    className="text-xs font-semibold text-[#233E5E]"
                  >
                    Bugs to Look For <span className="font-normal text-[#4C688A]">(Optional)</span>
                  </label>
                  <span className="text-[11px] text-[#4C688A]">
                    Leave blank for an automatic 5-bug scan, or specify particular bugs/flows to check
                  </span>
                </div>
                <input
                  id="bug-focus"
                  type="text"
                  maxLength={500}
                  value={bugFocus}
                  disabled={isRunning || isEvaluating}
                  onChange={(e) => setBugFocus(e.target.value)}
                  placeholder="Optional: e.g., empty password login, wrong item delete, counter mismatch, layout overflow..."
                  className="w-full rounded-lg border border-[#BDD6EE] bg-white/90 px-3.5 py-2 text-sm text-[#081426] placeholder:text-[#6B86A6] focus:border-[#FF5E7E] focus:bg-white focus:outline-none disabled:opacity-50"
                />
              </div>

              {errorMsg && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#FDA4AF] bg-[#FFF1F2]/95 px-3.5 py-2.5 text-sm text-[#9F1239]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          </section>

          {activeTab === "report" && (
            <div className="space-y-6">
              {!currentReport ? (
                <div className="rounded-2xl border border-white/80 bg-white/80 p-12 text-center backdrop-blur-md">
                  <h2 className="text-base font-semibold text-[#081426]">
                    No QA run selected
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-sm text-[#355070]">
                    Enter any web app URL above or test the built-in TaskBox app to generate tests, run Playwright, and inspect bug screenshots.
                  </p>
                  <button
                    type="button"
                    onClick={handleRunAgent}
                    disabled={isRunning || isEvaluating}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#FF5E7E] px-5 py-2 text-sm font-semibold text-white shadow-[0_8px_20px_-6px_rgba(255,94,126,0.55)] hover:bg-[#F04468] disabled:opacity-50"
                  >
                    <Play className="h-4 w-4" />
                    Run First QA Check
                  </button>
                </div>
              ) : (
                <ErrorBoundary
                  key={currentReport.id}
                  title="Could not render this QA run report"
                  onReset={() => setCurrentReport(null)}
                >
                  <>
                  {/* Run Summary Header & Export Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/80 px-5 py-3.5 backdrop-blur-md">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#081426]">
                        {currentReport.url}
                      </div>
                      <div className="text-xs text-[#355070] tabular-nums">
                        Run {currentReport.id} · {new Date(currentReport.started).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#BDD6EE] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#081426] transition-colors hover:bg-[#EFF6FD] whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5 text-[#355070]" />
                        Export JSON
                      </button>
                      {currentReport.report_html_path && (
                        <a
                          href={apiUrl(currentReport.report_html_path)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#BDD6EE] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#081426] transition-colors hover:bg-[#EFF6FD] whitespace-nowrap shrink-0"
                        >
                          Open HTML Report
                          <ExternalLink className="h-3.5 w-3.5 text-[#355070]" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Metrics Strip */}
                  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/80 bg-[#D6E6F5] shadow-xs sm:grid-cols-3 xl:grid-cols-6">
                    <div className="bg-white/85 p-4 backdrop-blur-sm">
                      <div className="text-xs font-medium text-[#355070]">Tests Executed</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#081426]">
                        {currentReport.summary.total}
                      </div>
                    </div>
                    <div className="bg-white/85 p-4 backdrop-blur-sm">
                      <div className="text-xs font-medium text-[#355070]">Bugs Found</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#E11D48]">
                        {currentReport.summary.failed}
                      </div>
                    </div>
                    <div className="bg-white/85 p-4 backdrop-blur-sm">
                      <div className="text-xs font-medium text-[#355070]">Passed</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#059669]">
                        {currentReport.summary.passed}
                      </div>
                    </div>
                    <div className="bg-white/85 p-4 backdrop-blur-sm">
                      <div className="text-xs font-medium text-[#355070]">Bug Density</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#B45309]">
                        {currentReport.summary.total > 0
                          ? (currentReport.summary.failed / currentReport.summary.total).toFixed(2)
                          : "0.00"}
                      </div>
                      <div className="mt-2.5">
                        <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-[#4C688A] tabular-nums">
                          <span>Completed</span>
                          <span className="font-mono text-[#081426]">
                            {completionStats.percentage}% ({completionStats.completed}/
                            {completionStats.total})
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label="Percentage of tests completed"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={completionStats.percentage}
                          className="h-1.5 w-full overflow-hidden rounded-full bg-[#DCEAF7]"
                        >
                          <div
                            className="h-full rounded-full bg-[#1E4C80] transition-all duration-300"
                            style={{ width: `${completionStats.percentage}%` }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="bg-white/85 p-4 backdrop-blur-sm">
                      <div className="text-xs font-medium text-[#355070]">Success Rate</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#047857]">
                        {currentReport.summary.total > 0
                          ? `${Math.round((currentReport.summary.passed / currentReport.summary.total) * 100)}%`
                          : "0%"}
                      </div>
                    </div>
                    <div className="bg-white/85 p-4 backdrop-blur-sm">
                      <div className="text-xs font-medium text-[#355070]">Duration</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#081426]">
                        {(currentReport.duration_ms / 1000).toFixed(1)}s
                      </div>
                    </div>
                  </div>

                  {/* Execution Time Trend (Last 10 Runs) */}
                  <section className="rounded-2xl border border-white/80 bg-white/80 p-5 backdrop-blur-md">
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-[#081426]">
                          Execution Time Trend
                        </h2>
                        <p className="text-xs text-[#355070]">
                          Total duration in seconds across the most recent {durationTrendData.length} run
                          {durationTrendData.length === 1 ? "" : "s"} (max 10)
                        </p>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-[#355070]">
                        Latest: {(currentReport.duration_ms / 1000).toFixed(2)}s
                      </span>
                    </div>

                    <div className="h-[220px] w-full">
                      <ResponsiveContainer width="100%" height={220}>
                        <LineChart
                          data={durationTrendData}
                          margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#D6E6F5" />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 11, fill: "#355070" }}
                            axisLine={{ stroke: "#BDD6EE" }}
                            tickLine={false}
                          />
                          <YAxis
                            unit="s"
                            tick={{ fontSize: 11, fill: "#355070" }}
                            axisLine={false}
                            tickLine={false}
                            width={44}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "rgba(255, 255, 255, 0.96)",
                              border: "1px solid #BDD6EE",
                              borderRadius: "10px",
                              fontSize: "12px",
                              color: "#081426",
                            }}
                            formatter={(value) => [`${Number(value ?? 0)}s`, "Duration"]}
                            labelFormatter={(label, payload) => {
                              const item = payload?.[0]?.payload as
                                | { tests?: number; bugs?: number }
                                | undefined;
                              return item
                                ? `${String(label)} · ${item.tests ?? 0} tests · ${item.bugs ?? 0} bugs`
                                : String(label);
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="durationSec"
                            name="Duration (s)"
                            stroke="#0B1F3A"
                            strokeWidth={2.25}
                            dot={{ r: 4, fill: "#FF5E7E", strokeWidth: 2, stroke: "#ffffff" }}
                            activeDot={{ r: 6, fill: "#FF5E7E", stroke: "#081426" }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  {/* Detected Bugs */}
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-[#081426]">
                        Detected Bugs ({failedTests.length})
                      </h2>
                      <span className="text-xs text-[#355070] tabular-nums">
                        {currentReport.summary.high} high · {currentReport.summary.medium} medium ·{" "}
                        {currentReport.summary.low} low
                      </span>
                    </div>

                    {/* Visual Severity Legend */}
                    <div
                      aria-label="Severity color legend"
                      className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-white/80 bg-white/75 px-4 py-2.5 text-xs backdrop-blur-md"
                    >
                      <span className="font-semibold text-[#355070]">Severity Legend:</span>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#E11D48]"
                          aria-hidden="true"
                        />
                        <span className="font-semibold uppercase text-[#E11D48]">High</span>
                        <span className="text-[#4C688A]">
                          Critical crash, security bypass, or data loss
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#B45309]"
                          aria-hidden="true"
                        />
                        <span className="font-semibold uppercase text-[#B45309]">Medium</span>
                        <span className="text-[#4C688A]">
                          Broken workflow, wrong logic, or state desync
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#1E4C80]"
                          aria-hidden="true"
                        />
                        <span className="font-semibold uppercase text-[#1E4C80]">Low</span>
                        <span className="text-[#4C688A]">
                          Minor UI, copy, or visual layout issue
                        </span>
                      </div>
                    </div>

                    {failedTests.length === 0 ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-4 text-sm text-emerald-800">
                        No bugs detected in this run.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Clickable Bug List */}
                        <div className="divide-y divide-[#DCEAF7] overflow-hidden rounded-2xl border border-white/80 bg-white/85 backdrop-blur-md">
                          {failedTests.map((item, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => focusBugSteps(idx)}
                              className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-[#EFF6FD] focus-visible:bg-[#EFF6FD] focus-visible:outline-none"
                            >
                              <div className="flex min-w-0 items-baseline gap-3">
                                <span className="font-mono text-xs font-semibold tabular-nums text-[#5B7899]">
                                  {String(idx + 1).padStart(2, "0")}
                                </span>
                                <span className="truncate text-sm font-medium text-[#081426]">
                                  {item.test.name}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-3 text-xs">
                                <span
                                  className={`inline-flex items-center gap-1.5 font-semibold uppercase ${severityTextClass(
                                    item.verdict?.severity ?? "low"
                                  )}`}
                                >
                                  <span
                                    className={`h-2 w-2 rounded-full ${severityDotClass(
                                      item.verdict?.severity ?? "low"
                                    )}`}
                                    aria-hidden="true"
                                  />
                                  {item.verdict?.severity ?? "low"}
                                </span>
                                <span className="text-[#BDD6EE]" aria-hidden="true">
                                  ·
                                </span>
                                <span className="font-semibold text-[#FF5E7E] whitespace-nowrap">
                                  Jump to steps
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>

                        {failedTests.map((item, idx) => {
                          const shotSrc = item.result?.screenshot_base64
                            ? `data:image/png;base64,${item.result.screenshot_base64}`
                            : item.result?.screenshot
                              ? apiUrl(item.result.screenshot)
                              : null;
                          const isHighlighted = highlightedBugIdx === idx;
                          const severity = item.verdict?.severity ?? "low";

                          return (
                            <article
                              key={idx}
                              className="rounded-2xl border border-white/80 bg-white/85 p-5 backdrop-blur-md"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h3 className="text-base font-bold text-[#081426]">
                                  {idx + 1}. {item.test?.name ?? "Unnamed test"}
                                </h3>
                                <div className="flex items-center gap-2 text-xs font-semibold">
                                  <span
                                    className={`inline-flex items-center gap-1.5 ${severityTextClass(
                                      severity
                                    )}`}
                                  >
                                    <span
                                      className={`h-2 w-2 rounded-full ${severityDotClass(
                                        severity
                                      )}`}
                                      aria-hidden="true"
                                    />
                                    {severity.toUpperCase()} SEVERITY
                                  </span>
                                  <span aria-hidden="true" className="text-[#BDD6EE]">
                                    ·
                                  </span>
                                  <span className="font-mono text-[#355070] tabular-nums">
                                    {item.test?.steps?.length ?? 0} steps
                                  </span>
                                </div>
                              </div>

                              <div className="mt-3 grid grid-cols-1 gap-6 lg:grid-cols-12">
                                <div className="space-y-3 text-sm text-[#233E5E] lg:col-span-7">
                                  <div>
                                    <span className="font-semibold text-[#081426]">Expected: </span>
                                    {item.test?.expected ?? "—"}
                                  </div>
                                  <div>
                                    <span className="font-semibold text-[#081426]">Actual: </span>
                                    {item.verdict?.reason ?? "No judge reason recorded."}
                                  </div>
                                  <div
                                    ref={(el) => {
                                      reproStepRefs.current[idx] = el;
                                    }}
                                    className={`rounded-xl border p-3.5 transition-colors duration-200 ${
                                      isHighlighted
                                        ? "border-[#FF5E7E] bg-[#FFF1F4] ring-2 ring-[#FF5E7E]/30"
                                        : "border-[#DCEAF7] bg-[#F4F9FF]/80"
                                    }`}
                                  >
                                    <div className="mb-1.5 text-xs font-semibold text-[#355070]">
                                      Steps to Reproduce
                                    </div>
                                    <ol className="list-decimal space-y-1 pl-5 font-mono text-xs text-[#1E3A5F]">
                                      {item.test.steps.map((step, sIdx) => (
                                        <li key={sIdx}>
                                          {step.action}{" "}
                                          {step.selector ? (
                                            <span className="text-[#1D4ED8]">{step.selector}</span>
                                          ) : null}{" "}
                                          {step.value !== undefined ? (
                                            <span className="text-[#081426]">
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
                                      className="group relative block w-full overflow-hidden rounded-xl border border-[#BDD6EE] bg-[#F4F9FF] text-left"
                                    >
                                      <img
                                        src={shotSrc}
                                        alt={`Screenshot for ${item.test.name}`}
                                        className="max-h-56 w-full object-cover object-top"
                                      />
                                      <span className="flex items-center justify-between border-t border-[#DCEAF7] bg-white/95 px-3 py-1.5 text-xs font-medium text-[#355070] group-hover:text-[#081426]">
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
                  <section className="overflow-hidden rounded-2xl border border-white/80 bg-white/85 backdrop-blur-md">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEAF7] px-4 py-3">
                      <div className="flex items-center gap-1 rounded-lg bg-[#E9F2FC] p-1">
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
                                ? "bg-white text-[#081426] shadow-xs"
                                : "text-[#355070] hover:text-[#081426]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="relative w-full sm:w-64">
                        <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#5B7899]" />
                        <input
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Filter test cases..."
                          className="w-full rounded-lg border border-[#BDD6EE] bg-white/90 py-1.5 pr-3 pl-8 text-xs text-[#081426] focus:border-[#FF5E7E] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-[#DCEAF7] bg-[#F4F9FF] text-xs font-semibold text-[#355070]">
                          <tr>
                            <th className="px-4 py-2.5">Test Case</th>
                            <th className="px-4 py-2.5">Verdict</th>
                            <th className="px-4 py-2.5">Severity</th>
                            <th className="px-4 py-2.5">Judge Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E4EFFA]">
                          {filteredTests.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-6 text-center text-sm text-[#4C688A]">
                                No matching test cases.
                              </td>
                            </tr>
                          ) : (
                            filteredTests.map((item, idx) => {
                              const verdictStatus: string = item?.verdict?.verdict ?? "unjudged";
                              const isFail = verdictStatus === "fail";
                              const isUnjudged = verdictStatus === "unjudged";
                              const severity = item?.verdict?.severity ?? "low";
                              const failedIdx = isFail ? failedTests.indexOf(item) : -1;
                              return (
                                <tr
                                  key={idx}
                                  onClick={failedIdx >= 0 ? () => focusBugSteps(failedIdx) : undefined}
                                  className={`align-top transition-colors ${
                                    failedIdx >= 0
                                      ? "cursor-pointer hover:bg-[#FFF1F4]/60"
                                      : "hover:bg-[#F4F9FF]/70"
                                  }`}
                                >
                                  <td className="px-4 py-3 font-medium text-[#081426]">
                                    {item.test?.name ?? "Unnamed test"}
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    {isFail ? (
                                      <span className="inline-flex items-center gap-1 font-semibold text-[#E11D48]">
                                        <XCircle className="h-4 w-4" /> Fail
                                      </span>
                                    ) : isUnjudged ? (
                                      <span className="inline-flex items-center gap-1 font-semibold text-[#B45309]">
                                        <AlertTriangle className="h-4 w-4" /> Unjudged
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 font-semibold text-[#059669]">
                                        <CheckCircle2 className="h-4 w-4" /> Pass
                                      </span>
                                    )}
                                  </td>
                                  <td
                                    className={`px-4 py-3 text-xs font-semibold uppercase ${
                                      isFail
                                        ? severityTextClass(severity)
                                        : "text-[#7A94B3]"
                                    }`}
                                  >
                                    {isFail ? severity : "—"}
                                  </td>
                                  <td className="px-4 py-3 text-[#355070]">
                                    {item?.verdict?.reason ?? (isUnjudged ? "Not judged." : "—")}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
                </ErrorBoundary>
              )}
            </div>
          )}

          {activeTab === "explore" && (
            <section className="overflow-hidden rounded-2xl border border-white/80 bg-white/85 backdrop-blur-md">
              <div className="border-b border-[#DCEAF7] px-5 py-3.5">
                <h2 className="text-base font-bold text-[#081426]">
                  Autonomous Exploration Trace
                </h2>
                <p className="text-xs text-[#355070]">
                  Step-by-step actions chosen by the agent while mapping interactive controls.
                </p>
              </div>
              {!currentReport || currentReport.explore_log.length === 0 ? (
                <p className="p-6 text-sm text-[#4C688A]">
                  Run the QA agent to record exploration steps.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#DCEAF7] bg-[#F4F9FF] text-xs font-semibold text-[#355070]">
                      <tr>
                        <th className="px-4 py-2.5">Step</th>
                        <th className="px-4 py-2.5">Action</th>
                        <th className="px-4 py-2.5">Target / Value</th>
                        <th className="px-4 py-2.5">Agent Reasoning</th>
                        <th className="px-4 py-2.5 text-right">Elements</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4EFFA]">
                      {currentReport.explore_log.map((step) => (
                        <tr key={step.step} className="align-top hover:bg-[#F4F9FF]/70">
                          <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#5B7899]">
                            {step.step}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-[#081426]">
                            {step.action}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[#1E3A5F]">
                            {step.selector || "—"}{" "}
                            {step.value !== undefined ? `= "${step.value}"` : ""}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#355070]">
                            {step.error ? (
                              <span className="text-[#E11D48]">Error: {step.error}</span>
                            ) : (
                              step.reason || "—"
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#355070]">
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
              <section className="rounded-2xl border border-white/80 bg-white/85 p-5 backdrop-blur-md">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#081426]">
                      Planted Bugs Benchmark
                    </h2>
                    <p className="text-xs text-[#355070]">
                      Scores failed test verdicts against ground-truth keywords in eval/bugs.json.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRunEval(1)}
                    disabled={isRunning || isEvaluating}
                    className="rounded-lg border border-[#BDD6EE] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#081426] hover:bg-[#F4F9FF] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Quick 1x Eval
                  </button>
                </div>

                {evalResults ? (
                  <div className="mt-5 space-y-5">
                    <div className="grid grid-cols-1 divide-y divide-[#DCEAF7] rounded-xl border border-[#DCEAF7] bg-white/90 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                      <div className="p-4">
                        <div className="text-xs text-[#355070]">Average Caught</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1E4C80]">
                          {evalResults.average_caught} / {evalResults.total_planted}
                        </div>
                      </div>
                      <div className="p-4">
                        <div className="text-xs text-[#355070]">Avg False Positives</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#081426]">
                          {evalResults.average_false_positives}
                        </div>
                      </div>
                      <div className="p-4">
                        <div className="text-xs text-[#355070]">Runs Completed</div>
                        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#081426]">
                          {evalResults.runs_count}
                        </div>
                      </div>
                    </div>

                    <div className="divide-y divide-[#DCEAF7] rounded-xl border border-[#DCEAF7] bg-white/90">
                      {evalResults.runs.map((r) => (
                        <div
                          key={r.run_index}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                        >
                          <div className="tabular-nums">
                            <span className="font-semibold text-[#081426]">Run {r.run_index}</span>
                            <span className="mx-2 text-[#BDD6EE]">·</span>
                            <span className="font-mono font-semibold text-[#1E4C80]">
                              Caught {r.caught_count}/{r.total_planted}
                            </span>
                            <span className="mx-2 text-[#BDD6EE]">·</span>
                            <span className="text-[#355070]">
                              IDs: {r.caught_ids.join(", ") || "none"}
                            </span>
                            <span className="mx-2 text-[#BDD6EE]">·</span>
                            <span className="text-[#355070]">
                              {r.false_positives} false positives
                            </span>
                          </div>
                          <a
                            href={apiUrl(r.report_html_path)}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-semibold text-[#FF5E7E] hover:underline whitespace-nowrap"
                          >
                            View HTML Report
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-[#4C688A]">
                    No evaluation benchmark results saved yet. Run &quot;Run 3x Eval&quot; or &quot;Quick 1x Eval&quot; to measure detection accuracy.
                  </p>
                )}
              </section>

              {evalBugs.length > 0 && (
                <section className="rounded-2xl border border-white/80 bg-white/85 p-5 backdrop-blur-md">
                  <h3 className="mb-3 text-sm font-bold text-[#081426]">
                    Answer Key Bugs ({evalBugs.length})
                  </h3>
                  <div className="divide-y divide-[#E4EFFA]">
                    {evalBugs.map((b) => (
                      <div key={b.id} className="flex items-baseline gap-3 py-2 text-sm">
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#5B7899]">
                          {String(b.id).padStart(2, "0")}
                        </span>
                        <span className="text-[#1E3A5F]">{b.name}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === "target" && (() => {
            const trimmedUrl = url.trim();
            const isValidPreviewUrl =
              trimmedUrl.startsWith("http://") ||
              trimmedUrl.startsWith("https://") ||
              trimmedUrl.startsWith("/");
            const targetPreviewUrl = isValidPreviewUrl ? trimmedUrl : "/target-app/index.html";
            const isBuiltInTaskBox = targetPreviewUrl.includes("/target-app/index.html");
            const isBuiltInNotes = targetPreviewUrl.includes("/target-app/notes-demo.html");
            const isBuiltInDemo = isBuiltInTaskBox || isBuiltInNotes;

            return (
              <section className="overflow-hidden rounded-2xl border border-white/80 bg-white/85 backdrop-blur-md">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEAF7] px-5 py-3.5">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-[#081426]">
                      {isBuiltInTaskBox
                        ? "Target App Preview (TaskBox Demo)"
                        : isBuiltInNotes
                          ? "Target App Preview (QuickNotes Demo)"
                          : "Target App Preview"}
                    </h2>
                    <p className="truncate text-xs text-[#355070]">
                      {isBuiltInDemo
                        ? `Valid login: admin / 1234 · ${targetPreviewUrl}`
                        : targetPreviewUrl}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isBuiltInTaskBox && (
                      <button
                        type="button"
                        onClick={() => setUrl(getTargetPresetUrl("index.html"))}
                        className="rounded-lg border border-[#BDD6EE] bg-white px-3 py-1 text-xs font-semibold text-[#081426] hover:bg-[#F4F9FF] whitespace-nowrap"
                      >
                        TaskBox Demo
                      </button>
                    )}
                    {!isBuiltInNotes && (
                      <button
                        type="button"
                        onClick={() => setUrl(getTargetPresetUrl("notes-demo.html"))}
                        className="rounded-lg border border-[#BDD6EE] bg-white px-3 py-1 text-xs font-semibold text-[#081426] hover:bg-[#F4F9FF] whitespace-nowrap"
                      >
                        QuickNotes Demo
                      </button>
                    )}
                    <a
                      href={targetPreviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 pl-1 text-xs font-semibold text-[#FF5E7E] hover:underline whitespace-nowrap"
                    >
                      Open standalone <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
                {!isBuiltInDemo && (
                  <div className="border-b border-[#DCEAF7] bg-[#F4F9FF] px-5 py-2 text-[11px] text-[#355070]">
                    Some external sites block embedded iframes via <span className="font-mono">X-Frame-Options</span> or CSP. If blank, use &quot;Open standalone&quot; — the Playwright agent still runs against the live site normally.
                  </div>
                )}
                <iframe
                  key={targetPreviewUrl}
                  title="Target App Preview"
                  src={targetPreviewUrl}
                  className="h-[540px] w-full border-0 bg-slate-100"
                />
              </section>
            );
          })()}
        </main>
      </div>

      {/* Screenshot Lightbox Modal */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#081426]/80 p-4 backdrop-blur-xs"
          onClick={() => setLightboxShot(null)}
        >
          <div
            className="max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-white/60 bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#DCEAF7] px-4 py-3">
              <span className="text-sm font-semibold text-[#081426]">{lightboxShot.title}</span>
              <button
                type="button"
                onClick={() => setLightboxShot(null)}
                className="rounded-md p-1 text-[#355070] hover:bg-[#EFF6FD] hover:text-[#081426]"
                aria-label="Close screenshot preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[80vh] overflow-auto bg-[#F4F9FF] p-4">
              <img
                src={lightboxShot.src}
                alt={lightboxShot.title}
                className="mx-auto max-w-full rounded-lg border border-[#BDD6EE]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary title="AI QA Engineer encountered a display error">
      <QaDashboard />
    </ErrorBoundary>
  );
}
