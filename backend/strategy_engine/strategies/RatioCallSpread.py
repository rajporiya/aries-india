# -*- coding: utf-8 -*-
"""Option Strategy template: RatioCallSpread  (category: Collar_Ratio - Collar / Ratio)

Buy 1 ATM Call, Sell 2 OTM Calls (1:2 Ratio).
  - 1:2 leg ratio (buy 1 ATM, sell 2 OTM).
  - Backtest engine equivalent name: `CallRatioSpread` (preset 30 / 80).

Exact strategy name in app / PDF: RatioCallSpread
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "RatioCallSpread"
CATEGORY = "Collar_Ratio"
CATEGORY_NAME = "Collar / Ratio"
DESCRIPTION = 'Buy 1 ATM Call, Sell 2 OTM Calls (1:2 Ratio).'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class RatioCallSpreadStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("CE", "ATM+D", "SELL", 2),
    ]
    DEFAULT_PRESET = (30, 80)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = True
    PAYOFF = {'outlook': 'Moderately bullish / range-bound - expects the index to stall near the short strike.', 'max_profit': 'Max near the short call strike; limited on the upside until that point.', 'max_loss': 'Unlimited above the short call strike (naked extra short call).', 'breakeven': 'ATM + net debit; upper breakeven above the short strike.'}
    ConfigClass = Config


def create(**overrides):
    return RatioCallSpreadStrategy(**overrides)
