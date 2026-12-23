# -*- coding: utf-8 -*-
"""Pattern Strategy: CandlestickPattern  (MainStrategy = "Pattern", Strategy = "CandlestickPattern")

Detects candlestick formations on closed candles (ctx.candles, oldest -> newest).
Built-in detectors: Bullish/Bearish Engulfing, Hammer, Shooting Star, Morning Star,
Evening Star, Bullish/Bearish Harami, Three White Soldiers, Three Black Crows, Doji, Marubozu.
Pattern names on the live site come from GET /backend/Pattern/CandleStick.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Optional

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import Candle, MarketContext, Position, Side

NAME = "CandlestickPattern"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
MARKETWISE = ["All", "BullishCandlePattern", "BearishCandlePattern", "ContinuationCandlePattern"]
MIN_CANDLES = 2


# ---------------------------------------------------------------------------
# Detector registry: fn(candles) -> +1 bullish, -1 bearish, 0 none
# ---------------------------------------------------------------------------
DETECTORS: dict[str, Callable[[list], int]] = {}


def detector(*names):
    def deco(fn):
        for n in names:
            DETECTORS[n] = fn
        return fn
    return deco


def _body(c: Candle) -> float:
    return abs(c.close - c.open)


def _green(c: Candle) -> bool:
    return c.close > c.open


def _red(c: Candle) -> bool:
    return c.close < c.open


@detector("Bullish Engulfing")
def bullish_engulfing(candles: list) -> int:
    if len(candles) < 2:
        return 0
    p, c = candles[-2], candles[-1]
    if _red(p) and _green(c) and c.open <= p.close and c.close >= p.open:
        return 1
    return 0


@detector("Bearish Engulfing")
def bearish_engulfing(candles: list) -> int:
    if len(candles) < 2:
        return 0
    p, c = candles[-2], candles[-1]
    if _green(p) and _red(c) and c.open >= p.close and c.close <= p.open:
        return -1
    return 0


@detector("Hammer")
def hammer(candles: list) -> int:
    if len(candles) < 1:
        return 0
    c = candles[-1]
    rng = c.high - c.low
    if rng <= 0:
        return 0
    lower_wick = min(c.open, c.close) - c.low
    upper_wick = c.high - max(c.open, c.close)
    if lower_wick >= 2 * _body(c) and upper_wick <= 0.3 * rng:
        return 1
    return 0


@detector("Shooting Star")
def shooting_star(candles: list) -> int:
    if len(candles) < 1:
        return 0
    c = candles[-1]
    rng = c.high - c.low
    if rng <= 0:
        return 0
    lower_wick = min(c.open, c.close) - c.low
    upper_wick = c.high - max(c.open, c.close)
    if upper_wick >= 2 * _body(c) and lower_wick <= 0.3 * rng:
        return -1
    return 0


@detector("Morning Star")
def morning_star(candles: list) -> int:
    if len(candles) < 3:
        return 0
    a, b, c = candles[-3], candles[-2], candles[-1]
    if _red(a) and _body(b) <= 0.5 * _body(a) and _green(c) and c.close > (a.open + a.close) / 2:
        return 1
    return 0


@detector("Evening Star")
def evening_star(candles: list) -> int:
    if len(candles) < 3:
        return 0
    a, b, c = candles[-3], candles[-2], candles[-1]
    if _green(a) and _body(b) <= 0.5 * _body(a) and _red(c) and c.close < (a.open + a.close) / 2:
        return -1
    return 0


@detector("Bullish Harami")
def bullish_harami(candles: list) -> int:
    if len(candles) < 2:
        return 0
    p, c = candles[-2], candles[-1]
    if _red(p) and _green(c) and max(c.open, c.close) <= p.open and min(c.open, c.close) >= p.close:
        return 1
    return 0


@detector("Bearish Harami")
def bearish_harami(candles: list) -> int:
    if len(candles) < 2:
        return 0
    p, c = candles[-2], candles[-1]
    if _green(p) and _red(c) and min(c.open, c.close) >= p.open and max(c.open, c.close) <= p.close:
        return -1
    return 0


@detector("Three White Soldiers")
def three_white_soldiers(candles: list) -> int:
    if len(candles) < 3:
        return 0
    a, b, c = candles[-3], candles[-2], candles[-1]
    if _green(a) and _green(b) and _green(c) and c.close > b.close > a.close and b.open >= a.open and c.open >= b.open:
        return 1
    return 0


@detector("Three Black Crows")
def three_black_crows(candles: list) -> int:
    if len(candles) < 3:
        return 0
    a, b, c = candles[-3], candles[-2], candles[-1]
    if _red(a) and _red(b) and _red(c) and c.close < b.close < a.close and b.open <= a.open and c.open <= b.open:
        return -1
    return 0


@detector("Doji")
def doji(candles: list) -> int:
    if len(candles) < 1:
        return 0
    c = candles[-1]
    rng = c.high - c.low
    return 0 if rng <= 0 else (0 if _body(c) > 0.1 * rng else (1 if c.close >= c.open else -1))


@detector("Bullish Marubozu")
def bullish_marubozu(candles: list) -> int:
    if len(candles) < 1:
        return 0
    c = candles[-1]
    rng = c.high - c.low
    return 1 if rng > 0 and _green(c) and _body(c) >= 0.9 * rng else 0


@detector("Bearish Marubozu")
def bearish_marubozu(candles: list) -> int:
    if len(candles) < 1:
        return 0
    c = candles[-1]
    rng = c.high - c.low
    return -1 if rng > 0 and _red(c) and _body(c) >= 0.9 * rng else 0


@dataclass
class Config(PayloadMixin):
    strategy: str = NAME
    username: str = ""
    exchange: str = "NFO"
    instrument: str = "FUTIDX"
    symbol: str = "NIFTY"
    option_type: str = ""
    strike: str = ""
    expiry: str = "2026-12-24"
    expiry_type: str = "Weekly"
    timeframe: str = "5"
    marketwise: str = "All"
    pattern: str = "Bullish Engulfing"      # ETPattern
    trade_type: str = "BUY"                 # TType
    show_second: bool = False               # show2ndchart
    marketwise2: str = "All"
    pattern2: str = ""                      # ETPattern2
    trade_type2: str = "SELL"               # TType2
    ts_type: str = "Point"                  # TStype: Point | Percantage
    target: float = 25.0
    sl: float = 15.0
    qty: float = 1.0
    trade_count: int = 3
    max_profit: float = 0.0
    max_loss: float = 0.0
    entry_time: str = "09:20:00"
    exit_time: str = "15:15:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    reversal_exit: bool = True              # Reversalexit
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = ""
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "option_type": "Optiontype",
        "strike": "Strike", "expiry": "expirydata1", "expiry_type": "Expirytype",
        "timeframe": "Timeframe", "marketwise": "Marketwise", "pattern": "ETPattern",
        "trade_type": "TType", "show_second": "show2ndchart", "marketwise2": "Marketwise2",
        "pattern2": "ETPattern2", "trade_type2": "TType2", "ts_type": "TStype",
        "target": "Targetvalue", "sl": "Slvalue", "qty": "Quantity",
        "trade_count": "TradeCount", "max_profit": "Profit", "max_loss": "Loss",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "reversal_exit": "Reversalexit",
        "working_days": "WorkingDay", "group": "Group", "plan_name": "Planname",
        "service_end": "serendate",
    }

    def validate(self) -> list[str]:
        errs: list[str] = []
        errs += validate_required("Exchange", self.exchange)
        errs += validate_required("Symbol", self.symbol)
        errs += validate_required("Strategy", self.strategy)
        errs += validate_required("Timeframe", self.timeframe)
        errs += validate_required("ETPattern (pattern name)", self.pattern)
        errs += validate_required("TStype", self.ts_type)
        errs += validate_required("TType", self.trade_type)
        errs += validate_positive("Targetvalue", self.target)
        errs += validate_positive("Slvalue", self.sl)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        errs += validate_required("WorkingDay", self.working_days)
        if self.show_second and not self.pattern2:
            errs.append("Pattern Name 2 is required when the second chart entry is enabled")
        return errs


class CandlestickPatternStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Pattern"
    MAIN_STRATEGY = "Pattern"
    ConfigClass = Config

    def pattern_value(self, candles: list, pattern: str) -> int:
        fn = DETECTORS.get(pattern)
        return fn(candles) if fn else 0

    def _direction(self, value: int) -> int:
        if value == 0:
            return 0
        d = 1 if value > 0 else -1
        # trade_type: BUY follows the pattern direction, SELL fades it (contrarian)
        if str(self.config.trade_type).upper() == "SELL":
            d = -d
        return d

    def entry_signal(self, ctx: MarketContext) -> int:
        if len(ctx.candles) < MIN_CANDLES:
            return 0
        sig = self._direction(self.pattern_value(ctx.candles, self.config.pattern))
        if sig == 0 and self.config.show_second and self.config.pattern2:
            v2 = self.pattern_value(ctx.candles, self.config.pattern2)
            if v2 != 0:
                sig = 1 if v2 > 0 else -1
                if str(self.config.trade_type2).upper() == "SELL" and sig > 0:
                    sig = -1
        return sig

    def exit_reason(self, ctx: MarketContext, pos: Position):
        reason = super().exit_reason(ctx, pos)
        if reason:
            return reason
        c = self.config
        if c.reversal_exit and len(ctx.candles) >= MIN_CANDLES:
            sig = self._direction(self.pattern_value(ctx.candles, c.pattern))
            if (pos.side == Side.BUY and sig < 0) or (pos.side == Side.SELL and sig > 0):
                return "REVERSAL"
        return None


def create(**overrides):
    return CandlestickPatternStrategy(**overrides)
