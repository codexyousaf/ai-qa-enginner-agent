# Hackathon Demo & Judge Walkthrough Guide

## Before You Share With Judges (Pre-Flight Checklist)
1. **Configure an API Key in Settings → Secrets** so judges can run live tests immediately without setup:
   - Recommended free/fast option: `GROQ_API_KEY` (defaults to `llama-3.3-70b-versatile`)
   - Or `GEMINI_API_KEY` (defaults to `gemini-4-hydrogen`; if both keys are set, the agent automatically falls back to Groq on `503`/`429` spikes)
2. **Verify the Built-In Demo Apps** work right away:
   - `TaskBox (10 bugs)` — default target (`/target-app/index.html`, login `admin` / `1234`)
   - `QuickNotes (10 bugs)` — 1-click preset button (`/target-app/notes-demo.html`, login `admin` / `1234`)
3. **Run 1–2 Live Passes Before Presenting** so the **Recent Runs** sidebar and **Execution Time Trend** chart already show real baseline data when judges open the dashboard.
4. **Share the App Link**: Give judges the Shared App URL (`https://ais-pre-jscoz47ij4wskt5u3mtyri-910268485490.asia-east1.run.app`).

---

## 3-Minute Live Pitch Script

### 1. Hook & Problem (20s)
"Small teams ship web apps fast, and manual QA gets skipped—leaving broken auth, wrong deletions, XSS rendering, and silent console errors in production."

### 2. Solution (20s)
"**AI QA Engineer** takes any web app URL, autonomously explores its screens in a real headless Chromium browser, writes up to 12 adversarial Playwright tests, executes them, and produces a reproducible bug report with screenshots and severity ratings."

### 3. Live Agent Run (60s)
1. Show **Target App** tab briefly so judges see the live web app under test (or let a judge pick **QuickNotes (10 bugs)** or paste their own URL).
2. Click **Run QA Agent** (set **Step Limit** e.g. `10–12` and **Runs** `1`).
3. Point to the **Live Agent Log** streaming real Playwright exploration steps (`explore`), generated tests (`tests_planned`), and judge verdicts (`test_result`).

### 4. Inspect the Bug Report (45s)
1. Walk through the top **Metrics Strip**: `Tests Executed`, `Bugs Found`, `Passed`, `Bug Density` (+ completion progress bar), `Success Rate`, and `Duration`.
2. Point out the **Severity Legend** (`HIGH`, `MEDIUM`, `LOW`) and click a bug in the list to jump directly to its highlighted **Steps to Reproduce** and captured full-page screenshot.
3. Show **Export JSON** and **Open HTML Report** (a single self-contained file anyone can share offline).

### 5. Quantitative Eval Benchmark (25s)
1. Switch to **Eval Benchmark** (or click **Run 3x Eval**).
2. Explain: "We benchmarked the agent against an unseen answer key of 10 planted bugs across 3 independent runs—measuring both average recall and false positives, without the agent ever seeing the answer key."

### 6. Architecture Close (10s)
"Built with TypeScript, Express, React, Playwright, and LLM JSON reasoning (Gemini + Groq free-tier fallback)—ready for judges to test right now with any URL."
