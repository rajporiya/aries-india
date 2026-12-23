# -*- coding: utf-8 -*-
"""Option Strategy template: BullCallLadder  (category: Ladder_Coverd - Ladder / Covered)

Buy OTM Call, Sell ATM Call, Buy 1 more deep OTM Call.
  - `DeepStrike` is required and must be 2..10 (not 0, 1, -1).
  - Three CE legs in ladder ratio.

Exact strategy name in app / PDF: BullCallLadder
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "BullCallLadder"
CATEGORY = "Ladder_Coverd"
CATEGORY_NAME = "Ladder / Covered"
DESCRIPTION = 'Buy OTM Call, Sell ATM Call, Buy 1 more deep OTM Call.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    deep: float = 2.0


class BullCallLadderStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("CE", "ATM+D", "SELL", 1),
        LegSpec("CE", "ATM+DEEP", "SELL", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = True
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Bullish - expects a rise up to the middle strike.', 'max_profit': 'Limited to Depth width (minus net debit) near the middle strike.', 'max_loss': 'Unlimited above the highest strike; limited below ATM to net debit.', 'breakeven': 'Lower breakeven near ATM + net debit; upper breakeven above middle strike.'}
    ConfigClass = Config


def create(**overrides):
    return BullCallLadderStrategy(**overrides)
