"""All LLM access lives here. One function: ask_json."""
import json, os, re
from dotenv import load_dotenv
import anthropic

load_dotenv()
_client = anthropic.Anthropic()
MODEL = os.getenv("MODEL_NAME", "claude-sonnet-4-6")


def ask_json(system: str, user: str, retries: int = 1):
    """Call the LLM and return parsed JSON.
    TODO (Block 4): call _client.messages.create, strip ```json fences,
    json.loads the text, retry once with 'return valid JSON only' on failure.
    """
    raise NotImplementedError
