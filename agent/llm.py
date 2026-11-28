"""All LLM access lives here. One function: ask_json."""
import json, os, re
from dotenv import load_dotenv
import anthropic

load_dotenv()
_client = None
MODEL = os.getenv("MODEL_NAME", "claude-sonnet-4-6")


def _get_client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def _strip_fences(text: str) -> str:
    text = text.strip()
    match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", text, re.DOTALL | re.IGNORECASE)
    return match.group(1).strip() if match else text


def ask_json(system: str, user: str, retries: int = 1):
    """Call the LLM and return parsed JSON.
    Strips ```json fences and retries once with 'return valid JSON only' on failure.
    """
    client = _get_client()
    prompt = user
    last_err = None

    for attempt in range(retries + 1):
        resp = client.messages.create(
            model=MODEL,
            max_tokens=2048,
            system=system,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = "".join(
            block.text for block in resp.content if getattr(block, "type", None) == "text"
        )
        cleaned = _strip_fences(raw)
        try:
            return json.loads(cleaned)
        except json.JSONDecodeError as exc:
            last_err = exc
            # Nudge the model on retry so it drops any prose around the JSON.
            prompt = f"{user}\n\nReturn valid JSON only. No markdown fences or extra text."

    raise ValueError(f"LLM did not return valid JSON after {retries + 1} attempts: {last_err}")

