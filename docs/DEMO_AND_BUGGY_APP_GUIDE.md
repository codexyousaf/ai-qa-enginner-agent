# AI QA Engineer — Demo Verification & Buggy App Builder Guide

Use this guide to:
1. Verify the **AI QA Engineer** agent end-to-end against a demo or live web application.
2. Build your own intentionally buggy web app (complete with a ready-to-run template) so you can watch the agent explore it, synthesize tests, execute them in Playwright, and catch real defects.

---

## 1. How the Agent Sees and Judges Your Web App

Understanding what the agent actually observes makes it easy to test real apps—and to design demo bugs the agent can reliably uncover.

### Pipeline Overview
1. **Explore (`agentLoop.ts`)**: Opens your URL in headless Chromium (`1280×800`), reads visible controls and text, and asks the LLM to pick one action at a time (`goto`, `fill`, `click`, `press`, `wait`, `screenshot`, or `done`) up to your configured **Step Limit** (default `12`).
2. **Plan (`planner.ts`)**: Generates up to **12 distinct test cases** from the discovered screens, each starting from a fresh page load at the base URL.
3. **Execute (`executor.ts`)**: Runs every step in Playwright using only the 6 whitelisted actions, captures a full-page PNG screenshot, and records:
   - `page_text_before` and `page_text_after` (`document.body.innerText`, up to 1,500 chars)
   - `elements_after` (up to 40 visible `input`, `button`, `a`, `select`, `textarea` nodes, including current input `.value`)
   - `console_errors` (all `pageerror` exceptions and `console.error(...)` messages)
   - `layout_after` (`horizontalOverflowPx` and overflowing child elements > 4px)
4. **Judge (`judge.ts`)**: Evaluates pass/fail and `high` / `medium` / `low` severity using **text, input values, console errors, and layout metrics** (the judge does not read screenshots—screenshots are attached for human review in the UI and HTML report).
5. **Report (`reporter.ts` + UI)**: Outputs `reports/run_<timestamp>.json`, a self-contained `reports/report_<timestamp>.html`, and updates the dashboard metrics, Execution Time Trend chart, and exportable JSON.

### How Selectors Are Discovered (`pageReader.ts`)
When scanning interactive controls (`input`, `button`, `a`, `select`, `textarea`), the agent builds selectors in this priority order:
1. `#element-id` (best — always give key inputs and buttons unique `id`s)
2. `tag[name="..."]`
3. `[data-testid="..."]`
4. `button.firstClass:has-text("...")` / `a:has-text("...")`
5. `tag.firstClass` or `tag`

Only **visible** elements (`display !== "none"`, `visibility !== "hidden"`, `opacity !== "0"`, non-zero bounding box) are listed (max 40 per state).

---

## 2. Step-by-Step Verification Checklist (Demo Run)

Before building your own app, test the full system against the built-in **TaskBox** demo app:

### A. Pre-Flight Setup
- [ ] Add at least one LLM key in **Settings → Secrets** (or `.env` locally):
  - `GROQ_API_KEY` (free tier supported; defaults to `llama-3.3-70b-versatile`)
  - or `GEMINI_API_KEY` (defaults to `gemini-4-hydrogen`; automatically falls back to Groq on `503`/`429` if `GROQ_API_KEY` is also set)
  - or `ANTHROPIC_API_KEY`
- [ ] Leave **Target Application URL** set to the default `/target-app/index.html` (or paste your own deployed URL).
- [ ] Set **Step Limit** (e.g., `12` for multi-screen apps, `6–8` for single-page demos) and **Runs** (`1` for a quick check, `2–5` to test consistency & trend charting).

### B. Run & Verify Each Dashboard Feature
1. **Launch & Live Stream**
   - Click **Run QA Agent** and watch **Live Agent Log** stream `status`, `explore`, `tests_planned`, `test_result`, and `complete` events.
2. **Metrics Strip & Progress Bar**
   - Check `Tests Executed`, `Bugs Found`, `Passed`, `Bug Density` (plus the `Completed` progress bar underneath), `Success Rate`, and `Duration`.
