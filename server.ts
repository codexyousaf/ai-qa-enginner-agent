import "dotenv/config";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import express, { type Request, type Response } from "express";
import { chromium } from "playwright-core";
import { findChromiumExecutable } from "./src/agent/browser.ts";
import { loadLatestEvalResults, loadPlantedBugs, runEvalBenchmark } from "./src/agent/evalRunner.ts";
import { runQaSession } from "./src/agent/runner.ts";
import type { ProgressEvent, RunReport } from "./src/agent/types.ts";

const execFileAsync = promisify(execFile);
let chromiumReadyPromise: Promise<void> | null = null;

async function ensureChromiumInstalled(): Promise<void> {
  if (!chromiumReadyPromise) {
    chromiumReadyPromise = (async () => {
      const candidate = findChromiumExecutable();
      let defaultExecPath: string | undefined;
      try {
        defaultExecPath = chromium.executablePath();
      } catch {
        defaultExecPath = undefined;
      }

      const hasBrowser =
        Boolean(candidate && fs.existsSync(candidate)) ||
        Boolean(defaultExecPath && fs.existsSync(defaultExecPath));

      if (hasBrowser) {
        return;
      }

      console.log("[Playwright] Chromium executable not found. Running: npx playwright install chromium");
      await execFileAsync("npx", ["playwright", "install", "chromium"]);
      console.log("[Playwright] Chromium installation complete.");
    })().catch((err) => {
      chromiumReadyPromise = null;
      throw err;
    });
  }
  return chromiumReadyPromise;
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

function sendSse(res: Response, event: ProgressEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use((req: Request, res: Response, next) => {
    res.setHeader("Access-Control-Allow-Origin", process.env.ALLOWED_ORIGIN?.trim() || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  });

  // Serve the built-in buggy target apps (TaskBox & QuickNotes) from public/target-app
  app.use("/target-app", express.static(path.resolve("public/target-app")));

  // Serve generated HTML reports & screenshots
  fs.mkdirSync(path.resolve("reports/screenshots"), { recursive: true });
  app.use("/reports", express.static(path.resolve("reports")));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get("/api/runs", (_req: Request, res: Response) => {
    const reportsDir = path.resolve("reports");
    if (!fs.existsSync(reportsDir)) {
      return res.json([]);
    }
    const files = fs
      .readdirSync(reportsDir)
      .filter((f) => f.startsWith("run_") && f.endsWith(".json"))
      .sort()
      .reverse()
      .slice(0, 20);

    const runs: Array<Partial<RunReport>> = [];
    for (const file of files) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(path.join(reportsDir, file), "utf-8")
        ) as RunReport;
        runs.push(parsed);
      } catch {
        // Ignore malformed log files
      }
    }
    res.json(runs);
  });

  app.delete("/api/runs", (_req: Request, res: Response) => {
    const reportsDir = path.resolve("reports");
    if (fs.existsSync(reportsDir)) {
      for (const file of fs.readdirSync(reportsDir)) {
        if ((file.startsWith("run_") && file.endsWith(".json")) || (file.startsWith("report_") && file.endsWith(".html"))) {
          fs.rmSync(path.join(reportsDir, file), { force: true });
        }
      }
      const shotsDir = path.join(reportsDir, "screenshots");
      if (fs.existsSync(shotsDir)) {
        for (const shot of fs.readdirSync(shotsDir)) {
          if (shot.endsWith(".png")) {
            fs.rmSync(path.join(shotsDir, shot), { force: true });
          }
        }
      }
    }
    res.json({ ok: true });
  });

  app.post("/api/run", async (req: Request, res: Response) => {
    const targetUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    const iterations = Math.min(10, Math.max(1, Math.floor(Number(req.body?.iterations) || 1)));
    const maxSteps = Math.min(30, Math.max(1, Math.floor(Number(req.body?.maxSteps) || 10)));
    const bugFocus =
      typeof req.body?.bugFocus === "string" ? req.body.bugFocus.trim().slice(0, 500) : "";
    if (!targetUrl) {
      return res.status(400).json({ error: "A valid target URL is required." });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    try {
      await ensureChromiumInstalled();
      for (let iter = 1; iter <= iterations; iter++) {
        if (iterations > 1) {
          sendSse(res, {
            type: "status",
            message: `Starting iteration ${iter}/${iterations}...`,
            data: { iteration: iter, totalIterations: iterations },
          });
        }

        await runQaSession(targetUrl, {
          maxExploreSteps: maxSteps,
          maxTests: 5,
          bugFocus: bugFocus || undefined,
          onProgress: (ev) => {
            if (iterations > 1 && ev.type !== "complete") {
              sendSse(res, {
                ...ev,
                message: `[Run ${iter}/${iterations}] ${ev.message}`,
              });
            } else {
              sendSse(res, ev);
            }
          },
        });
      }
    } catch (err) {
      sendSse(res, {
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      res.end();
    }
  });

  app.get("/api/eval/latest", (_req: Request, res: Response) => {
    res.json({
      bugs: loadPlantedBugs(),
      latest: loadLatestEvalResults(),
    });
  });

  app.post("/api/eval", async (req: Request, res: Response) => {
    const targetUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    const runsCount = Math.min(3, Math.max(1, Number(req.body?.runs) || 3));
    if (!targetUrl) {
      return res.status(400).json({ error: "A valid target URL is required." });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    try {
      await ensureChromiumInstalled();
      await runEvalBenchmark(targetUrl, runsCount, (ev) => sendSse(res, ev));
    } catch (err) {
      sendSse(res, {
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      res.end();
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve("dist");
    app.use(express.static(distDir));
    app.use((req: Request, res: Response) => {
      if (req.path.startsWith("/api/")) {
        return res.status(404).json({ error: `API route not found: ${req.path}` });
      }
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`AI QA Engineer server listening on http://${HOST}:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
