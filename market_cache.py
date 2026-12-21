"""Keep one shared set of provider queues and last good observations across pages."""
import streamlit as st

from core.markets import MarketFeed


@st.cache_resource
def feed():
    return MarketFeed()
