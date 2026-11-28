"""CLI entry: python main.py <url>"""
from datetime import datetime
import json
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

from agent.agent_loop import explore
from agent.executor import run_test
from agent.judge import judge
from agent.page_reader import read_page
from agent.planner import generate_tests


def _unique_states(exploration: list[dict], fallback_state: dict) -> list[dict]:
    """Deduplicate page states by their visible element selectors so planner covers every view."""
    seen = set()
    states = []
    for entry in exploration:
        st = entry.get("page_state")
        if not st:
            continue
        sig = tuple(el.get("selector", "") for el in st.get("elements", []))
        if sig not in seen:
            seen.add(sig)
            states.append(st)
    return states or [fallback_state]


def run(url: str, headless: bool = False, max_explore_steps: int = 15) -> dict:
    """Launch Playwright, explore, generate_tests, run each test, judge each,
    and write reports/run_<timestamp>.json.
    """
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    reports_dir = Path("reports")
    reports_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=headless)
        page = browser.new_page()

        print(f"Exploring {url}...")
        exploration = explore(page, base_url=url, max_steps=max_explore_steps)
        print(f"Exploration finished in {len(exploration)} steps")

        page.goto(url)
        initial_state = read_page(page)
        states = _unique_states(exploration, initial_state)

        tests: list[dict] = []
        for state in states:
            tests.extend(generate_tests(state))
        print(f"Generated {len(tests)} tests across {len(states)} view(s)")

        results = []
        verdicts = []
        for test in tests:
            print(f"Running: {test['name']}...")
            res = run_test(page, test, base_url=url)
            verdict = judge(test, res)
            results.append(res)
            verdicts.append(verdict)
            print(f"  [{verdict['verdict'].upper()} | {verdict['severity']}] {verdict['reason']}")

        browser.close()

    run_data = {
        "url": url,
        "timestamp": timestamp,
        "exploration": exploration,
        "tests": tests,
        "results": results,
        "verdicts": verdicts,
    }
    out_path = reports_dir / f"run_{timestamp}.json"
    out_path.write_text(json.dumps(run_data, indent=2), encoding="utf-8")
    print(f"Saved run log to {out_path}")
    return run_data


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000")

