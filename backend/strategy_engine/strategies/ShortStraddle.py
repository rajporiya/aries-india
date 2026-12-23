# -*- coding: utf-8 -*-
"""Option Strategy template: ShortStraddle  (category: Straddle_Strangle - Straddle / Strangle)

Sell ATM Call & ATM Put with the same strike price and expiry.
  - `Striketype` is hidden for Long/ShortStraddle (both legs are ATM).
  - Default backtest example template (`ShortStraddle`) in the bundle.

Exact strategy name in app / PDF: ShortStraddle
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "ShortStraddle"
CATEGORY = "Straddle_Strangle"
CATEGORY_NAME = "Straddle / Strangle"
DESCRIPTION = 'Sell ATM Call & ATM Put with the same strike price and expiry.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    depth: float = 0.0
    deep: float = 0.0


class ShortStraddleStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "SELL", 1),
        LegSpec("PE", "ATM", "SELL", 1),
    ]
    DEFAULT_PRESET = (20, 60)          # backtest engine preset: (SL %, Target %)
    STRADDLE = True
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Neutral - expects the index to stay near the ATM strike.', 'max_profit': 'Limited to net premium received.', 'max_loss': 'Unlimited on a strong move either side.', 'breakeven': 'ATM strike + net premium; ATM strike - net premium.'}
    ConfigClass = Config


def create(**overrides):
    return ShortStraddleStrategy(**overrides)
