# -*- coding: utf-8 -*-
"""Option Strategy template: BearPutSpread  (category: Spread - Spread)

Buy ATM Put & Sell OTM Put with the same expiry.
  - Strike mode `Depth_of_Strike`: long ATM put, short OTM put at ATM - Depth.

Exact strategy name in app / PDF: BearPutSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "BearPutSpread"
CATEGORY = "Spread"
CATEGORY_NAME = "Spread"
DESCRIPTION = 'Buy ATM Put & Sell OTM Put with the same expiry.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class BearPutSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("PE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM-D", "SELL", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Moderately Bearish - expects a decline to the lower strike.', 'max_profit': 'Limited to (Strike Difference - net debit).', 'max_loss': 'Limited to net debit paid.', 'breakeven': 'Higher strike - net debit.'}
    ConfigClass = Config


def create(**overrides):
    return BearPutSpreadStrategy(**overrides)
