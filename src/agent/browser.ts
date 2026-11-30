import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";

export function findChromiumExecutable(): string | undefined {
  const candidates: string[] = [];
  const browsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH || "/ms-playwright";

  if (fs.existsSync(browsersPath)) {
    const directHeadless = path.join(
      browsersPath,
      "chrome-headless-shell-linux64",
      "chrome-headless-shell"
    );
    candidates.push(directHeadless);

    try {
      for (const entry of fs.readdirSync(browsersPath)) {
        const sub = path.join(browsersPath, entry);
        candidates.push(path.join(sub, "chrome-headless-shell-linux64", "chrome-headless-shell"));
        candidates.push(path.join(sub, "chrome-linux", "chrome"));
      }
    } catch {
      // Ignore directory read failures
    }
  }

  candidates.push("/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome");

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export async function launchBrowser(): Promise<Browser> {
  const executablePath = findChromiumExecutable();
  return chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
}
