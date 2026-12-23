# -*- coding: utf-8 -*-
"""Option Strategy template: ShortFourLegStretegy  (category: Shifting_FourLeg - Shifting / 4-Leg)

Sell 1 OTM Call, Buy 1 Deep OTM Call, Sell 1 OTM Put, Buy 1 Deep OTM Put (Same Expiry).
  - All 8 range fields required: `CEDepthLower/Higher`, `CEDeepLower/Higher`, `PEDepthLower/Higher`, `PEDeepLower/Higher`.
  - Ordering: CE main higher > CE main lower; PE main higher > PE main lower; hedge higher > hedge lower; hedge bounds outside main bounds.
  - `Group` (`Unique_ID`) is REQUIRED for four-leg templates.
  - Not in backtest engine list (live platform only).

Exact strategy name in app / PDF: ShortFourLegStretegy
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "ShortFourLegStretegy"
CATEGORY = "Shifting_FourLeg"
CATEGORY_NAME = "Shifting / 4-Leg"
DESCRIPTION = 'Sell 1 OTM Call, Buy 1 Deep OTM Call, Sell 1 OTM Put, Buy 1 Deep OTM Put (Same Expiry).'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    risk_handle: str = "Premium Addition"
    strike_type: str = "Depth_of_Strike"
    depth: float = 0.0
    deep: float = 0.0
    ce_depth_lower: float = 200.0
    ce_depth_higher: float = 300.0
    ce_deep_lower: float = 50.0
    ce_deep_higher: float = 100.0
    pe_depth_lower: float = 200.0
    pe_depth_higher: float = 300.0
    pe_deep_lower: float = 50.0
    pe_deep_higher: float = 100.0
    group: str = "Adm_NIFTY_FOURLEG"


class ShortFourLegStretegyStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "CE_MAIN", "SELL", 1),
        LegSpec("CE", "CE_HEDGE", "BUY", 1),
        LegSpec("PE", "PE_MAIN", "SELL", 1),
        LegSpec("PE", "PE_HEDGE", "BUY", 1),
    ]
    DEFAULT_PRESET = None          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = True
    SHIFTING = False
    RATIO = False
    PAYOFF = {'outlook': 'Range-bound (short four-leg / custom iron condor).', 'max_profit': 'Limited to net credit received.', 'max_loss': 'Limited to the hedge bounds (custom range widths).', 'breakeven': 'Between main and hedge strikes, adjusted by net credit.'}
    ConfigClass = Config


def create(**overrides):
    return ShortFourLegStretegyStrategy(**overrides)
