"""Turn a live Playwright page into a small JSON the LLM can read."""


MAX_TEXT_CHARS = 1500

_EXTRACT_ELEMENTS_JS = """
() => {
  const isVisible = (el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  const buildSelector = (el, tag, text) => {
    if (el.id) return `#${el.id}`;
    const name = el.getAttribute('name');
    if (name) return `${tag}[name="${name}"]`;
    if ((tag === 'button' || tag === 'a') && text) {
      const clean = text.replace(/"/g, '\\"').slice(0, 40);
      return `${tag}:has-text("${clean}")`;
    }
    const cls = (el.className || '').toString().trim().split(/\\s+/).filter(Boolean)[0];
    return cls ? `${tag}.${cls}` : tag;
  };

  const nodes = document.querySelectorAll('input, button, a, select, textarea');
  const results = [];
  for (const el of nodes) {
    if (!isVisible(el)) continue;
    const tag = el.tagName.toLowerCase();
    const text = (el.innerText || '').trim().slice(0, 80);
    results.push({
      selector: buildSelector(el, tag, text),
      tag,
      type: el.getAttribute('type') || '',
      text,
      placeholder: el.getAttribute('placeholder') || '',
    });
  }
  return results;
}
"""


def read_page(page) -> dict:
    """Return {"url", "title", "elements": [...], "text": str}.
    Each element: {"selector", "tag", "type", "text", "placeholder"}.
    Prefer #id selectors, fall back to [name=...] or text-based selectors.
    Truncate visible text to ~1500 chars.
    """
    elements = page.evaluate(_EXTRACT_ELEMENTS_JS)
    raw_text = page.evaluate("() => document.body ? document.body.innerText.trim() : ''")
    # Keep prompt size bounded so LLM calls stay fast and cheap.
    text = raw_text[:MAX_TEXT_CHARS]
    return {
        "url": page.url,
        "title": page.title(),
        "elements": elements,
        "text": text,
    }

