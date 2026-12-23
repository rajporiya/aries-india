# -*- coding: utf-8 -*-
"""Option Strategy template: RatioPutSpread  (category: Collar_Ratio - Collar / Ratio)

Buy 1 ATM Put, Sell 2 OTM Puts (1:2 Ratio).
  - 1:2 leg ratio (buy 1 ATM, sell 2 OTM).
  - Backtest engine equivalent name: `PutRatioSpread` (preset 30 / 80).

Exact strategy name in app / PDF: RatioPutSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "RatioPutSpread"
CATEGORY = "Collar_Ratio"
CATEGORY_NAME = "Collar / Ratio"
DESCRIPTION = 'Buy 1 ATM Put, Sell 2 OTM Puts (1:2 Ratio).'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class RatioPutSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("PE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM-D", "SELL", 2),
    ]
    DEFAULT_PRESET = (30, 80)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = True
    PAYOFF = {'outlook': 'Moderately bearish / range-bound - expects the index to stall near the short put strike.', 'max_profit': 'Max near the short put strike.', 'max_loss': 'Unlimited below the short put strike (extra naked short put).', 'breakeven': 'ATM - net debit; lower breakeven below the short strike.'}
    ConfigClass = Config


def create(**overrides):
    return RatioPutSpreadStrategy(**overrides)
