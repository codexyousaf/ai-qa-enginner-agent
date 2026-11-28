"""Autonomous exploration: observe -> decide -> act -> observe."""
import json
from agent.executor import ALLOWED, execute_step
from agent.llm import ask_json
from agent.page_reader import read_page

SYSTEM = """You are an autonomous QA explorer interacting with a web app step by step.
Given the current page state and your recent actions, choose ONE next action to explore the app
and uncover bugs (try logging in, adding/deleting items, edge cases).
Return JSON only:
{"action":"goto"|"fill"|"click"|"press"|"wait"|"screenshot"|"done","selector":str,"value":str,"thought":str}
Return {"action":"done","selector":"","value":"","thought":"..."} once you have explored the main flows."""


def explore(page, base_url: str, max_steps: int = 15) -> list[dict]:
    """Each iteration: read_page, ask LLM for ONE next action (or {"action":"done"}),
    execute it, log it. Return the step log. Stop at max_steps.
    """
    page.goto(base_url)
    step_log: list[dict] = []

    for step_num in range(1, max_steps + 1):
        state = read_page(page)
        recent = [
            {k: entry[k] for k in ("step", "action", "selector", "value", "error") if k in entry}
            for entry in step_log[-5:]
        ]
        user = (
            f"Step {step_num}/{max_steps}\n"
            f"Current page:\n{json.dumps(state, indent=2)}\n"
            f"Recent actions:\n{json.dumps(recent, indent=2)}"
        )

        decision = ask_json(SYSTEM, user)
        if not isinstance(decision, dict):
            decision = {"action": "done", "thought": "Invalid LLM response"}

        action = str(decision.get("action", "done")).strip()
        selector = str(decision.get("selector", "")).strip()
        value = "" if decision.get("value") is None else str(decision.get("value"))
        thought = str(decision.get("thought", "")).strip()

        if action == "done":
            step_log.append({
                "step": step_num,
                "action": "done",
                "selector": "",
                "value": "",
                "thought": thought,
                "error": "",
                "page_state": state,
            })
            break

        error = ""
        if action not in ALLOWED:
            error = f"Disallowed action: {action!r}"
        else:
            try:
                execute_step(page, {"action": action, "selector": selector, "value": value}, base_url)
            except Exception as exc:
                error = str(exc)

        step_log.append({
            "step": step_num,
            "action": action,
            "selector": selector,
            "value": value,
            "thought": thought,
            "error": error,
            "page_state": state,
        })

    return step_log

