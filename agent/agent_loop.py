"""Autonomous exploration: observe -> decide -> act -> observe."""


def explore(page, base_url: str, max_steps: int = 15) -> list[dict]:
    """Each iteration: read_page, ask LLM for ONE next action (or {"action":"done"}),
    execute it, log it. Return the step log. Stop at max_steps.
    TODO (Block 5).
    """
    raise NotImplementedError
