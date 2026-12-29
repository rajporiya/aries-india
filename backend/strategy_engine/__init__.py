# -*- coding: utf-8 -*-
"""
strategy_engine - one Python file per strategy of tools.ariesindiaresearch.com.

Every file in `strategies/` is named EXACTLY like the strategy in the website / app
(and like its PDF), e.g.:
    strategies/BearCallSpread.py
    strategies/Multi_Conditional.py
    strategies/One Directional.py
    strategies/Super MACD DMI.py
    strategies/ChartingPlatform.py

Because some names contain spaces (or match Python keywords), load them through the
registry instead of `import`:

    from strategy_engine import create_strategy, get_strategy, list_strategies
    strat = create_strategy("BearCallSpread")
    print(strat.NAME, strat.FAMILY, strat.MAIN_STRATEGY)
    intents = strat.on_tick(ctx)

Run `python -m strategy_engine.demo` to execute every strategy on synthetic data.
"""
from __future__ import annotations

import importlib.util
import inspect
import os
import sys

from .core import (
    Action, Candle, MarketContext, OrderIntent, Position, Side, StrategyState,
    atr, bollinger, dmi, ema, hms_to_seconds, in_time_window, macd, move_value,
    round_to_step, rsi, sma, true_range, working_day_ok,
)
from .base import (
    PayloadMixin, StrategyBase, trailing_exit_reason, validate_positive,
    validate_required, validate_time_window,
)
from .option_base import LegSpec, OptionConfig, OptionStrategyBase

__all__ = [
    "Action", "Candle", "MarketContext", "OrderIntent", "Position", "Side", "StrategyState",
    "atr", "bollinger", "dmi", "ema", "hms_to_seconds", "in_time_window", "macd", "move_value",
    "round_to_step", "rsi", "sma", "true_range", "working_day_ok",
    "PayloadMixin", "StrategyBase", "trailing_exit_reason", "validate_positive",
    "validate_required", "validate_time_window", "LegSpec", "OptionConfig", "OptionStrategyBase",
    "STRATEGIES", "list_strategies", "get_strategy", "create_strategy", "strategy_info",
    "STRATEGIES_DIR", "ChartingSignal",
]

PKG_DIR = os.path.dirname(os.path.abspath(__file__))
STRATEGIES_DIR = os.path.join(PKG_DIR, "strategies")


def _load_module(path: str, file_name: str):
    stem = file_name[:-3]
    safe = "".join(ch if (ch.isalnum() or ch == "_") else "_" for ch in stem)
    mod_name = f"strategy_engine._loaded.{safe}"
    spec = importlib.util.spec_from_file_location(mod_name, path)
    if spec is None or spec.loader is None:
        raise ImportError(f"Cannot load strategy module from {path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = mod
    spec.loader.exec_module(mod)
    return mod_name, mod


def _discover() -> dict:
    registry: dict = {}
    if not os.path.isdir(STRATEGIES_DIR):
        return registry
    for fn in sorted(os.listdir(STRATEGIES_DIR)):
        if not fn.endswith(".py") or fn.startswith("_"):
            continue
        path = os.path.join(STRATEGIES_DIR, fn)
        mod_name, mod = _load_module(path, fn)
        rel = "strategies/" + fn
        for _, obj in inspect.getmembers(mod, inspect.isclass):
            if obj.__module__ != mod_name:
                continue
            if issubclass(obj, StrategyBase) and getattr(obj, "NAME", ""):
                obj._SOURCE_FILE = rel
                obj._SOURCE_NAME = fn
                registry[obj.NAME] = obj
    return registry


STRATEGIES: dict = _discover()


# ---------------------------------------------------------------------------
# New improved "Pro" strategy variants — applied as NEW strategies only.
# Original strategies stay completely unchanged. Each Pro variant uses:
#   - a higher profit exit target (1.5x) so profitable trades run further
#   - a tighter protective stop (0.7x) to limit losses
# (The execution worker additionally applies momentum-confirmed entries and
#  breakeven / trailing-stop profit locking for Pro strategies.)
# ---------------------------------------------------------------------------
from dataclasses import replace as _dc_replace  # noqa: E402


def _build_pro_variants(registry: dict) -> dict:
    out = {}
    for base_name, base_cls in list(registry.items()):
        if base_name.endswith(" Pro"):
            continue
        pro_name = base_name + " Pro"
        if pro_name in registry:
            continue

        class _ProStrategy(base_cls):
            NAME = pro_name
            DESCRIPTION = ("Pro variant of " + base_name +
                           " — improved entry/exit points for higher profit potential.")
            _BASE_STRATEGY = base_name
            _IS_PRO = True

            def __init__(self, config=None, **overrides):
                if config is None:
                    config = self.ConfigClass()
                try:
                    tuned = {}
                    if hasattr(config, "target"):
                        t = float(getattr(config, "target") or 0)
                        if t > 0:
                            tuned["target"] = round(t * 1.5, 4)
                    if hasattr(config, "sl"):
                        slv = float(getattr(config, "sl") or 0)
                        if slv > 0:
                            tuned["sl"] = round(slv * 0.7, 4)
                    if tuned:
                        config = _dc_replace(config, **tuned)
                except Exception:
                    pass
                super().__init__(config=config, **overrides)

        _ProStrategy.__name__ = base_cls.__name__.replace("Strategy", "ProStrategy")
        if _ProStrategy.__name__ == base_cls.__name__:
            _ProStrategy.__name__ = base_cls.__name__ + "Pro"
        _ProStrategy.__qualname__ = _ProStrategy.__name__
        out[pro_name] = _ProStrategy
    return out


try:
    for _pn, _pc in _build_pro_variants(dict(STRATEGIES)).items():
        STRATEGIES[_pn] = _pc
except Exception:
    pass

# convenience: ChartingSignal dataclass from strategies/ChartingPlatform.py
_chart_mod = sys.modules.get("strategy_engine._loaded.ChartingPlatform")
ChartingSignal = getattr(_chart_mod, "ChartingSignal", None)


def list_strategies() -> list[str]:
    """All exact strategy names (file name / cover title / app value)."""
    return list(STRATEGIES.keys())


def get_strategy(name: str):
    if name not in STRATEGIES:
        raise KeyError(f"Unknown strategy {name!r}. Known: {', '.join(list_strategies())}")
    return STRATEGIES[name]


def create_strategy(name: str, config=None, **overrides) -> StrategyBase:
    """Instantiate a strategy by its exact app name (e.g. 'BearCallSpread', 'Multi_Conditional')."""
    return STRATEGIES[name](config=config, **overrides)


def strategy_info(name: str) -> dict:
    cls = get_strategy(name)
    info = {
        "name": cls.NAME,
        "file": getattr(cls, "_SOURCE_FILE", ""),
        "family": cls.FAMILY,
        "main_strategy": cls.MAIN_STRATEGY,
        "api_name_field": cls.API_NAME_FIELD,
        "module": cls.__module__,
        "class": cls.__name__,
        "description": getattr(cls, "DESCRIPTION", ""),
    }
    if issubclass(cls, OptionStrategyBase):
        info["category"] = cls.CATEGORY
        info["category_name"] = cls.CATEGORY_NAME
        info["legs"] = [f"{l.side} {l.lots} x {l.option} {l.rule}" for l in cls.LEGS]
        info["backtest_preset"] = cls.DEFAULT_PRESET
        info["payoff"] = cls.PAYOFF
    return info
