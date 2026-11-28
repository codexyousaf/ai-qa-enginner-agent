"""Streamlit demo UI. TODO (Block 8): URL input, Run button, live step log, report + eval score."""
import streamlit as st

st.title("AI QA Engineer")
url = st.text_input("App URL", "http://localhost:8000")
if st.button("Run"):
    st.write("TODO: call main.run(url) and stream progress")
