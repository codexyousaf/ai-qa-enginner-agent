# Planted bugs (ANSWER KEY: the agent must never read this)

1. Login accepts an EMPTY password (any username works with empty password).
2. Adding an EMPTY todo creates a blank item.
3. Deleting an item removes the WRONG item (off by one: removes the next one).
4. The `#counter` shows the wrong number of tasks (off by one after a delete).
5. A very long todo (100+ chars, no spaces) overflows the layout.

Also valid: login `admin` / `1234` must work, wrong password (non-empty) must show `#error`.
