"""Finance Board entry point. The original bond engine remains a separate page."""
from pathlib import Path

import streamlit as st
from streamlit.components.v1 import declare_component

from market_cache import desk, feed

st.set_page_config(page_title="Finance Board", page_icon="▥", layout="wide",
                   initial_sidebar_state="expanded")

terminal = declare_component("finance_board", path=str(Path(__file__).parent / "terminal"))


def dashboard():
    state = st.session_state
    refresh = state.pop("refresh_markets", False)
    payload = feed().snapshot(refresh=refresh)
    desk().attach(payload, refresh=refresh)
    event = terminal(snapshot=payload, key="market_monitor", default=None)
    if not isinstance(event, dict) or state.get("last_event") == event.get("id"):
        return
    state.last_event = event.get("id")
    if event.get("action") == "risk":
        st.switch_page(risk)
    elif event.get("action") == "refresh":
        state.refresh_markets = True
        st.rerun()


def markets():
    st.markdown("""
        <style>
          [data-testid="stMainBlockContainer"], .block-container {
            padding: 0.3rem 0.45rem 0 !important; max-width: none !important;
          }
          [data-testid="stHeader"], [data-testid="stSidebar"],
          [data-testid="stElementContainer"]:has(> .stMarkdown) {display:none}
          [data-testid="stMainBlockContainer"] > div {gap:0}
        </style>""", unsafe_allow_html=True)
    dashboard()


home = st.Page(markets, title="Marchés", default=True)
risk = st.Page("bond_terminal.py", title="Fixed Income", url_path="risk")
page = st.navigation([home, risk], position="hidden")
if page.url_path == "risk" and st.button("← Marchés  /  Finance Board"):
    st.switch_page(home)
page.run()
