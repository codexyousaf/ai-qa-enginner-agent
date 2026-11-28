"""Build a self-contained HTML bug report."""


def build_report(run: dict, out_path: str) -> str:
    """run = {"url","started","tests":[{test, result, verdict}], "explore_log":[...]}.
    Embed screenshots as base64. Show only failed tests as bugs, plus a summary table.
    TODO (Block 6).
    """
    raise NotImplementedError
