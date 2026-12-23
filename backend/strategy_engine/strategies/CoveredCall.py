# -*- coding: utf-8 -*-
"""Option Strategy template: CoveredCall  (category: Ladder_Coverd - Ladder / Covered)

Buy Future & Sell an OTM Call.
  - Not listed in the backtest engine's 18-strategy payoff list (live platform only).
  - Futures leg uses `Exchange`/`Symbol`; option leg uses `DepthofStrike` OTM distance.

Exact strategy name in app / PDF: CoveredCall
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "CoveredCall"
CATEGORY = "Ladder_Coverd"
CATEGORY_NAME = "Ladder / Covered"
DESCRIPTION = 'Buy Future & Sell an OTM Call.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class CoveredCallStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("FUT", "FUTURE", "BUY", 1),
        LegSpec("CE", "ATM+D", "SELL", 1),
    ]
    DEFAULT_PRESET = None          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Moderately bullish / neutral - holds futures and sells calls against it.', 'max_profit': 'Limited to (Call strike - futures entry) + premium received.', 'max_loss': 'Large if futures fall (downside follows the futures position).', 'breakeven': 'Futures entry - premium received.'}
    ConfigClass = Config


def create(**overrides):
    return CoveredCallStrategy(**overrides)
