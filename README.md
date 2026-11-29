# AI QA Engineer

An AI agent that tests web apps like a human QA engineer: explores, writes tests, runs them in a
real browser, and reports bugs with screenshots.

## Quick start
```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
playwright install chromium
cp .env.example .env        # then add your API key
```

## Run
```bash
python -m http.server 8000 --directory target_app   # terminal 1: the buggy app
python main.py http://localhost:8000                # terminal 2: run the agent (CLI)
streamlit run app.py                                # optional UI
python eval/run_eval.py                             # score vs planted bugs
```

## Structure
See `docs/ARCHITECTURE.md`. Build order is in `PLAN.md`.



## Project Structure

```text
ai-qa-engineer/
├── server.ts                          # Express API server (SSE run/eval streams + static hosting)
├── index.html                         # Vite SPA entry point
├── package.json                       # Dependencies and dev/build/start scripts
├── tsconfig.json                      # TypeScript compiler configuration
├── vite.config.ts                     # Vite + React + Tailwind configuration
├── .env.example                       # Environment variables template (Groq / Gemini / Anthropic)
│
├── src/
│   ├── main.tsx                       # React application mount
│   ├── App.tsx                        # QA dashboard UI (Bug Report, Exploration, Eval, Target App)
│   ├── index.css                      # Global Tailwind styles and frosted-glass theme
│   └── agent/
│       ├── llm.ts                     # Unified JSON LLM client (Gemini + Groq fallback + retry)
│       ├── browser.ts                 # Headless Chromium launcher (playwright-core)
│       ├── pageReader.ts              # DOM inspector (interactive elements, text, layout overflow)
│       ├── agentLoop.ts               # Autonomous exploration loop (observe → decide → act)
│       ├── planner.ts                 # Adversarial test-case generator (up to 12 tests)
│       ├── executor.ts                # Whitelisted Playwright runner + console error/screenshot capture
│       ├── judge.ts                   # Grounded pass/fail & severity evaluator
│       ├── reporter.ts                # Self-contained HTML bug report generator
│       ├── runner.ts                  # End-to-end QA pipeline orchestrator
│       ├── evalRunner.ts              # Quantitative benchmark runner against planted-bug answer key
│       ├── evalCli.ts                 # CLI entry point for benchmark runs
│       └── types.ts                   # Shared TypeScript interfaces
│
├── public/
│   └── target-app/                    # Static built-in buggy demo apps (served at /target-app/*)
│       ├── index.html                 # TaskBox — 10-bug todo demo app
│       ├── notes-demo.html            # QuickNotes — 10-bug notes demo app
│       └── BUGS_SPEC.md               # Ground-truth specification of planted bugs
│
├── eval/
│   ├── bugs.json                      # 10-bug keyword answer key for recall & false-positive scoring
│   └── results.json                   # Saved 3-run benchmark summary (generated at runtime)
│
├── reports/                           # Generated QA outputs (created at runtime)
│   ├── run_<timestamp>.json           # Structured step logs, test results, and verdicts
│   ├── report_<timestamp>.html        # Standalone HTML bug report with embedded screenshots
│   └── screenshots/                   # Full-page Playwright PNG screenshots
│
└── docs/
    ├── ARCHITECTURE.md                # System pipeline and component overview
    ├── DEMO_SCRIPT.md                 # 3-minute hackathon pitch & judge checklist
    └── DEMO_AND_BUGGY_APP_GUIDE.md    # Guide for testing demos & building custom buggy apps
