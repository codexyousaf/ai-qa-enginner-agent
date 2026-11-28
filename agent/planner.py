"""LLM turns page JSON into test cases."""
import json
from agent.llm import ask_json

SYSTEM = """You are a senior QA engineer. Given a web page's elements, write test cases that
find bugs: empty inputs, invalid input, boundary values, very long strings, rapid repeated actions.
Return JSON only: a list of {"name","steps":[{"action","selector","value"}],"expected"}.
Allowed actions: goto, fill, click, press, wait, screenshot."""


def generate_tests(page_state: dict, max_tests: int = 8) -> list[dict]:
    """Build the user prompt from page_state, call ask_json, and validate test case shape."""
    user = (
        f"Generate up to {max_tests} targeted QA test cases for this page.\n"
        f"Page state:\n{json.dumps(page_state, indent=2)}"
    )
    raw = ask_json(SYSTEM, user)

    # Some models wrap lists in {"tests": [...]} despite instructions.
    if isinstance(raw, dict):
        raw = raw.get("tests") or raw.get("test_cases") or []
    if not isinstance(raw, list):
        return []

    tests: list[dict] = []
    for item in raw[:max_tests]:
        if not isinstance(item, dict):
            continue
        steps = []
        for s in item.get("steps", []):
            if not isinstance(s, dict):
                continue
            steps.append({
                "action": str(s.get("action", "")).strip(),
                "selector": str(s.get("selector", "")).strip(),
                "value": "" if s.get("value") is None else str(s.get("value")),
            })
        if not steps:
            continue
        tests.append({
            "name": str(item.get("name", f"test_{len(tests) + 1}")).strip(),
            "steps": steps,
            "expected": str(item.get("expected", "")).strip(),
        })
    return tests

