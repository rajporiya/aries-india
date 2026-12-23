# -*- coding: utf-8 -*-
"""Scalping variant: One Directional  (Strategy = "One Directional", MainStrategy = "Scalping" / "NewScalping")

Single-direction range-entry scalping:
  - BUY/SELL triggers when price enters EntryPrice..EntryRange (inside LowerRange..HigherRange)
  - target in TStype units (Point / Percentage); Slvalue is the re-entry gap in Multiple mode
  - HoldExit: "Exit" closes when price leaves the entry band
"""
from __future__ import annotations

from dataclasses import dataclass, field

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position, Side

NAME = "One Directional"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


@dataclass
class Config(PayloadMixin):
    strategy: str = NAME
    username: str = ""
    exchange: str = "NFO"
    instrument: str = "FUTIDX"
    symbol: str = "NIFTY"
    option_type: str = ""
    strike: str = ""
    scalp_type: str = "Strike"
    expiry: str = "2026-12-24"
    expiry_type: str = "Weekly"
    trade_type: str = "BUY"
    position_type: str = "Multiple"
    entry_price: float = 25400.0          # First Trade Lower Range
    entry_range: float = 25450.0          # First Trade Higher Range
    lower_range: float = 25200.0
    higher_range: float = 25600.0
    ts_type: str = "Point"                # Point | Percentage
    target: float = 20.0
    sl: float = 10.0
    hold_exit: str = "Hold"               # Hold | Exit
    qty: float = 1.0
    trade_count: int = 3
    repeat_count: int = 3                 # max re-entries (Multiple)
    max_profit: float = 0.0
    max_loss: float = 0.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    order_type: str = "Pending"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_ONE_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "option_type": "Optiontype",
        "strike": "Strike", "scalp_type": "ScalpType", "expiry": "expirydata1",
        "expiry_type": "Expirytype", "trade_type": "TType", "position_type": "FixedSM",
        "entry_price": "EntryPrice", "entry_range": "EntryRange",
        "lower_range": "LowerRange", "higher_range": "HigherRange", "ts_type": "TStype",
        "target": "Targetvalue", "sl": "Slvalue", "hold_exit": "HoldExit",
        "qty": "Quantity", "trade_count": "TradeCount", "repeat_count": "RepeatationCount",
        "max_profit": "Profit", "max_loss": "Loss", "entry_time": "EntryTime",
        "exit_time": "ExitTime", "exit_day": "ExitDay", "trade_execution": "TradeExecution",
        "order_type": "OrderType", "working_days": "WorkingDay", "group": "Group",
        "plan_name": "Planname", "service_end": "serendate",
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
        if self.position_type == "Multiple":
            if self.entry_range <= self.entry_price:
                errs.append("First Trade Higher Range should be greater than First Trade Lower Range")
            if (self.lower_range or self.higher_range) and self.higher_range <= self.lower_range:
                errs.append("Higher Range should be greater than Lower Range")
            if not self.hold_exit:
                errs.append("HoldExit is required")
        if self.trade_type.upper() not in ("BUY", "SELL"):
            errs.append("TType must be BUY or SELL")
        return errs


class OneDirectionalStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Scalping"
    MAIN_STRATEGY = "Scalping"
    ConfigClass = Config

    def _in_band(self, price: float) -> bool:
        c = self.config
        if c.entry_price or c.entry_range:
            lo, hi = sorted((float(c.entry_price), float(c.entry_range)))
            if not (lo <= price <= hi):
                return False
        if c.lower_range or c.higher_range:
            if not (float(c.lower_range) <= price <= float(c.higher_range)):
                return False
        return True

    def entry_signal(self, ctx: MarketContext) -> int:
        c = self.config
        if not self._in_band(ctx.price):
            return 0
        return 1 if c.trade_type.upper() == "BUY" else -1

    def exit_reason(self, ctx: MarketContext, pos: Position):
        reason = super().exit_reason(ctx, pos)
        if reason:
            return reason
        c = self.config
        if c.hold_exit == "Exit" and not self._in_band(ctx.price):
            return "HOLD_EXIT"
        return None

    def can_enter(self, ctx: MarketContext) -> bool:
        # in Multiple mode re-entries allowed while repeat_count permits (mapped to trade_count)
        c = self.config
        max_entries = int(c.repeat_count or c.trade_count) if c.position_type == "Multiple" else int(c.trade_count or 1)
        if self.state.entries_today >= max_entries:
            return False
        return super().can_enter(ctx)


def create(**overrides):
    return OneDirectionalStrategy(**overrides)
