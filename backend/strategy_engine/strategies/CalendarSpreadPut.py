# -*- coding: utf-8 -*-
"""Backtest engine template: CalendarSpreadPut

Sell ATM Put (near expiry) & Buy ATM Put (far expiry) - same strike, different expiries.
Exact strategy name in app / PDF: CalendarSpreadPut
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "CalendarSpreadPut"
CATEGORY = "Backtest"
CATEGORY_NAME = "Backtest template"
DESCRIPTION = 'Sell ATM Put (near expiry) & Buy ATM Put (far expiry) - same strike, different expiries.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    strike_type: str = "Depth_of_Strike"


class CalendarSpreadPutStrategy(OptionStrategyBase):
    NAME = NAME
    FAMILY = "Backtest Engine (options)"
    MAIN_STRATEGY = "Backtest"
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("PE", "ATM|NEAR", "SELL", 1),
        LegSpec("PE", "ATM|FAR", "BUY", 1),
    ]
    DEFAULT_PRESET = (20, 50)          # backtest engine preset: (SL %, Target %)
    BACKTEST_ONLY = True
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = True
    PAYOFF = {'outlook': 'Neutral / time-decay calendar spread.', 'max_profit': 'Limited to net credit received if spot pins at the strike at near expiry.', 'max_loss': 'Can be large on a sharp move as the short near leg expires first.', 'breakeven': 'Strike +/- net credit/debit.'}
    ConfigClass = Config


def create(**overrides):
    return CalendarSpreadPutStrategy(**overrides)
