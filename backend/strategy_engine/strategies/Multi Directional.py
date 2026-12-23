# -*- coding: utf-8 -*-
"""Scalping variant: Multi Directional  (Strategy = "Multi Directional")

Two-sided range-entry scalping:
  - BUY when price moves above EntryRange (within HigherRange)
  - SELL when price moves below EntryPrice (within LowerRange)
  - target / re-entry gap in TStype units; HoldExit "Exit" closes when price returns inside the band
"""
from __future__ import annotations

from dataclasses import dataclass, field

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position, Side

NAME = "Multi Directional"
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
    entry_price: float = 25400.0
    entry_range: float = 25450.0
    lower_range: float = 25200.0
    higher_range: float = 25600.0
    ts_type: str = "Point"
    target: float = 20.0
    sl: float = 10.0
    hold_exit: str = "Hold"
    qty: float = 1.0
    trade_count: int = 3
    repeat_count: int = 3
    max_profit: float = 0.0
    max_loss: float = 0.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    order_type: str = "Pending"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_MULTI_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = OneDirMap = {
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
        if self.entry_range <= self.entry_price:
            errs.append("First Trade Higher Range should be greater than First Trade Lower Range")
        if (self.lower_range or self.higher_range) and self.higher_range <= self.lower_range:
            errs.append("Higher Range should be greater than Lower Range")
        if not self.hold_exit:
            errs.append("HoldExit is required")
        return errs


class MultiDirectionalStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Scalping"
    MAIN_STRATEGY = "Scalping"
    ConfigClass = Config

    def entry_signal(self, ctx: MarketContext) -> int:
        c = self.config
        price = ctx.price
        if price > c.entry_range and (not c.higher_range or price <= c.higher_range):
            return 1
        if price < c.entry_price and (not c.lower_range or price >= c.lower_range):
            return -1
        return 0

    def exit_reason(self, ctx: MarketContext, pos: Position):
        reason = super().exit_reason(ctx, pos)
        if reason:
            return reason
        c = self.config
        if c.hold_exit == "Exit":
            if pos.side == Side.BUY and ctx.price < c.entry_price:
                return "HOLD_EXIT"
            if pos.side == Side.SELL and ctx.price > c.entry_range:
                return "HOLD_EXIT"
        return None

    def can_enter(self, ctx: MarketContext) -> bool:
        c = self.config
        max_entries = int(c.repeat_count or c.trade_count)
        if self.state.entries_today >= max_entries:
            return False
        return super().can_enter(ctx)


def create(**overrides):
    return MultiDirectionalStrategy(**overrides)
