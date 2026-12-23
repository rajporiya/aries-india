# -*- coding: utf-8 -*-
"""Backtest engine template: CallRatioSpread

Buy 1 ATM Call & Sell 2 OTM Calls (1:2 ratio). Backtest-engine name; live form equivalent is RatioCallSpread.
Exact strategy name in app / PDF: CallRatioSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "CallRatioSpread"
CATEGORY = "Backtest"
CATEGORY_NAME = "Backtest template"
DESCRIPTION = 'Buy 1 ATM Call & Sell 2 OTM Calls (1:2 ratio). Backtest-engine name; live form equivalent is RatioCallSpread.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    strike_type: str = "Depth_of_Strike"


class CallRatioSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    FAMILY = "Backtest Engine (options)"
    MAIN_STRATEGY = "Backtest"
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("CE", "ATM+D", "SELL", 2),
    ]
    DEFAULT_PRESET = (30, 80)          # backtest engine preset: (SL %, Target %)
    BACKTEST_ONLY = True
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = True
    PAYOFF = {'outlook': 'Moderately bullish / range-bound.', 'max_profit': 'Maximum near the short call strike.', 'max_loss': 'Unlimited above the short call strike (extra naked short call).', 'breakeven': 'ATM + net debit; upper breakeven above the short strike.'}
    ConfigClass = Config


def create(**overrides):
    return CallRatioSpreadStrategy(**overrides)
