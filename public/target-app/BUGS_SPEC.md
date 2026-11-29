# Planted bugs (ANSWER KEY: the agent must never read this)

1. Login accepts an EMPTY password (any username works with empty password).
2. Adding an EMPTY todo creates a blank item.
3. Deleting an item removes the WRONG item (off by one: removes the next one).
4. The `#counter` shows the wrong number of tasks (off by one after a delete).
5. A very long todo (100+ chars, no spaces) overflows the layout.
6. "Clear completed" (`#clear-completed-btn`) deletes active/incomplete tasks instead of completed ones.
7. Search filter (`#filter-input`) is case-sensitive and hides matching tasks with different capitalization.
8. Logging out (`#logout-btn`) leaves `#password` pre-filled and keeps previous tasks in memory.
9. Task text is rendered via `innerHTML`, so HTML tags (e.g. `<b>urgent</b>`) are parsed instead of escaped.
10. Clicking "Sort A-Z" (`#sort-btn`) throws an uncaught `TypeError` (`a.title` is undefined).

Also valid: login `admin` / `1234` must work, wrong password (non-empty) must show `#error`.
