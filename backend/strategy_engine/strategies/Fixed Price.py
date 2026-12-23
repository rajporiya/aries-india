# -*- coding: utf-8 -*-
"""Scalping variant: Fixed Price  (Strategy = "Fixed Price")

Absolute fixed price levels:
  BUY : low < high < target  and  stop_loss < low
  SELL: target < low          and  stop_loss > high
TStype and HoldExit are not used in this variant.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position, Side

NAME = "Fixed Price"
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
    entry_price: float = 25400.0          # Lowest Price (First Trade Lower Range)
    entry_range: float = 25450.0          # Highest Price (First Trade Higher Range)
    target: float = 25650.0               # fixed target price
    sl: float = 25300.0                   # fixed stop-loss price
    hold_exit: str = ""
    qty: float = 1.0
    trade_count: int = 3
    max_profit: float = 0.0
    max_loss: float = 0.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    order_type: str = "Pending"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_FIXED_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "option_type": "Optiontype",
        "strike": "Strike", "scalp_type": "ScalpType", "expiry": "expirydata1",
        "expiry_type": "Expirytype", "trade_type": "TType", "position_type": "FixedSM",
        "entry_price": "EntryPrice", "entry_range": "EntryRange", "target": "Targetvalue",
        "sl": "Slvalue", "hold_exit": "HoldExit", "qty": "Quantity",
        "trade_count": "TradeCount", "max_profit": "Profit", "max_loss": "Loss",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "order_type": "OrderType",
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
        if self.trade_type.upper() == "BUY":
            if self.entry_range <= self.entry_price:
                errs.append("Higher Price should be greater than Lower Price")
            if self.target <= self.entry_range:
                errs.append("Target should be greater than Higher Price")
            if self.sl >= self.entry_price:
                errs.append("Stoploss should be smaller than Lower Price")
        else:
            if self.target >= self.entry_price:
                errs.append("Target should be smaller than Lower Price")
            if self.sl <= self.entry_range:
                errs.append("Stoploss should be greater than Higher Price")
        return errs


class FixedPriceStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Scalping"
    MAIN_STRATEGY = "Scalping"
    ConfigClass = Config

    def entry_signal(self, ctx: MarketContext) -> int:
        c = self.config
        if c.entry_price <= ctx.price <= c.entry_range:
            return 1 if c.trade_type.upper() == "BUY" else -1
        return 0

    def exit_reason(self, ctx: MarketContext, pos: Position):
        c = self.config
        if pos.side == Side.BUY:
            if ctx.price >= c.target:
                return "TARGET"
            if ctx.price <= c.sl:
                return "STOPLOSS"
        else:
            if ctx.price <= c.target:
                return "TARGET"
            if ctx.price >= c.sl:
                return "STOPLOSS"
        return None


def create(**overrides):
    return FixedPriceStrategy(**overrides)
