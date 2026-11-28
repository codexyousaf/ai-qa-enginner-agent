# PLAN: 2-day build (follow in order)

Rule: get a crude END-TO-END version working by the end of Day 1. Polish on Day 2.

---
## DAY 1

### Block 1: Target app (about 1.5h)
Build `target_app/index.html` (single file, HTML + CSS + JS): login form + todo list.
Plant the bugs listed in `target_app/BUGS_SPEC.md` (exactly those, no extras).
Valid login: user `admin`, password `1234`.
Elements need stable ids: `#username`, `#password`, `#login-btn`, `#todo-input`, `#add-btn`,
`#todo-list`, `#counter`, `#error`.
**Done when:** opens in a browser, login works, todos can be added/deleted, all bugs reproducible by hand.

### Block 2: Playwright basics (about 1.5h)
Write `agent/hello_playwright.py`: open the app, log in with an EMPTY password, screenshot to
`reports/screenshots/hello.png`.
**Done when:** the script runs headed (visible browser) and saves the screenshot.

### Block 3: Page reader (about 2h)
Implement `agent/page_reader.py::read_page(page)`: return a compact JSON-serializable list of
interactive elements (inputs, buttons, links) with `selector`, `tag`, `type`, `text`, `placeholder`,
plus the visible page text (truncated to ~1500 chars). Keep it small so the LLM prompt is cheap.
**Done when:** printing `read_page` on the target app shows all inputs and buttons with usable selectors.

### Block 4: LLM test generation + executor (about 2.5h)
- `agent/llm.py::ask_json(system, user)`: calls the LLM, returns parsed JSON (strip code fences, retry once on bad JSON).
- `agent/planner.py::generate_tests(elements)`: returns a list of test cases:
  `{"name": str, "steps": [{"action","selector","value"}], "expected": str}`
- `agent/executor.py::run_test(page, test)`: executes steps, screenshots after the last step, returns a result dict.
**Day 1 checkpoint (`python main.py <url>`):** URL in -> tests generated -> tests run -> screenshots saved.

---
## DAY 2

### Block 5: Agent loop + judge (about 2h)
- `agent/judge.py::judge(test, before_state, after_state, screenshot_path)`:
  LLM returns `{"verdict": "pass"|"fail", "reason": str, "severity": "low"|"medium"|"high"}`.
- `agent/agent_loop.py::explore(page, max_steps=15)`: loop observe -> LLM picks next action -> execute -> observe.
  Stop at `max_steps` or when the LLM says `done`. Log every step.
- `main.py` runs: explore -> generate tests -> run tests -> judge -> report.

### Block 6: Reporter (about 1.5h)
`agent/reporter.py::build_report(run)`: write a single `reports/report_<timestamp>.html` with, per bug:
title, steps to reproduce, expected vs actual, severity, embedded screenshot (base64 so it is self-contained).

### Block 7: Evaluation (about 1.5h)
`eval/run_eval.py`: run the agent against the target app, compare found bugs with `eval/bugs.json`
(match by keyword list), print and save "caught X/N planted bugs", plus false positives.
Run 3 times and report the average (LLMs are non-deterministic).

### Block 8: Demo polish (about 2h)
- `app.py` (Streamlit): URL box, Run button, live step log, final report + eval score.
- Follow `docs/DEMO_SCRIPT.md`. Record a backup video.
