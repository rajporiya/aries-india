# -*- coding: utf-8 -*-
"""Golden Strategy built-in mode: Super MACD DMI  (MainStrategy = "Golden Strategy", Strategy = "Super MACD DMI")

Built-in signal: MACD histogram momentum confirmed by DMI (ADX filter).
Single target / stop-loss only; no Group, strike type or TType input on the website.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, dmi, macd

NAME = "Super MACD DMI"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


@dataclass
class Config(PayloadMixin):
    strategy: str = NAME
    username: str = "Admin"
    exchange: str = "NFO"
    instrument: str = "FUTIDX"
    symbol: str = "NIFTY"
    market_type: str = "Option"
    expiry: str = "2026-12-24"
    expiry_type: str = "Weekly"
    ts_type: str = "Point"
    target: float = 25.0
    sl: float = 15.0
    qty: float = 1.0
    trade_count: int = 3
    max_profit: float = 1500.0
    max_loss: float = 1000.0
    adx_min: float = 20.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = ""
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "market_type": "MarketType",
        "expiry": "expirydata1", "expiry_type": "Expirytype", "ts_type": "TStype",
        "target": "Targetvalue", "sl": "Slvalue", "qty": "Quantity",
        "trade_count": "TradeCount", "max_profit": "Profit", "max_loss": "Loss",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "working_days": "WorkingDay",
        "group": "Group", "plan_name": "Planname", "service_end": "serendate",
    }

    def validate(self) -> list[str]:
        errs: list[str] = []
        errs += validate_required("Strategy", self.strategy)
        errs += validate_required("Symbol", self.symbol)
        errs += validate_positive("Targetvalue", self.target)
        errs += validate_positive("Slvalue", self.sl)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        errs += validate_required("WorkingDay", self.working_days)
        return errs


class SuperMACDDMIStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Golden / Indicator"
    MAIN_STRATEGY = "Golden Strategy"
    ConfigClass = Config

    def entry_signal(self, ctx: MarketContext) -> int:
        candles = ctx.candles
        if len(candles) < 35:
            return 0
        closes = [c.close for c in candles]
        highs = [c.high for c in candles]
        lows = [c.low for c in candles]
        _line, _sig, hist = macd(closes)
        pdi, mdi, adx = dmi(highs, lows, closes)
        if len(hist) < 3 or len(adx) < 3:
            return 0
        adx_min = float(self.config.adx_min or 20.0)
        if hist[-1] > hist[-2] > 0 and pdi[-1] > mdi[-1] and adx[-1] > adx_min:
            return 1
        if hist[-1] < hist[-2] < 0 and mdi[-1] > pdi[-1] and adx[-1] > adx_min:
            return -1
        return 0


def create(**overrides):
    return SuperMACDDMIStrategy(**overrides)
