"""Standalone Python CGEM compatibility and experimental physiology."""

from .engine import (
    CHANNELS,
    EXPERIMENTAL,
    REFERENCE,
    Simulation,
    Transition,
    simulate_profile,
    simulate_trace,
)
from .research import Oxygen, Research, Signal

__all__ = [
    "CHANNELS",
    "EXPERIMENTAL",
    "REFERENCE",
    "Oxygen",
    "Research",
    "Signal",
    "Simulation",
    "Transition",
    "simulate_profile",
    "simulate_trace",
]
