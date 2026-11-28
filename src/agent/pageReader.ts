import type { Page } from "playwright-core";
import type { PageState } from "./types.ts";

/**
 * Inspect a live Playwright page and return a compact JSON summary
 * of visible interactive elements, visible text, and layout overflow metrics.
 */
export async function readPage(page: Page): Promise<PageState> {
  const title = await page.title().catch(() => "");
  const url = page.url();

  const snapshot = (await page.evaluate(`(() => {
    function isVisible(el) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }

    function buildSelector(el) {
      if (el.id) {
        return "#" + el.id;
      }
      const nameAttr = el.getAttribute("name");
      if (nameAttr) {
        return el.tagName.toLowerCase() + '[name="' + nameAttr + '"]';
      }
      const testId = el.getAttribute("data-testid");
      if (testId) {
        return '[data-testid="' + testId + '"]';
      }
      const tag = el.tagName.toLowerCase();
      const classList = Array.from(el.classList).filter(Boolean);
      const text = (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 40);
      if ((tag === "button" || tag === "a") && text) {
        if (tag === "button" && classList.length > 0) {
          return "button." + classList[0] + ':has-text("' + text.replace(/"/g, '\\\\"') + '")';
        }
        return tag + ':has-text("' + text.replace(/"/g, '\\\\"') + '")';
      }
      if (classList.length > 0) {
        return el.tagName.toLowerCase() + "." + classList[0];
      }
      return el.tagName.toLowerCase();
    }

    const interactiveNodes = Array.from(
      document.querySelectorAll("input, button, a, select, textarea")
    );

    const elements = interactiveNodes
      .filter((el) => isVisible(el))
      .slice(0, 40)
      .map((el) => ({
        selector: buildSelector(el),
        tag: el.tagName.toLowerCase(),
        type: el.type || "",
        text: (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 80),
        placeholder: el.placeholder || "",
        value: typeof el.value === "string" ? el.value.slice(0, 80) : undefined,
        visible: true,
      }));

    const rawText = (document.body ? document.body.innerText : "").trim().replace(/\\n{3,}/g, "\\n\\n");
    const text = rawText.slice(0, 1500);

    const viewportWidth = window.innerWidth;
    const docScrollWidth = document.documentElement.scrollWidth;
    const horizontalOverflowPx = Math.max(0, docScrollWidth - viewportWidth);

    const overflowingElements = [];
    const checkCandidates = Array.from(document.querySelectorAll("li, span, p, div, section, button"));
    for (const el of checkCandidates) {
      if (!isVisible(el)) continue;
      const rect = el.getBoundingClientRect();
      const parent = el.parentElement;
      const parentRect = parent ? parent.getBoundingClientRect() : null;
      const scrollOverflow = el.scrollWidth - el.clientWidth;
      const parentOverflow = parentRect ? rect.right - parentRect.right : 0;
      const viewportOverflow = rect.right - viewportWidth;
      const maxOverflow = Math.max(scrollOverflow, parentOverflow, viewportOverflow);

      if (maxOverflow > 4) {
        overflowingElements.push({
          selector: buildSelector(el),
          textSample: (el.textContent || "").trim().slice(0, 60),
          overflowPx: Math.round(maxOverflow),
        });
        if (overflowingElements.length >= 6) break;
      }
    }

    return {
      elements,
      text,
      layout: {
        viewportWidth,
        docScrollWidth,
        horizontalOverflowPx: Math.round(horizontalOverflowPx),
        overflowingElements,
      },
    };
  })()`)) as {
    elements: PageState["elements"];
    text: string;
    layout: PageState["layout"];
  };

  return {
    url,
    title,
    elements: snapshot.elements,
    text: snapshot.text,
    layout: snapshot.layout,
  };
}
