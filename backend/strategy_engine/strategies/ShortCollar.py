# -*- coding: utf-8 -*-
"""Option Strategy template: ShortCollar  (category: Collar_Ratio - Collar / Ratio)

Sell Future, buy an ATM Call, and sell an OTM Put.
  - Not listed in the backtest engine's 18-strategy payoff list (live platform only).

Exact strategy name in app / PDF: ShortCollar
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "ShortCollar"
CATEGORY = "Collar_Ratio"
CATEGORY_NAME = "Collar / Ratio"
DESCRIPTION = 'Sell Future, buy an ATM Call, and sell an OTM Put.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class ShortCollarStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("FUT", "FUTURE", "SELL", 1),
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM-D", "SELL", 1),
    ]
    DEFAULT_PRESET = None          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Bearish with upside protection - capped downside, protected upside.', 'max_profit': 'Limited to (Futures entry - Put strike) - net debit.', 'max_loss': 'Limited to (Call strike - Futures entry) + net debit.', 'breakeven': 'Futures entry - net debit (approx.).'}
    ConfigClass = Config


def create(**overrides):
    return ShortCollarStrategy(**overrides)
