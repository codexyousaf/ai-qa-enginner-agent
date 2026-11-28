"""Run test steps in Playwright. Whitelist of actions only."""
from pathlib import Path
import re

ALLOWED = {"goto", "fill", "click", "press", "wait", "screenshot"}


def _safe_filename(name: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", name).strip("_")
    return slug[:60] or "test"


def execute_step(page, step: dict, base_url: str, shot_path: Path | None = None) -> None:
    """Execute a single whitelisted Playwright action."""
    action = step.get("action", "")
    selector = step.get("selector", "")
    value = step.get("value", "")

    if action not in ALLOWED:
        raise ValueError(f"Disallowed action: {action!r}")

    if action == "goto":
        target = value or selector or base_url
        if target.startswith("/"):
            target = base_url.rstrip("/") + target
        page.goto(target)
    elif action == "fill":
        page.fill(selector, str(value), timeout=5000)
    elif action == "click":
        page.click(selector, timeout=5000)
    elif action == "press":
        page.press(selector or "body", str(value or "Enter"), timeout=5000)
    elif action == "wait":
        ms = int(value) if str(value).isdigit() else 500
        page.wait_for_timeout(ms)
    elif action == "screenshot" and shot_path is not None:
        page.screenshot(path=str(shot_path))


def run_test(page, test: dict, base_url: str, shot_dir: str = "reports/screenshots") -> dict:
    """Execute each step. Never crash the whole run on one bad step: catch, record the error, continue.
    Return {"name","steps_run","error","screenshot","page_text_after"}.
    """
    name = test.get("name", "unnamed_test")
    steps_run: list[dict] = []
    error = ""

    Path(shot_dir).mkdir(parents=True, exist_ok=True)
    shot_path = Path(shot_dir) / f"{_safe_filename(name)}.png"

    try:
        # Reset to base_url before each test so tests don't leak state into each other.
        page.goto(base_url)

        for step in test.get("steps", []):
            execute_step(page, step, base_url, shot_path=shot_path)
            steps_run.append(step)
    except Exception as exc:
        error = str(exc)

    # Always capture the final state (even after an error) for debugging/judging.
    try:
        page.screenshot(path=str(shot_path))
    except Exception:
        pass

    try:
        page_text_after = page.evaluate(
            "() => document.body ? document.body.innerText.trim() : ''"
        )[:1500]
    except Exception:
        page_text_after = ""

    return {
        "name": name,
        "steps_run": steps_run,
        "error": error,
        "screenshot": str(shot_path),
        "page_text_after": page_text_after,
    }

