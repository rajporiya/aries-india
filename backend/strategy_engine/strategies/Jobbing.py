# -*- coding: utf-8 -*-
"""Golden Strategy sub-mode: Jobbing  (MainStrategy = "Golden Strategy", Strategy = "Jobbing")

Repeated intraday entries: NoofEntry entries per trigger sequence with up to 3 lots,
each lot having its own target / stop-loss (Target 1/2/3, StopLoss 1/2/3).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

from strategy_engine.base import (
    PayloadMixin, StrategyBase, trailing_exit_reason, validate_positive,
    validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position, Side, bollinger, ema, rsi

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


NAME = "Jobbing"


@dataclass
class Config(PayloadMixin):
    strategy: str = NAME
    username: str = "Admin"
    exchange: str = "NFO"
    instrument: str = "FUTIDX"
    symbol: str = "NIFTY"
    market_type: str = "Option"
    strike_type: str = "Depth_of_Strike"
    depth: float = 1.0
    lower_range: float = 0.0
    higher_range: float = 0.0
    expiry: str = "2026-12-24"
    expiry_type: str = "Weekly"
    timeframe_value: str = "1"
    trade_type: str = "BUY"
    ts_type: str = "Point"
    no_of_entry: int = 3                          # NoofEntry
    qty: float = 1.0                              # Quantity  (lot 1)
    qty1: float = 1.0                             # Quantity1 (lot 2)
    qty2: float = 1.0                             # Quantity2 (lot 3)
    target: float = 10.0                          # Targetvalue  (target 1)
    sl: float = 8.0                               # Slvalue      (sl 1)
    target1: float = 20.0                         # Targetvalue1 (target 2)
    sl1: float = 12.0                             # Slvalue1     (sl 2)
    target2: float = 30.0                         # Targetvalue2 (target 3)
    sl2: float = 16.0                             # Slvalue2     (sl 3)
    trade_count: int = 10
    max_profit: float = 1500.0
    max_loss: float = 1000.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_JOB_DOS_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "market_type": "MarketType",
        "strike_type": "Striketype", "depth": "DepthofStrike", "lower_range": "LowerRange",
        "higher_range": "HigherRange", "expiry": "expirydata1", "expiry_type": "Expirytype",
        "trade_type": "TType", "ts_type": "TStype", "no_of_entry": "NoofEntry",
        "qty": "Quantity", "qty1": "Quantity1", "qty2": "Quantity2",
        "target": "Targetvalue", "sl": "Slvalue", "target1": "Targetvalue1", "sl1": "Slvalue1",
        "target2": "Targetvalue2", "sl2": "Slvalue2", "trade_count": "TradeCount",
        "max_profit": "Profit", "max_loss": "Loss", "entry_time": "EntryTime",
        "exit_time": "ExitTime", "exit_day": "ExitDay", "trade_execution": "TradeExecution",
        "working_days": "WorkingDay", "group": "Group", "plan_name": "Planname",
        "service_end": "serendate",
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
        errs += validate_required("WorkingDay", self.working_days)
        if int(self.no_of_entry or 0) < 1:
            errs.append("NoofEntry must be at least 1")
        # lot 2/3 pairing rules
        if (self.qty1 > 0) != (self.target1 > 0 and self.sl1 > 0):
            errs.append("Lot 2 (Quantity1) requires Targetvalue1 and Slvalue1; zero lot requires zero target/SL")
        if (self.qty2 > 0) != (self.target2 > 0 and self.sl2 > 0):
            errs.append("Lot 3 (Quantity2) requires Targetvalue2 and Slvalue2; zero lot requires zero target/SL")
        return errs

    @property
    def lots(self) -> list:
        return [self.qty, self.qty1, self.qty2]

    @property
    def targets(self) -> list:
        return [self.target, self.target1, self.target2]

    @property
    def sls(self) -> list:
        return [self.sl, self.sl1, self.sl2]


class JobbingStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Golden / Indicator"
    MAIN_STRATEGY = "Golden Strategy"
    ConfigClass = Config
    MAX_OPEN = 3

    def lot_count(self) -> int:
        return 3

    def lot_size(self, lot_index: int) -> float:
        return float(self.config.lots[lot_index % 3])

    def lot_target(self, lot_index: int) -> float:
        return float(self.config.targets[lot_index % 3])

    def lot_sl(self, lot_index: int) -> float:
        return float(self.config.sls[lot_index % 3])

    def entry_signal(self, ctx: MarketContext) -> int:
        candles = ctx.candles
        if len(candles) < 2:
            return 0
        a, b = candles[-2], candles[-1]
        if b.close > a.close and b.close >= b.open:
            return 1 if self.config.trade_type.upper() != "SELL" else -1
        if b.close < a.close and b.close <= b.open:
            return -1 if self.config.trade_type.upper() != "SELL" else 1
        return 0

    def build_entries(self, ctx: MarketContext, signal: int) -> list[Position]:
        c = self.config
        idx = self.state.entries_today % 3
        qty = float(c.lots[idx])
        if qty <= 0:
            idx = 0
            qty = float(c.qty)
        side = self.entry_side(signal)
        return [Position(side=side, entry=ctx.price, qty=qty, lot_index=idx,
                         target=float(c.targets[idx]), stop=float(c.sls[idx]),
                         meta={"signal": signal, "lot_index": idx, "no_of_entry": c.no_of_entry})]

    def can_enter(self, ctx: MarketContext) -> bool:
        if self.state.entries_today >= int(self.config.trade_count or 1):
            return False
        return super().can_enter(ctx)


def create(**overrides):
    return JobbingStrategy(**overrides)
