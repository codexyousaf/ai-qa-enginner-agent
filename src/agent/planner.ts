import { ALLOWED_ACTIONS } from "./executor.ts";
import { askJson } from "./llm.ts";
import type { AllowedAction, ExploreStep, PageState, TestCase, TestStep } from "./types.ts";

const PLANNER_SYSTEM = `You are a senior QA engineer. Given the discovered screens, interactive elements, and exploration log of a web app, write focused end-to-end test cases designed to uncover real bugs:
- Authentication / form validation bugs (empty password, wrong password, valid login)
- Empty or whitespace-only inputs creating blank entries
- CRUD state bugs (add multiple distinct items, delete a specific item such as the first item, and verify which item remained AND whether any item counter matches the actual count)
- Boundary / layout overflow bugs (submitting a 120+ character unbroken string with no spaces and checking if it overflows its container or viewport)
- Repeated / rapid actions

Each test starts from a fresh page load at the base URL, so include any login steps required to reach inner screens inside that test's steps!
Allowed actions ONLY: goto, fill, click, press, wait, screenshot.
Return JSON ONLY: an array of objects matching:
[{"name": string, "steps": [{"action": string, "selector": string, "value": string}], "expected": string}]`;

/**
 * Ask the LLM to generate structured Playwright test cases from discovered page states.
 */
export async function generateTests(
  discoveredStates: PageState[],
  exploreLog: ExploreStep[],
  maxTests = 8
): Promise<TestCase[]> {
  const compactStates = discoveredStates.map((s) => ({
    url: s.url,
    title: s.title,
    elements: s.elements,
    text: s.text.slice(0, 900),
  }));

  const compactExplore = exploreLog.map((e) => ({
    step: e.step,
    action: e.action,
    selector: e.selector,
    value: e.value,
    error: e.error,
    elements_count: e.elements_count,
  }));

  const userPrompt = `Discovered page states during exploration:
${JSON.stringify(compactStates, null, 2)}

Exploration steps log:
${JSON.stringify(compactExplore, null, 2)}

Generate up to ${maxTests} high-signal QA test cases targeting potential bugs across all discovered screens. Return a JSON array only.`;

  const raw = await askJson<unknown>(PLANNER_SYSTEM, userPrompt);
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { tests?: unknown[] }).tests)
      ? (raw as { tests: unknown[] }).tests
      : [];

  const validTests: TestCase[] = [];
  for (const item of list.slice(0, maxTests)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "Unnamed test";
    const expected =
      typeof obj.expected === "string" && obj.expected.trim()
        ? obj.expected.trim()
        : "Application behaves correctly without errors or layout bugs.";
    const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];

    const steps: TestStep[] = [];
    for (const s of rawSteps) {
      if (!s || typeof s !== "object") continue;
      const stepObj = s as Record<string, unknown>;
      const action = String(stepObj.action || "").trim() as AllowedAction;
      if (!ALLOWED_ACTIONS.has(action)) continue;
      steps.push({
        action,
        selector: typeof stepObj.selector === "string" ? stepObj.selector : undefined,
        value: stepObj.value !== undefined && stepObj.value !== null ? String(stepObj.value) : undefined,
      });
    }

    if (steps.length > 0) {
      validTests.push({ name, steps, expected });
    }
  }

  return validTests;
}
