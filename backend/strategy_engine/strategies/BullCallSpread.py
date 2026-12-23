# -*- coding: utf-8 -*-
"""Option Strategy template: BullCallSpread  (category: Spread - Spread)

Buy ATM Call & Sell OTM Call with the same expiry.
  - Strike mode `Depth_of_Strike`: long ATM call, short OTM call at ATM + Depth.

Exact strategy name in app / PDF: BullCallSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "BullCallSpread"
CATEGORY = "Spread"
CATEGORY_NAME = "Spread"
DESCRIPTION = 'Buy ATM Call & Sell OTM Call with the same expiry.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class BullCallSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("CE", "ATM+D", "SELL", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Moderately Bullish - expects a rise to the upper strike.', 'max_profit': 'Limited to (Strike Difference - net debit).', 'max_loss': 'Limited to net debit paid.', 'breakeven': 'Lower strike + net debit.'}
    ConfigClass = Config


def create(**overrides):
    return BullCallSpreadStrategy(**overrides)
