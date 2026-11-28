"""Run test steps in Playwright. Whitelist of actions only."""
ALLOWED = {"goto", "fill", "click", "press", "wait", "screenshot"}


def run_test(page, test: dict, base_url: str, shot_dir: str = "reports/screenshots") -> dict:
    """Execute each step. Never crash the whole run on one bad step: catch, record the error, continue.
    Return {"name","steps_run","error","screenshot","page_text_after"}.
    TODO (Block 4).
    """
    raise NotImplementedError
