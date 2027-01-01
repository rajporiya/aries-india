# -*- coding: utf-8 -*-
"""Master Research product names as locally executable option strategies.

Products added:
  - HNI OPTION
  - MR100
  - PREMIUM OPTION
  - MR200

Important boundary:
The upstream Master Research site exposes these product names and research
signals, but not its proprietary signal-generation formula. These classes are a
local, paper-trading-compatible momentum-bias adaptation for the Aries engine.
They do not claim to reproduce the undisclosed upstream rules.

Behavior:
  - Uses synthetic/app candles already supplied by the engine worker.
  - BUY bias when the short-term average is at or above the medium-term average;
    SELL bias otherwise.
  - A positive momentum_threshold_points can require a minimum separation.
    Default 0 keeps the strategy active on the current session.
  - Target, stop-loss, trade count, and time window are controlled by config.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


@dataclass
class Config(PayloadMixin):
    strategy: str = "MR200"
    username: str = "admin"
    exchange: str = "NFO"
    instrument: str = "OPTIDX"
    symbol: str = "NIFTY"
    trade_type: str = "BUY"
    ts_type: str = "Point"
    qty: float = 1.0
    lot: float = 65.0
    target: float = 20.0
    sl: float = 10.0
    trade_count: int = 1
    max_profit: float = 0.0
    max_loss: float = 0.0
    momentum_threshold_points: float = 0.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:15:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Master Research"
    plan_name: str = ""
    service_end: str = "2027-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "trade_type": "TType",
        "ts_type": "TStype", "qty": "Quantity", "lot": "Lot",
        "target": "Targetvalue", "sl": "Slvalue", "trade_count": "TradeCount",
        "max_profit": "Profit", "max_loss": "Loss",
        "momentum_threshold_points": "MomentumThreshold",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "working_days": "WorkingDay",
        "group": "Group", "plan_name": "Planname", "service_end": "serendate",
    }

    def validate(self) -> list[str]:
        errs: list[str] = []
        errs += validate_required("Strategy", self.strategy)
        errs += validate_required("Symbol", self.symbol)
        errs += validate_required("Group", self.group)
        errs += validate_positive("Targetvalue", self.target)
        errs += validate_positive("Slvalue", self.sl)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        try:
            if float(self.momentum_threshold_points or 0.0) < 0:
                errs.append("MomentumThreshold cannot be negative")
        except (TypeError, ValueError):
            errs.append("MomentumThreshold must be numeric")
        return errs


class MasterResearchOptionStrategy(StrategyBase):
    """Momentum-bias local adaptation shared by the four Master Research products."""

    NAME = ""
    FAMILY = "Option Strategy"
    MAIN_STRATEGY = "Option Strategy"
    ConfigClass = Config
    MAX_OPEN = 1
    DESCRIPTION = (
        "Local paper-trading adaptation for a Master Research product name. "
        "Uses short-vs-medium candle momentum bias; upstream proprietary rules are not claimed."
    )

    def entry_signal(self, ctx: MarketContext) -> int:
        closes = [float(c.close) for c in (ctx.candles or []) if c.close is not None]
        if not closes:
            closes = [float(ctx.price or 0.0)]
        elif ctx.price:
            closes.append(float(ctx.price))

        fast_window = closes[-5:]
        slow_window = closes[-15:]
        fast_avg = sum(fast_window) / len(fast_window)
        slow_avg = sum(slow_window) / len(slow_window)
        spread = fast_avg - slow_avg

        try:
            threshold = float(self.config.momentum_threshold_points or 0.0)
        except (TypeError, ValueError):
            threshold = 0.0
        if abs(spread) < threshold:
            return 0
        return 1 if spread >= 0 else -1


class HNI_OPTION_Strategy(MasterResearchOptionStrategy):
    NAME = "HNI OPTION"
    DESCRIPTION = (
        "Master Research product name (NIFTY/BANKNIFTY options). Local momentum-bias paper "
        "adaptation; upstream proprietary signal rules were not disclosed."
    )


class MR100Strategy(MasterResearchOptionStrategy):
    NAME = "MR100"
    DESCRIPTION = (
        "Master Research product name (NIFTY/BANKNIFTY options). Local momentum-bias paper "
        "adaptation; upstream proprietary signal rules were not disclosed."
    )


class PREMIUM_OPTION_Strategy(MasterResearchOptionStrategy):
    NAME = "PREMIUM OPTION"
    DESCRIPTION = (
        "Master Research product name (NIFTY/BANKNIFTY options). Local momentum-bias paper "
        "adaptation; upstream proprietary signal rules were not disclosed."
    )


class MR200Strategy(MasterResearchOptionStrategy):
    NAME = "MR200"
    DESCRIPTION = (
        "Master Research product name (NIFTY/BANKNIFTY/SENSEX options). Local momentum-bias "
        "paper adaptation; upstream proprietary signal rules were not disclosed."
    )


def create(**overrides):
    return MR200Strategy(**overrides)
