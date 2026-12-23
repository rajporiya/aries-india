# -*- coding: utf-8 -*-
"""Option Strategy template: LongShifting  (category: Shifting_FourLeg - Shifting / 4-Leg)

Buy ATM Call & ATM Put with the same strike price and expiry.
  - `ETPattern` forced to `Leg vice` on submit; `Shifting_Point` becomes `Targetvalue` in payload.
  - `DepthofStrike` carries `Shifting_Value` (number of shifts 1..5) on submit.
  - `StrikeType` hidden; auto-shift on point breach (`Shifting_Point`).

Exact strategy name in app / PDF: LongShifting
"""
from __future__ import annotations

from dataclasses import dataclass

from strategy_engine.option_base import LegSpec, OptionConfig, OptionStrategyBase

NAME = "LongShifting"
CATEGORY = "Shifting_FourLeg"
CATEGORY_NAME = "Shifting / 4-Leg"
DESCRIPTION = 'Buy ATM Call & ATM Put with the same strike price and expiry.'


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


class LongShiftingStrategy(OptionStrategyBase):
    NAME = NAME
    CATEGORY = CATEGORY
    CATEGORY_NAME = CATEGORY_NAME
    DESCRIPTION = DESCRIPTION
    LEGS = [
        LegSpec("CE", "ATM", "BUY", 1),
        LegSpec("PE", "ATM", "BUY", 1),
    ]
    DEFAULT_PRESET = None          # backtest engine preset: (SL %, Target %)
    STRADDLE = False
    REQUIRES_DEEP = False
    FOUR_LEG = False
    SHIFTING = True
    RATIO = False
    PAYOFF = {'outlook': 'Volatile - long straddle with strike-shifting on point breach.', 'max_profit': 'Large moves; shifts strikes to follow the market.', 'max_loss': 'Net premium paid / shift losses.', 'breakeven': 'ATM +/- net premium of the current shifted position.'}
    ConfigClass = Config


def create(**overrides):
    return LongShiftingStrategy(**overrides)
