"""LLM decides whether a test passed or exposed a bug."""
from agent.llm import ask_json

SYSTEM = """You are a QA judge. Given a test, its expected behavior, and the page state after running,
decide if the app behaved correctly. Return JSON only:
{"verdict":"pass"|"fail","reason":str,"severity":"low"|"medium"|"high"}"""


def judge(test: dict, result: dict) -> dict:
    """TODO (Block 5)."""
    raise NotImplementedError
