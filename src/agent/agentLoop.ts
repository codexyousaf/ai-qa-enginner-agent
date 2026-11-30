import type { Page } from "playwright-core";
import { ALLOWED_ACTIONS, executeStep } from "./executor.ts";
import { askJson } from "./llm.ts";
import { readPage } from "./pageReader.ts";
import type { AllowedAction, ExploreStep, PageState } from "./types.ts";

const EXPLORE_SYSTEM = `You are an exploratory QA engineer operating a real browser.
Your goal is to uncover all screens/states (login forms, inner dashboards, lists, CRUD controls) and observe interactive elements.
If you see a login screen, try inputs (such as empty password or "admin"/"1234") to unlock inner screens.
At each step, choose ONE next action from: goto, fill, click, press, wait, screenshot, or "done" once main views are explored.
Return JSON ONLY:
{"action": "goto"|"fill"|"click"|"press"|"wait"|"screenshot"|"done", "selector": string, "value": string, "reason": string}`;

interface ExploreDecision {
  action: string;
  selector?: string;
  value?: string;
  reason?: string;
}

/**
 * Autonomous exploration loop: observe -> LLM picks one next action -> execute -> observe.
 * Bounded to maxSteps (default 10) or stops early when the LLM returns "done".
 */
export async function explore(
  page: Page,
  baseUrl: string,
  maxSteps = 10,
  onStep?: (step: ExploreStep) => void,
  bugFocus?: string
): Promise<{
  log: ExploreStep[];
  discoveredStates: PageState[];
}> {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 10000 });

  const log: ExploreStep[] = [];
  const discoveredStates: PageState[] = [];
  const seenSignatures = new Set<string>();

  const recordStateIfNew = (state: PageState) => {
    // Track distinct element sets so hidden sections (e.g. post-login) are preserved for the planner.
    const sig = `${state.url}|${state.elements.map((e) => e.selector).join(",")}`;
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      discoveredStates.push(state);
    }
  };

  for (let i = 1; i <= maxSteps; i++) {
    // 1. Observe current DOM state
    const currentState = await readPage(page);
    recordStateIfNew(currentState);

    const historySummary = log
      .slice(-6)
      .map(
        (s) =>
          `#${s.step} ${s.action}(${s.selector || ""}, ${s.value || ""}) -> ${s.error ? "ERR: " + s.error : "ok"}`
      )
      .join("\n");

    const focusNote = bugFocus?.trim()
      ? `\nOptional user bug focus to prioritize exploring:\n${bugFocus.trim()}\n`
      : "";

    const userPrompt = `Current page state:
${JSON.stringify({
  url: currentState.url,
  title: currentState.title,
  elements: currentState.elements,
  text: currentState.text,
})}

Recent steps:
${historySummary || "(none yet)"}${focusNote}

Pick ONE next action (or "done" if you have already explored the app's screens and controls).`;

    // 2. Ask LLM to pick one next action
    let decision: ExploreDecision;
    try {
      decision = await askJson<ExploreDecision>(EXPLORE_SYSTEM, userPrompt);
    } catch (err) {
      const entry: ExploreStep = {
        step: i,
        action: "done",
        reason: `Stopped due to LLM error: ${err instanceof Error ? err.message : String(err)}`,
        page_url: currentState.url,
        page_text_snippet: currentState.text.slice(0, 180),
        elements_count: currentState.elements.length,
        error: err instanceof Error ? err.message : String(err),
      };
      log.push(entry);
      onStep?.(entry);
      break;
    }

    if (decision.action === "done") {
      const entry: ExploreStep = {
        step: i,
        action: "done",
        reason: decision.reason || "Exploration complete",
        page_url: currentState.url,
        page_text_snippet: currentState.text.slice(0, 180),
        elements_count: currentState.elements.length,
      };
      log.push(entry);
      onStep?.(entry);
      break;
    }

    // 3. Execute whitelisted action without crashing the loop on selector/interaction errors
    let stepError: string | null = null;
    if (!ALLOWED_ACTIONS.has(decision.action as AllowedAction)) {
      stepError = `Ignored disallowed action: ${decision.action}`;
    } else {
      try {
        await executeStep(
          page,
          {
            action: decision.action as AllowedAction,
            selector: decision.selector,
            value: decision.value,
          },
          baseUrl,
          "reports/screenshots"
        );
      } catch (err) {
        stepError = err instanceof Error ? err.message : String(err);
      }
    }

    // 4. Observe page state after the action so newly revealed views are captured
    const afterState = await readPage(page).catch(() => currentState);
    recordStateIfNew(afterState);

    const entry: ExploreStep = {
      step: i,
      action: decision.action,
      selector: decision.selector,
      value: decision.value,
      reason: decision.reason,
      page_url: afterState.url,
      page_text_snippet: afterState.text.slice(0, 180),
      elements_count: afterState.elements.length,
      error: stepError,
    };
    log.push(entry);
    onStep?.(entry);
  }

  return { log, discoveredStates };
}