3. **Severity Legend & Detected Bugs**
   - Verify the **Severity Legend** (`HIGH`, `MEDIUM`, `LOW`) matches the colored dots on the bug list and detail cards.
   - Click any row in the **Detected Bugs** list (or a failed row in the **Test Results Table**) and confirm the page scrolls to and highlights **Steps to Reproduce**.
   - Click any captured screenshot thumbnail to verify the **Lightbox** modal opens cleanly.
4. **Execution Time Trend & Exports**
   - Run 2+ iterations (or set **Runs** to `2`) and verify the **Execution Time Trend** line chart plots recent runs.
   - Click **Export JSON** to download `qa-report-<id>.json`.
   - Click **Open HTML Report** in the header to verify the standalone HTML report with embedded screenshots and Severity Legend.
5. **Exploration & Target App Tabs**
   - Open **Exploration** to inspect every discovery step (`action`, `selector`, `reason`, `elements_count`).
   - Open **Target App** to confirm it previews whatever URL is currently in **Target Application URL**.
6. **Eval Benchmark (Optional)**
   - Click **Run 3x Eval** (or **Quick 1x Eval** inside the **Eval Benchmark** tab) against TaskBox to score how many of the 10 planted bugs are caught (`eval/bugs.json`) and how many false positives occur.

---

## 3. Rules for Designing an Agent-Testable Buggy Web App

Because the judge relies on DOM state, text diffs, console errors, and layout bounding boxes, follow these rules when creating your own buggy test app:

1. **Give every interactive element a clear `id` (or `name` / `data-testid`)** — e.g. `#login-btn`, `#search-input`, `#delete-btn-0`. Avoid anonymous icon-only `<div>` click handlers; use real `<button>`, `<a>`, `<input>`, `<select>`, `<textarea>` elements.
2. **Put state in visible text** — Counters (`Items: 3`), error messages (`Invalid password`), and list entries must appear in `innerText` so `page_text_before` vs. `page_text_after` captures the difference.
3. **Keep text concise** — Only the first 1,500 characters of `document.body.innerText` are sent to the judge. Keep important status text near the top or in a compact layout.
4. **Use standard or discoverable demo credentials if gated** — If your app has a login screen, either accept standard test credentials (`admin` / `1234`) or show a subtle demo hint in visible text if you want the agent to reliably unlock post-login screens without guessing.
5. **Avoid CAPTCHAs, native `window.alert()`, or third-party OAuth walls** — Native alerts block Playwright and external OAuth redirects leave your app. Render inline DOM banners/errors instead.
6. **Note on `X-Frame-Options` / CSP** — Playwright tests any public `http(s)://` URL regardless of iframe headers, though the dashboard's **Target App** tab iframe requires the site to allow framing (otherwise use **Open standalone**).

---

## 4. The 10 Bug Patterns to Plant (With Code Recipes)

These 10 bug patterns cover the core categories the QA agent actively tests for and can prove definitively:

| # | Bug Category | How to Plant It | How the Agent Catches It |
|---|---|---|---|
| 1 | **Auth Bypass / Empty Password** | `if (pass === "" \|\| (user === "admin" && pass === "1234"))` | Submits login with blank password → sees app transition past login screen (`High`). |
| 2 | **Empty / Whitespace Input Accepted** | Skip `.trim()` check on submit (`items.push({ text: input.value })`) | Clicks Add with `""` or `"   "` → sees counter/list grow with blank item (`Medium`). |
| 3 | **Off-by-One / Wrong-Item Delete** | `items.splice(index + 1, 1)` instead of `splice(index, 1)` | Adds 2 distinct items (`Alpha`, `Beta`), deletes `Alpha`, sees `Alpha` still present & `Beta` gone (`High`). |
| 4 | **Derived Counter / Total Desync** | Hardcode or drift counter (`shown = items.length + 1` or forget to recalculate subtotal) | Compares displayed count/total against actual items rendered on screen (`Medium`). |
| 5 | **Long-String Layout Overflow** | Fixed-width card (`width: 420px`) without `overflow-wrap: anywhere` / `word-break: break-word` | Submits 120+ char word → `layout_after.horizontalOverflowPx > 0` or `overflowingElements` non-empty (`Low`/`Medium`). |
| 6 | **Inverted Bulk Action** | `Clear completed` filters `items.filter(i => i.done)` instead of `!i.done` | Marks 1 item done, leaves 1 active, clicks Clear completed → sees active item deleted instead (`Medium`). |
| 7 | **Case-Sensitive Search Filter** | `item.text.includes(query)` without `.toLowerCase()` | Adds `"Urgent Server Fix"`, searches `"urgent"` → item disappears unexpectedly (`Medium`). |
| 8 | **Logout State / Secret Leakage** | Logout hides dashboard without clearing `passwordInput.value = ""` or `items = []` | Clicks Logout → inspects `elements_after` and finds `#password.value` still populated (`High`). |
| 9 | **Unescaped HTML / XSS Rendering** | `el.innerHTML = userInput` instead of `el.textContent = userInput` | Submits `"<b>urgent</b>"` → tags disappear in `innerText` (rendered as bold HTML instead of literal `<b>urgent</b>`) (`High`). |
| 10 | **Uncaught JS Console Crash** | Button calls broken property (`a.title.localeCompare(b.title)` when property is `.name`) | Clicks utility/sort button → `console_errors` captures `Uncaught TypeError` (`High`). |

