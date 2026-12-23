# -*- coding: utf-8 -*-
"""Option Strategy template: BearCallSpread  (category: Spread - Spread)

Sell ATM Call & Buy OTM Call with the same expiry.
  - LIVE OBSERVED on bot `brahmashtra` (NIFTY, weekly expiry, Target 20 / SL 20, Depth 1, Mock Trade).
  - Playbook text above is the exact live `Option_Detail` response.

Exact strategy name in app / PDF: BearCallSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "BearCallSpread"
CATEGORY = "Spread"
CATEGORY_NAME = "Spread"
DESCRIPTION = 'Sell ATM Call & Buy OTM Call with the same expiry.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class BearCallSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM+D", "SELL", 1),
        LegSpec("CE", "ATM+DEEP", "BUY", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Moderately Bearish - Expect stock to decline or stay below a level.', 'max_profit': 'Limited to Net Premium Received (if stock stays below lower strike).', 'max_loss': 'Limited to (Strike Difference - Net Premium Received) (if stock rises above higher strike).', 'breakeven': 'Lower Strike + Net Premium Received.'}
    ConfigClass = Config


def create(**overrides):
    return BearCallSpreadStrategy(**overrides)
