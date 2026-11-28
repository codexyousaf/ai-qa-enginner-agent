"""LLM turns page JSON into test cases."""
from agent.llm import ask_json

SYSTEM = """You are a senior QA engineer. Given a web page's elements, write test cases that
find bugs: empty inputs, invalid input, boundary values, very long strings, rapid repeated actions.
Return JSON only: a list of {"name","steps":[{"action","selector","value"}],"expected"}.
Allowed actions: goto, fill, click, press, wait, screenshot."""


def generate_tests(page_state: dict, max_tests: int = 8) -> list[dict]:
    """TODO (Block 4): build the user prompt from page_state, call ask_json, validate shape."""
    raise NotImplementedError
