# Architecture

```
URL -> page_reader -> planner (LLM) -> executor (Playwright) -> judge (LLM) -> reporter (HTML)
          ^                                   |
          +---- agent_loop: observe -> decide -> act -> observe ----+
```

| File | Responsibility |
|---|---|
| `agent/llm.py` | One function `ask_json`. All LLM access goes through here. |
| `agent/page_reader.py` | Turn a live page into a small JSON the LLM can read. |
| `agent/planner.py` | LLM turns page JSON into test cases. |
| `agent/executor.py` | Maps JSON steps to Playwright calls. Whitelist of actions only. |
| `agent/judge.py` | LLM decides pass/fail with reason + severity. |
| `agent/agent_loop.py` | Autonomous exploration loop. |
| `agent/reporter.py` | HTML report with embedded screenshots. |
| `eval/run_eval.py` | Scores the agent against `eval/bugs.json`. |
| `main.py` / `app.py` | CLI entry / Streamlit UI. |

## Data shapes
Test case: `{"name","steps":[{"action","selector","value"}],"expected"}`
Result: `{"name","steps_run","error","screenshot","page_text_after"}`
Verdict: `{"verdict","reason","severity"}`
