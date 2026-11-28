import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";
import { readPage } from "./pageReader.ts";
import type { AllowedAction, StepExecution, TestCase, TestResult, TestStep } from "./types.ts";

export const ALLOWED_ACTIONS = new Set<AllowedAction>([
  "goto",
  "fill",
  "click",
  "press",
  "wait",
  "screenshot",
]);

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "test"
  );
}

/**
 * Execute a single whitelisted action on a Playwright page.
 */
export async function executeStep(
  page: Page,
  step: TestStep,
  baseUrl: string,
  shotDir: string
): Promise<string | undefined> {
  if (!ALLOWED_ACTIONS.has(step.action)) {
    throw new Error(`Disallowed action: ${String(step.action)}`);
  }

  switch (step.action) {
    case "goto": {
      const target = step.value && step.value.startsWith("http") ? step.value : baseUrl;
      await page.goto(target, { waitUntil: "domcontentloaded", timeout: 10000 });
      return `Navigated to ${target}`;
    }
    case "fill": {
      if (!step.selector) throw new Error("fill requires a selector");
      await page.locator(step.selector).first().fill(step.value ?? "", { timeout: 5000 });
      return `Filled ${step.selector}`;
    }
    case "click": {
      if (!step.selector) throw new Error("click requires a selector");
      await page.locator(step.selector).first().click({ timeout: 5000 });
      return `Clicked ${step.selector}`;
    }
    case "press": {
      const key = step.value || "Enter";
      if (step.selector) {
        await page.locator(step.selector).first().press(key, { timeout: 5000 });
      } else {
        await page.keyboard.press(key);
      }
      return `Pressed ${key}`;
    }
    case "wait": {
      const ms = Math.min(3000, Math.max(50, Number(step.value) || 300));
      await page.waitForTimeout(ms);
      return `Waited ${ms}ms`;
    }
    case "screenshot": {
      fs.mkdirSync(shotDir, { recursive: true });
      const fileName = `${slugify(step.value || "step")}_${Date.now()}.png`;
      const shotPath = path.join(shotDir, fileName);
      await page.screenshot({ path: shotPath, fullPage: true });
      return `Saved screenshot ${shotPath}`;
    }
  }
}

/**
 * Run a full test case in Playwright. Never crashes the whole suite on a single bad step:
 * catches step errors, captures a final screenshot, and returns structured page state.
 */
export async function runTest(
  page: Page,
  test: TestCase,
  baseUrl: string,
  shotDir = "reports/screenshots"
): Promise<TestResult> {
  fs.mkdirSync(shotDir, { recursive: true });

  const stepsRun: StepExecution[] = [];
  const consoleErrors: string[] = [];
  let testError: string | null = null;
  let pageTextBefore = "";

  const onPageError = (err: Error) => {
    consoleErrors.push(`Uncaught ${err.name}: ${err.message}`);
  };
  const onConsole = (msg: { type: () => string; text: () => string }) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  };

  page.on("pageerror", onPageError);
  page.on("console", onConsole);

  try {
    try {
      await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 10000 });
      // Capture baseline visible text before test steps run so the judge can compare before vs. after.
      const beforeState = await readPage(page).catch(() => null);
      pageTextBefore = beforeState?.text ?? "";
    } catch (err) {
      testError = `Initial navigation failed: ${err instanceof Error ? err.message : String(err)}`;
    }

    if (!testError) {
      for (const step of test.steps) {
        try {
          const note = await executeStep(page, step, baseUrl, shotDir);
          stepsRun.push({ ...step, ok: true, note });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          stepsRun.push({ ...step, ok: false, note: msg });
          testError = msg;
          break;
        }
      }
    }

    let screenshotRelPath: string | null = null;
    let screenshotBase64: string | null = null;
    try {
      const fileName = `${slugify(test.name)}_${Date.now()}.png`;
      const fullPath = path.join(shotDir, fileName);
      const buffer = await page.screenshot({ path: fullPath, fullPage: true });
      screenshotRelPath = path.posix.join("reports/screenshots", fileName);
      screenshotBase64 = buffer.toString("base64");
    } catch {
      // Keep going even if screenshot fails
    }

    const afterState = await readPage(page).catch(() => null);

    return {
      name: test.name,
      steps_run: stepsRun,
      error: testError,
      console_errors: consoleErrors,
      screenshot: screenshotRelPath,
      screenshot_base64: screenshotBase64,
      page_text_before: pageTextBefore,
      page_text_after: afterState?.text ?? "",
      elements_after: afterState?.elements ?? [],
      layout_after: afterState?.layout ?? null,
    };
  } finally {
    page.off("pageerror", onPageError);
    page.off("console", onConsole);
  }
}
