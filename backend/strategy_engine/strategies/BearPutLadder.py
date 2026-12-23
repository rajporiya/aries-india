# -*- coding: utf-8 -*-
"""Option Strategy template: BearPutLadder  (category: Ladder_Coverd - Ladder / Covered)

Sell ATM Put, Buy OTM Put, Buy 1 more deep OTM Put.
  - `DeepStrike` is required and must be 2..10 (not 0, 1, -1).
  - Three PE legs in ladder ratio.

Exact strategy name in app / PDF: BearPutLadder
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "BearPutLadder"
CATEGORY = "Ladder_Coverd"
CATEGORY_NAME = "Ladder / Covered"
DESCRIPTION = 'Sell ATM Put, Buy OTM Put, Buy 1 more deep OTM Put.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    deep: float = 2.0


class BearPutLadderStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("PE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM-D", "SELL", 1),
        LegSpec("PE", "ATM-DEEP", "SELL", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = True
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Bearish - expects a decline up to the middle strike.', 'max_profit': 'Limited to Depth width (minus net debit) near the middle strike.', 'max_loss': 'Unlimited below the lowest strike; limited above ATM to net debit.', 'breakeven': 'Approx. ATM - net debit and below the lower strike.'}
    ConfigClass = Config


def create(**overrides):
    return BearPutLadderStrategy(**overrides)
