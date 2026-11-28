# AI QA Engineer

An AI agent that tests web apps like a human QA engineer: explores, writes tests, runs them in a
real browser, and reports bugs with screenshots.

## Quick start
```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
playwright install chromium
cp .env.example .env        # then add your API key
```

## Run
```bash
python -m http.server 8000 --directory target_app   # terminal 1: the buggy app
python main.py http://localhost:8000                # terminal 2: run the agent (CLI)
streamlit run app.py                                # optional UI
python eval/run_eval.py                             # score vs planted bugs
```

## Structure
See `docs/ARCHITECTURE.md`. Build order is in `PLAN.md`.
