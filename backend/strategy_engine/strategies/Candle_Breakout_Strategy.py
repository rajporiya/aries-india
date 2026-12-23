# -*- coding: utf-8 -*-
"""Golden / Indicator template: Candle_Breakout_Strategy  (MainStrategy = "Indicator")

Breaks above/below the high/low of the previous `no_of_candles` candles with an optional
`buffer` and optional `last_candle_color` filter. Trailing SL + ReversalExit enabled.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from strategy_engine.base import (
    PayloadMixin, StrategyBase, trailing_exit_reason, validate_positive,
    validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position

NAME = "Candle_Breakout_Strategy"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


@dataclass
class Config(PayloadMixin):
    strategy: str = NAME
    strategy_tag: str = "Breakout"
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
    timeframe_value: str = "5"
    trade_type: str = "BUY"
    ts_type: str = "Point"
    target: float = 20.0
    sl: float = 10.0
    qty: float = 1.0
    trade_count: int = 10
    max_profit: float = 1500.0
    max_loss: float = 1000.0
    use_tsl: bool = True
    sl_movement: float = 5.0
    sl_shift: float = 2.0
    reversal_exit: bool = True
    no_of_candles: int = 3
    buffer: float = 10.0
    last_candle_color: bool = True
    take_trade: str = "In_Direction"
    indicator_params: dict = field(default_factory=lambda: {
        "no_of_candles": 3, "buffer": 10.0, "last_candle_color": True, "TakeTrade": "In_Direction"})
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_CAN_DOS_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "strategy_tag": "StrategyTag", "username": "Username",
        "exchange": "Exchange", "instrument": "Instrument", "symbol": "Symbol",
        "market_type": "MarketType", "strike_type": "Striketype", "depth": "DepthofStrike",
        "lower_range": "LowerRange", "higher_range": "HigherRange", "expiry": "expirydata1",
        "expiry_type": "Expirytype", "timeframe_value": "TimeframeValue", "trade_type": "TType",
        "ts_type": "TStype", "target": "Targetvalue", "sl": "Slvalue", "qty": "Quantity",
        "trade_count": "TradeCount", "max_profit": "Profit", "max_loss": "Loss",
        "use_tsl": "UseTSL", "sl_movement": "SL_movement", "sl_shift": "SL_Shift",
        "reversal_exit": "ReversalExit", "indicator_params": "IndicatorParams",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "working_days": "WorkingDay", "group": "Group",
        "plan_name": "Planname", "service_end": "serendate",
    }

    def validate(self) -> list[str]:
        errs: list[str] = []
        errs += validate_required("Strategy", self.strategy)
        errs += validate_required("StrategyTag", self.strategy_tag)
        errs += validate_required("Symbol", self.symbol)
        errs += validate_required("Group", self.group)
        errs += validate_required("TimeframeValue", self.timeframe_value)
        errs += validate_positive("Targetvalue", self.target)
        errs += validate_positive("Slvalue", self.sl)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        errs += validate_required("WorkingDay", self.working_days)
        return errs


class CandleBreakoutStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Golden / Indicator"
    MAIN_STRATEGY = "Indicator"
    ConfigClass = Config

    def _params(self) -> dict:
        p = dict(self.config.indicator_params or {})
        p.setdefault("no_of_candles", self.config.no_of_candles)
        p.setdefault("buffer", self.config.buffer)
        p.setdefault("last_candle_color", self.config.last_candle_color)
        p.setdefault("TakeTrade", self.config.take_trade)
        return p

    def raw_signal(self, ctx: MarketContext) -> int:
        candles = ctx.candles
        p = self._params()
        n = int(p.get("no_of_candles", 3) or 3)
        buf = float(p.get("buffer", 0.0) or 0.0)
        if len(candles) < n + 1:
            return 0
        window = candles[-n - 1:-1]
        last = candles[-1]
        hi = max(c.high for c in window)
        lo = min(c.low for c in window)
        green = last.close >= last.open
        if last.close > hi + buf and (not p.get("last_candle_color", True) or green):
            return 1
        if last.close < lo - buf and (not p.get("last_candle_color", True) or not green):
            return -1
        return 0

    def entry_signal(self, ctx: MarketContext) -> int:
        raw = self.raw_signal(ctx)
        if self._params().get("TakeTrade") == "Opposite_Direction":
            raw = -raw
        return raw

    def exit_reason(self, ctx: MarketContext, pos: Position):
        reason = trailing_exit_reason(self, ctx, pos)
        if reason:
            return reason
        if self.config.reversal_exit:
            sig = self.entry_signal(ctx)
            if (pos.side.name == "BUY" and sig < 0) or (pos.side.name == "SELL" and sig > 0):
                return "REVERSAL"
        return None


def create(**overrides):
    return CandleBreakoutStrategy(**overrides)
