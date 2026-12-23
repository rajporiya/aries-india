# -*- coding: utf-8 -*-
"""Option Strategy template: LongIronButterfly  (category: Butterfly_Condor - Butterfly / Condor)

Buy 1 ATM Put, Sell 1 OTM Put, Sell 1 OTM Call, Buy 1 ATM Call (Same Expiry).
  - Wings at ATM +/- `DepthofStrike` (1..10).
  - Four legs, simultaneous execution at entry time.

Exact strategy name in app / PDF: LongIronButterfly
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "LongIronButterfly"
CATEGORY = "Butterfly_Condor"
CATEGORY_NAME = "Butterfly / Condor"
DESCRIPTION = 'Buy 1 ATM Put, Sell 1 OTM Put, Sell 1 OTM Call, Buy 1 ATM Call (Same Expiry).'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY


class LongIronButterflyStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("CE", "ATM+D", "SELL", 1),
        LegSpec("PE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM-D", "SELL", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Volatile - reverse iron butterfly; profits on a large move away from ATM.', 'max_profit': 'Limited to (wing width - net debit).', 'max_loss': 'Limited to net debit paid (max near ATM at expiry).', 'breakeven': 'ATM + net debit; ATM - net debit.'}
    ConfigClass = Config


def create(**overrides):
    return LongIronButterflyStrategy(**overrides)
