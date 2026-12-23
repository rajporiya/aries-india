# -*- coding: utf-8 -*-
"""Option Strategy template: CoveredPut  (category: Ladder_Coverd - Ladder / Covered)

Sell Future & Sell an OTM Put.
  - Not listed in the backtest engine's 18-strategy payoff list (live platform only).

Exact strategy name in app / PDF: CoveredPut
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "CoveredPut"
CATEGORY = "Ladder_Coverd"
CATEGORY_NAME = "Ladder / Covered"
DESCRIPTION = 'Sell Future & Sell an OTM Put.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class CoveredPutStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("FUT", "FUTURE", "SELL", 1),
        LegSpec("PE", "ATM-D", "SELL", 1),
    ]
    DEFAULT_PRESET = None          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Moderately bearish / neutral - shorts futures and sells puts against it.', 'max_profit': 'Limited to (Futures entry - Put strike) + premium received.', 'max_loss': 'Large if futures rise.', 'breakeven': 'Futures entry + premium received.'}
    ConfigClass = Config


def create(**overrides):
    return CoveredPutStrategy(**overrides)
