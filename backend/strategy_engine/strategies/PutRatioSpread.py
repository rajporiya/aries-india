# -*- coding: utf-8 -*-
"""Backtest engine template: PutRatioSpread

Buy 1 ATM Put & Sell 2 OTM Puts (1:2 ratio). Backtest-engine name; live form equivalent is RatioPutSpread.
Exact strategy name in app / PDF: PutRatioSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "PutRatioSpread"
CATEGORY = "Backtest"
CATEGORY_NAME = "Backtest template"
DESCRIPTION = 'Buy 1 ATM Put & Sell 2 OTM Puts (1:2 ratio). Backtest-engine name; live form equivalent is RatioPutSpread.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    strike_type: str = "Depth_of_Strike"


class PutRatioSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    FAMILY = "Backtest Engine (options)"
    MAIN_STRATEGY = "Backtest"
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("PE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM-D", "SELL", 2),
    ]
    DEFAULT_PRESET = (30, 80)          # backtest engine preset: (SL %, Target %)
    BACKTEST_ONLY = True
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = True
    PAYOFF = {'outlook': 'Moderately bearish / range-bound.', 'max_profit': 'Maximum near the short put strike.', 'max_loss': 'Unlimited below the short put strike (extra naked short put).', 'breakeven': 'ATM - net debit; lower breakeven below the short strike.'}
    ConfigClass = Config


def create(**overrides):
    return PutRatioSpreadStrategy(**overrides)
