# AGENTS.md: rules for the coding agent (Antigravity)

## Project
"AI QA Engineer": an agent that takes a web app URL, explores it in a real browser (Playwright),
generates and runs test cases, judges results with an LLM, and outputs an HTML bug report with
screenshots. Built for a 2-DAY AI HACKATHON. Speed and a working demo beat perfection.

## How to work
1. Read `PLAN.md` first. Work block by block, IN ORDER. Do not jump ahead.
2. After each block, run the block's "Done when" check and tell me the result before moving on.
3. Keep every file small and readable. The owner (Usf, a CS student) must understand all of it.
   Add short comments explaining WHY, not just what.
4. Prefer the simplest thing that works. No extra frameworks, no databases, no Docker.
5. Never hardcode API keys. Read them from `.env` (see `.env.example`).
6. If something fails twice, stop and ask instead of rewriting everything.
7. Never edit `eval/bugs.json` or `target_app/BUGS_SPEC.md` except when asked. They are the answer key.
   The agent under test must NEVER read them.

## Stack (fixed)
Python 3.11+, Playwright (sync API), Anthropic SDK for the LLM (model name in env `MODEL_NAME`),
Streamlit for the UI. Target app is plain HTML + JS, no backend.

## Conventions
- All LLM calls go through `agent/llm.py` (`ask_json`). LLM must return JSON only; parse defensively.
- Allowed executor actions: `goto`, `fill`, `click`, `press`, `wait`, `screenshot`. Nothing else.
- Screenshots go in `reports/screenshots/`. Reports go in `reports/`.
- Every run writes a `reports/run_<timestamp>.json` log of steps, results, verdicts.

## Cut list (if time runs out, drop in this order)
Streamlit UI -> severity ratings -> fancy report styling. NEVER cut screenshots or the eval score.
