# -*- coding: utf-8 -*-
"""Option Strategy template: LongStraddle  (category: Straddle_Strangle - Straddle / Strangle)

Buy ATM Call & ATM Put with the same strike price and expiry.
  - `Striketype` is hidden for Long/ShortStraddle (both legs are ATM).
  - `DepthofStrike` is not required (both legs use ATM).

Exact strategy name in app / PDF: LongStraddle
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "LongStraddle"
CATEGORY = "Straddle_Strangle"
CATEGORY_NAME = "Straddle / Strangle"
DESCRIPTION = 'Buy ATM Call & ATM Put with the same strike price and expiry.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    depth: float = 0.0
    deep: float = 0.0


class LongStraddleStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM", "BUY", 1),
    ]
    DEFAULT_PRESET = (30, 120)          # backtest engine preset: (SL %, Target %)
    STRADDLE = True
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Volatile - expects a big move either side of the ATM strike.', 'max_profit': 'Unlimited on a large move.', 'max_loss': 'Limited to net premium paid.', 'breakeven': 'ATM strike + net premium; ATM strike - net premium.'}
    ConfigClass = Config


def create(**overrides):
    return LongStraddleStrategy(**overrides)
