# -*- coding: utf-8 -*-
"""Option Strategy template: LongCollar  (category: Collar_Ratio - Collar / Ratio)

Buy Future, buy an ATM Put, and sell an OTM Call.
  - Not listed in the backtest engine's 18-strategy payoff list (live platform only).

Exact strategy name in app / PDF: LongCollar
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "LongCollar"
CATEGORY = "Collar_Ratio"
CATEGORY_NAME = "Collar / Ratio"
DESCRIPTION = 'Buy Future, buy an ATM Put, and sell an OTM Call.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class LongCollarStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("FUT", "FUTURE", "BUY", 1),
        LegSpec("PE", "ATM", "BUY", 1),
        LegSpec("CE", "ATM+D", "SELL", 1),
    ]
    DEFAULT_PRESET = None          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Bullish with downside protection - capped upside, protected downside.', 'max_profit': 'Limited to (Call strike - futures entry) - net debit.', 'max_loss': 'Limited to (Futures entry - Put strike) + net debit.', 'breakeven': 'Futures entry + net debit (approx.).'}
    ConfigClass = Config


def create(**overrides):
    return LongCollarStrategy(**overrides)
