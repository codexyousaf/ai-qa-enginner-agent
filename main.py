"""CLI entry: python main.py <url>"""
import sys

def run(url: str) -> dict:
    """TODO (Block 4 then 5): launch Playwright, read_page, generate_tests, run each test,
    judge each, build report. Return the run dict and write reports/run_<timestamp>.json."""
    raise NotImplementedError

if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000")
