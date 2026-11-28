import { askJson } from "./llm.ts";
import type { TestCase, TestResult, Verdict } from "./types.ts";

const JUDGE_SYSTEM = `You are a strict, accurate QA judge.
Given a test case, its expected behavior, the steps executed, any runtime/console errors, the visible page text BEFORE and AFTER running the test, remaining input values, and layout overflow metrics:
Decide whether the app behaved as expected ("pass") or exposed a bug ("fail").

Pay close attention to:
- Whether authentication improperly allowed empty/invalid credentials (page transitioned past login)
- Whether empty/blank items were created instead of being rejected
- Whether deleting a specific item removed the WRONG item
- Whether any displayed counter disagrees with the actual number of items shown on screen
- Whether layout overflow metrics (horizontalOverflowPx > 0 or overflowingElements non-empty) show content overflowing its container
- Whether bulk actions (such as Clear completed) removed incomplete/active tasks instead of completed ones
- Whether search/filter failed to match case-insensitively or broke list visibility
- Whether logout left sensitive inputs (such as #password) populated or retained previous user data
- Whether HTML-like input (e.g. "<b>urgent</b>") was parsed as HTML instead of escaped literally (tags stripped from page_text_after)
- Whether console_errors contains any uncaught TypeError/ReferenceError or runtime exception

If the app behaved as expected, return verdict "pass".
Only return verdict "fail" when the before/after state, console errors, or layout metrics show genuine buggy behavior.
Return JSON ONLY:
{"verdict": "pass" | "fail", "reason": string, "severity": "low" | "medium" | "high"}`;

/**
 * Judge a test outcome using page text before/after, input state, console errors, and DOM layout metrics
 * (intentionally omitting screenshots so judging stays fast and text-grounded).
 */
export async function judgeTest(test: TestCase, result: TestResult): Promise<Verdict> {
  const payload = {
    test_name: test.name,
    expected: test.expected,
    steps_run: result.steps_run,
    execution_error: result.error,
    console_errors: result.console_errors,
    page_text_before: result.page_text_before,
    page_text_after: result.page_text_after,
    elements_after: result.elements_after.map((e) => ({
      selector: e.selector,
      tag: e.tag,
      type: e.type,
      value: e.value,
      text: e.text,
    })),
    layout_after: result.layout_after,
  };

  const userPrompt = `Compare the before and after page state and evaluate this test run:\n${JSON.stringify(payload, null, 2)}`;

  // Text-only call: screenshots are reserved for the HTML bug report, not the LLM judge.
  const parsed = await askJson<Partial<Verdict>>(JUDGE_SYSTEM, userPrompt);

  const verdict = parsed.verdict === "fail" ? "fail" : "pass";
  const severity =
    parsed.severity === "high" || parsed.severity === "medium" || parsed.severity === "low"
      ? parsed.severity
      : verdict === "fail"
        ? "medium"
        : "low";
  const reason =
    typeof parsed.reason === "string" && parsed.reason.trim()
      ? parsed.reason.trim()
      : verdict === "fail"
        ? "Test failed expected behavior."
        : "Behavior matched expectations.";

  return { verdict, reason, severity };
}