---

## 5. Complete Ready-to-Use Buggy Demo App (`demo-buggy-app.html`)

Save the code below as an HTML file (for example, `public/target-app/notes-demo.html`, or host it locally/on Vercel) and point **Target Application URL** at it (e.g. `http://127.0.0.1:3000/target-app/notes-demo.html` if placed in `public/target-app/`). It implements **QuickNotes**, a different app domain with 10 distinct, realistic bugs across all categories above:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>QuickNotes — Buggy Demo App</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #f1f5f9;
      color: #0f172a;
      margin: 0;
      padding: 36px 16px;
      display: flex;
      justify-content: center;
    }
    .panel {
      width: 440px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 24px;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
    }
    .top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 16px;
    }
    h1 { margin: 0; font-size: 1.35rem; }
    .field { margin-bottom: 12px; }
    label { display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 4px; }
    input[type="text"], input[type="password"] {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 0.92rem;
    }
    button {
      padding: 8px 14px;
      border: none;
      border-radius: 6px;
      background: #0f172a;
      color: #ffffff;
      font-size: 0.88rem;
      cursor: pointer;
    }
    .ghost-btn { background: #e2e8f0; color: #0f172a; padding: 6px 10px; font-size: 0.8rem; }
    .del-btn { background: #dc2626; padding: 4px 9px; font-size: 0.78rem; }
    .row { display: flex; gap: 8px; margin-bottom: 10px; }
    #auth-error { color: #dc2626; font-size: 0.85rem; min-height: 1.2em; margin-top: 8px; }
    #note-count { font-size: 0.88rem; color: #475569; margin: 8px 0 12px; }
    #notes-list { list-style: none; padding: 0; margin: 0; }
    #notes-list li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      margin-bottom: 8px;
      /* Bug 5: No overflow-wrap/word-break so long unbroken strings overflow .panel */
    }
    .note-left { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
    .archived { text-decoration: line-through; color: #94a3b8; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="panel">
    <div class="top">
      <h1>QuickNotes</h1>
      <button id="logout-btn" type="button" class="ghost-btn hidden">Sign out</button>
    </div>

    <section id="auth-view">
      <div class="field">
        <label for="username">Username</label>
        <input id="username" type="text" placeholder="admin" />
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" type="password" placeholder="1234" />
      </div>
      <button id="login-btn" type="button">Sign in</button>
      <div id="auth-error" role="alert"></div>
    </section>

    <section id="app-view" class="hidden">
      <div class="row">
        <input id="note-input" type="text" placeholder="Write a quick note..." />
        <button id="add-note-btn" type="button">Save</button>
      </div>
      <div class="row">
        <input id="search-input" type="text" placeholder="Search notes..." />
        <button id="sort-notes-btn" type="button" class="ghost-btn">Sort A-Z</button>
        <button id="purge-archived-btn" type="button" class="ghost-btn">Clear archived</button>
      </div>
      <div id="note-count">Notes: 0</div>
      <ul id="notes-list"></ul>
    </section>
  </div>

  <script>
    const authView = document.getElementById("auth-view");
    const appView = document.getElementById("app-view");
    const usernameEl = document.getElementById("username");
    const passwordEl = document.getElementById("password");
    const loginBtn = document.getElementById("login-btn");
    const logoutBtn = document.getElementById("logout-btn");
    const authError = document.getElementById("auth-error");

    const noteInput = document.getElementById("note-input");
    const addNoteBtn = document.getElementById("add-note-btn");
    const searchInput = document.getElementById("search-input");
    const sortNotesBtn = document.getElementById("sort-notes-btn");
    const purgeBtn = document.getElementById("purge-archived-btn");
    const noteCount = document.getElementById("note-count");
    const notesList = document.getElementById("notes-list");

    let notes = [];
    let deletedOnce = false;

    function signIn() {
      const u = usernameEl.value.trim();
      const p = passwordEl.value;
      // Bug 1: Empty password bypasses authentication
      if (p === "" || (u === "admin" && p === "1234")) {
        authError.textContent = "";
        authView.classList.add("hidden");
        appView.classList.remove("hidden");
        logoutBtn.classList.remove("hidden");
        render();
      } else {
        authError.textContent = "Invalid username or password.";
      }
    }

    function signOut() {
      // Bug 8: Leaves passwordEl.value and notes array populated after sign out
      appView.classList.add("hidden");
      logoutBtn.classList.add("hidden");
      authView.classList.remove("hidden");
    }

    function addNote() {
      // Bug 2: Allows blank/whitespace-only notes
      notes.push({ body: noteInput.value, archived: false });
      noteInput.value = "";
      render();
    }

    function removeNote(idx) {
      // Bug 3: Off-by-one removes the next note instead of idx
      notes.splice(idx + 1, 1);
      deletedOnce = true;
      render();
    }

    function toggleArchive(idx) {
      notes[idx].archived = !notes[idx].archived;
      render();
    }

    function purgeArchived() {
      // Bug 6: Inverted filter deletes active notes and keeps archived ones
      notes = notes.filter((n) => n.archived);
      render();
    }

    function sortNotes() {
      // Bug 10: Accesses n.title instead of n.body -> throws TypeError
      notes.sort((a, b) => a.title.localeCompare(b.title));
      render();
    }

    function render() {
      notesList.innerHTML = "";
      const q = searchInput.value;

      notes.forEach((n, idx) => {
        // Bug 7: Case-sensitive search hides differently cased matches
        if (q && !n.body.includes(q)) return;

        const li = document.createElement("li");
        const left = document.createElement("div");
        left.className = "note-left";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = n.archived;
        cb.addEventListener("change", () => toggleArchive(idx));

        const span = document.createElement("span");
        if (n.archived) span.className = "archived";
        // Bug 9: Renders raw HTML instead of escaping text
        span.innerHTML = n.body;

        const del = document.createElement("button");
        del.type = "button";
        del.className = "del-btn";
        del.textContent = "Delete";
        del.addEventListener("click", () => removeNote(idx));

        left.append(cb, span);
        li.append(left, del);
        notesList.appendChild(li);
      });

      // Bug 4: Counter stays off by 1 after any deletion
      const visibleCount = deletedOnce ? notes.length + 1 : notes.length;
      noteCount.textContent = `Notes: ${visibleCount}`;
    }

    loginBtn.addEventListener("click", signIn);
    logoutBtn.addEventListener("click", signOut);
    addNoteBtn.addEventListener("click", addNote);
    searchInput.addEventListener("input", render);
    purgeBtn.addEventListener("click", purgeArchived);
    sortNotesBtn.addEventListener("click", sortNotes);
  </script>
</body>
</html>
```

---

## 6. Scoring Your Custom App With an Answer Key (`eval/bugs.json`)

If you want to benchmark detection accuracy (recall & false positives) against your own app, `eval/bugs.json` uses this structure:

```json
[
  {
    "id": 1,
    "name": "Empty password bypasses login",
    "keywords": ["empty password", "blank password", "bypass", "without password", "login"]
  }
]
```

Each failed verdict's test name + judge reason is matched case-insensitively against the `keywords` list to calculate how many planted bugs the agent caught per run and across 3-run averages. Remember to keep your answer key separate from the app itself so the agent discovers bugs purely from runtime observation.
