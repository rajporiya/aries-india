# -*- coding: utf-8 -*-
"""Option Strategy template: BullPutSpread  (category: Spread - Spread)

Sell ATM Put & Buy OTM Put with the same expiry.
  - `DepthofStrike` = short put distance, `DeepStrike` = long put protection distance (2..10).

Exact strategy name in app / PDF: BullPutSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "BullPutSpread"
CATEGORY = "Spread"
CATEGORY_NAME = "Spread"
DESCRIPTION = 'Sell ATM Put & Buy OTM Put with the same expiry.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    deep: float = 2.0


class BullPutSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("PE", "ATM-D", "SELL", 1),
        LegSpec("PE", "ATM-DEEP", "BUY", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = True
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Bullish / Neutral - expects the market to hold above the short put.', 'max_profit': 'Limited to net credit received.', 'max_loss': 'Limited to (Strike Difference - net credit).', 'breakeven': 'Short put strike - net credit.'}
    ConfigClass = Config


def create(**overrides):
    return BullPutSpreadStrategy(**overrides)
