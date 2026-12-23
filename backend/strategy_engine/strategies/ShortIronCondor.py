# -*- coding: utf-8 -*-
"""Option Strategy template: ShortIronCondor  (category: Butterfly_Condor - Butterfly / Condor)

Sell 1 OTM Put, Buy 1 Deep OTM Put, Buy 1 Deep OTM Call, Sell 1 OTM Call (Same Expiry).
  - `DepthofStrike` = inner strike, `DeepStrike` = outer wing (must not be 0, 1 or -1).
  - Source bundle leg-builder text for the outer put wing reads `ATM + {deep}` - verify against server.

Exact strategy name in app / PDF: ShortIronCondor
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "ShortIronCondor"
CATEGORY = "Butterfly_Condor"
CATEGORY_NAME = "Butterfly / Condor"
DESCRIPTION = 'Sell 1 OTM Put, Buy 1 Deep OTM Put, Buy 1 Deep OTM Call, Sell 1 OTM Call (Same Expiry).'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    deep: float = 2.0


class ShortIronCondorStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM+D", "SELL", 1),
        LegSpec("CE", "ATM+DEEP", "BUY", 1),
        LegSpec("PE", "ATM-D", "SELL", 1),
        LegSpec("PE", "ATM+DEEP_P", "BUY", 1),
    ]
    DEFAULT_PRESET = (25, 50)          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = True
    FOUR_LEG = False
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Neutral / range-bound - classic iron condor; profits if expiry stays between inner strikes.', 'max_profit': 'Limited to net credit received.', 'max_loss': 'Limited to (Deep - Depth strike width - net credit).', 'breakeven': 'Inner strikes adjusted by net credit.'}
    ConfigClass = Config


def create(**overrides):
    return ShortIronCondorStrategy(**overrides)
