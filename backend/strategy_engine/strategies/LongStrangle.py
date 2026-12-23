# -*- coding: utf-8 -*-
"""Option Strategy template: LongStrangle  (category: Straddle_Strangle - Straddle / Strangle)

Buy OTM Call & OTM Put with the same expiry but different strike prices.
  - Strike mode `Depth_of_Strike` selects OTM distance with `DepthofStrike`.
  - Same expiry for both legs.

Exact strategy name in app / PDF: LongStrangle
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "LongStrangle"
CATEGORY = "Straddle_Strangle"
CATEGORY_NAME = "Straddle / Strangle"
DESCRIPTION = 'Buy OTM Call & OTM Put with the same expiry but different strike prices.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class LongStrangleStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM+D", "BUY", 1),
        LegSpec("PE", "ATM-D", "BUY", 1),
    ]
    DEFAULT_PRESET = (30, 120)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Volatile - expects a large move in either direction.', 'max_profit': 'Unlimited on a large move beyond either breakeven.', 'max_loss': 'Limited to net premium paid.', 'breakeven': 'Upper strike + net premium; lower strike - net premium.'}
    ConfigClass = Config


def create(**overrides):
    return LongStrangleStrategy(**overrides)
