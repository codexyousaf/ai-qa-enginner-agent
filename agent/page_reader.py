"""Turn a live Playwright page into a small JSON the LLM can read."""


def read_page(page) -> dict:
    """Return {"url", "title", "elements": [...], "text": str}.
    Each element: {"selector", "tag", "type", "text", "placeholder"}.
    Prefer #id selectors, fall back to [name=...] or text-based selectors.
    Truncate visible text to ~1500 chars.
    TODO (Block 3).
    """
    raise NotImplementedError
