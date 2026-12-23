# -*- coding: utf-8 -*-
"""Option Strategy template: ShortShifting  (category: Shifting_FourLeg - Shifting / 4-Leg)

Sell ATM Call & ATM Put with the same strike price and expiry.
  - `ETPattern` forced to `Leg vice` on submit; `Shifting_Point` becomes `Targetvalue` in payload.
  - `DepthofStrike` carries `Shifting_Value` (number of shifts 1..5) on submit.
  - `StrikeType` hidden; auto-shift on point breach (`Shifting_Point`).

Exact strategy name in app / PDF: ShortShifting
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "ShortShifting"
CATEGORY = "Shifting_FourLeg"
CATEGORY_NAME = "Shifting / 4-Leg"
DESCRIPTION = 'Sell ATM Call & ATM Put with the same strike price and expiry.'


@dataclass
class Config(OptionConfig):
    strategy: str = NAME
    category: str = CATEGORY
    risk_handle: str = "Leg vice"
    strike_type: str = "Depth_of_Strike"
    depth: float = 0.0
    deep: float = 0.0
    shifting_point: float = 30.0
    shifting_value: int = 2
    exit_rule: str = "Normal"
    target: float = 30.0
    group: str = "Adm_NIFTY_SHIFT"


class ShortShiftingStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "SELL", 1),
        LegSpec("PE", "ATM", "SELL", 1),
    ]
    DEFAULT_PRESET = None          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = True
    RATIO = False
    PAYOFF = {'outlook': 'Neutral - short straddle that shifts strikes when the index moves by the shift point.', 'max_profit': 'Collects premium; closes / repositions as the market moves.', 'max_loss': 'Unlimited if not shifted in time; shift logic limits runaway loss.', 'breakeven': 'ATM +/- net premium of the current shifted position.'}
    ConfigClass = Config


def create(**overrides):
    return ShortShiftingStrategy(**overrides)
