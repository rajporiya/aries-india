# -*- coding: utf-8 -*-
"""Option Strategy template: ShortStrangle  (category: Straddle_Strangle - Straddle / Strangle)

Sell OTM Call & OTM Put with the same expiry but different strike prices.
  - Strike mode `Depth_of_Strike` with `DepthofStrike` (1..10 OTM steps).
  - Wider OTM distance reduces gamma risk.

Exact strategy name in app / PDF: ShortStrangle
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "ShortStrangle"
CATEGORY = "Straddle_Strangle"
CATEGORY_NAME = "Straddle / Strangle"
DESCRIPTION = 'Sell OTM Call & OTM Put with the same expiry but different strike prices.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class ShortStrangleStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM+D", "SELL", 1),
        LegSpec("PE", "ATM-D", "SELL", 1),
    ]
    DEFAULT_PRESET = (20, 60)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Neutral / range-bound - expects the index to stay between the strikes.', 'max_profit': 'Limited to net premium received.', 'max_loss': 'Unlimited if the market moves strongly beyond either strike.', 'breakeven': 'Upper strike + net premium; lower strike - net premium.'}
    ConfigClass = Config


def create(**overrides):
    return ShortStrangleStrategy(**overrides)
