# -*- coding: utf-8 -*-
"""Option Strategy template: LongIronCondor  (category: Butterfly_Condor - Butterfly / Condor)

Buy 1 OTM Put, Sell 1 Deep OTM Put, Sell 1 Deep OTM Call, Buy 1 OTM Call (Same Expiry).
  - `DepthofStrike` = inner strike (1..10), `DeepStrike` = outer strike (2..10, not 1).
  - `DeepStrike` must be greater than `DepthofStrike` in OTM steps.

Exact strategy name in app / PDF: LongIronCondor
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "LongIronCondor"
CATEGORY = "Butterfly_Condor"
CATEGORY_NAME = "Butterfly / Condor"
DESCRIPTION = 'Buy 1 OTM Put, Sell 1 Deep OTM Put, Sell 1 Deep OTM Call, Buy 1 OTM Call (Same Expiry).'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    deep: float = 2.0


class LongIronCondorStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM+D", "BUY", 1),
        LegSpec("CE", "ATM+DEEP", "SELL", 1),
        LegSpec("PE", "ATM-D", "BUY", 1),
        LegSpec("PE", "ATM-DEEP", "SELL", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = True
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Volatile - reverse iron condor; profits on a move beyond the inner strikes.', 'max_profit': 'Limited to (Deep - Depth strike width - net debit).', 'max_loss': 'Limited to net debit paid (max between inner strikes).', 'breakeven': 'Inner strikes +/- net debit (approx.).'}
    ConfigClass = Config


def create(**overrides):
    return LongIronCondorStrategy(**overrides)
