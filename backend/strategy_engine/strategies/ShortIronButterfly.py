# -*- coding: utf-8 -*-
"""Option Strategy template: ShortIronButterfly  (category: Butterfly_Condor - Butterfly / Condor)

Sell 1 ATM Put, Buy 1 OTM Put, Buy 1 OTM Call, Sell 1 ATM Call (Same Expiry).
  - Wings at ATM +/- `DepthofStrike` (1..10).

Exact strategy name in app / PDF: ShortIronButterfly
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "ShortIronButterfly"
CATEGORY = "Butterfly_Condor"
CATEGORY_NAME = "Butterfly / Condor"
DESCRIPTION = 'Sell 1 ATM Put, Buy 1 OTM Put, Buy 1 OTM Call, Sell 1 ATM Call (Same Expiry).'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class ShortIronButterflyStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "SELL", 1),
        LegSpec("CE", "ATM+D", "BUY", 1),
        LegSpec("PE", "ATM", "SELL", 1),
        LegSpec("PE", "ATM-D", "BUY", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Neutral - classic iron butterfly; profits if expiry pins near ATM.', 'max_profit': 'Limited to net credit received (max at ATM).', 'max_loss': 'Limited to (wing width - net credit).', 'breakeven': 'ATM + net credit; ATM - net credit.'}
    ConfigClass = Config


def create(**overrides):
    return ShortIronButterflyStrategy(**overrides)
