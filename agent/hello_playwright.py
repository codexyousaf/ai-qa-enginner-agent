"""Block 2: Minimal Playwright script to verify headed browser + screenshot."""

from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

DEFAULT_URL = "http://localhost:8000"
SCREENSHOT_PATH = Path("reports/screenshots/hello.png")


def main() -> None:
    url = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_URL
    # Ensure output folder exists before Playwright tries to write the PNG.
    SCREENSHOT_PATH.parent.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        # Headed mode so we can visually watch the browser during development.
        browser = p.chromium.launch(headless=False)
        page = browser.new_page()

        page.goto(url)
        page.fill("#username", "admin")
        page.fill("#password", "")  # Intentionally empty to exercise Bug 1.
        page.click("#login-btn")

        # Wait for the todo section to become visible before taking the screenshot.
        page.wait_for_selector("#todo-section", state="visible")
        page.screenshot(path=str(SCREENSHOT_PATH))
        print(f"Saved screenshot to {SCREENSHOT_PATH}")

        browser.close()


if __name__ == "__main__":
    main()
