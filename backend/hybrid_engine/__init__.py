"""Omniko Hybrid Decision Engine (Deterministic Algorithms + Optional Local AI).

Strict architectural separation:
- `deterministic.py`: Pure, zero-network, zero-token, <50ms explainable pipelines.
- `orchestrator.py`: Optional Local AI enrichment with graceful deterministic fallback.
- `router.py`: REST API endpoints (`/api/hybrid/insights`, `/api/hybrid/explain`).
"""
from . import deterministic, orchestrator, schemas

__all__ = ["deterministic", "orchestrator", "schemas"]
