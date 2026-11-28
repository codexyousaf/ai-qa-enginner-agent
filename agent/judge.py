"""LLM decides whether a test passed or exposed a bug."""
import json
from agent.llm import ask_json

SYSTEM = """You are a QA judge. Given a test, its expected behavior, and the page state after running,
decide if the app behaved correctly. Return JSON only:
{"verdict":"pass"|"fail","reason":str,"severity":"low"|"medium"|"high"}"""

_VALID_VERDICTS = {"pass", "fail"}
_VALID_SEVERITIES = {"low", "medium", "high"}


def judge(test: dict, result: dict, before_state: dict | None = None) -> dict:
    """Evaluate a test execution result and return {"verdict", "reason", "severity"}."""
    payload = {
        "test_name": test.get("name", ""),
        "steps": test.get("steps", []),
        "expected": test.get("expected", ""),
        "execution_error": result.get("error", ""),
        "page_text_after": result.get("page_text_after", ""),
    }
    if before_state is not None:
        payload["before_text"] = before_state.get("text", "")

    raw = ask_json(SYSTEM, json.dumps(payload, indent=2))
    if not isinstance(raw, dict):
        raw = {}

    verdict = str(raw.get("verdict", "fail")).lower().strip()
    if verdict not in _VALID_VERDICTS:
        verdict = "fail"

    severity = str(raw.get("severity", "medium")).lower().strip()
    if severity not in _VALID_SEVERITIES:
        severity = "medium"

    return {
        "verdict": verdict,
        "reason": str(raw.get("reason", "No reason provided.")).strip(),
        "severity": severity,
    }

