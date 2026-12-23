# -*- coding: utf-8 -*-
"""Pattern Strategy: ChartingPattern  (MainStrategy = "Pattern", Strategy = "ChartingPattern")

Detects chart structures on candle series (ctx.candles, oldest -> newest).
Built-in detectors: Double Bottom / Double Top, Head and Shoulders / Inverse,
Ascending / Descending Triangle, Bullish / Bearish Flag, Cup and Handle, Breakout.
Pattern names on the live site come from GET /backend/Pattern/Charting.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import Candle, MarketContext, Position, Side

NAME = "ChartingPattern"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
MARKETWISE = ["All", "BullishChartingPattern", "BearishChartingPattern", "ContinuationChartingPattern"]
MIN_CANDLES = 10

DETECTORS: dict[str, Callable[[list], int]] = {}


def detector(*names):
    def deco(fn):
        for n in names:
            DETECTORS[n] = fn
        return fn
    return deco


def _closes(candles):
    return [c.close for c in candles]


def _pivots(values: list, left: int = 2, right: int = 2, mode: str = "low") -> list[int]:
    out = []
    for i in range(left, len(values) - right):
        win = values[i - left:i + right + 1]
        if mode == "low" and values[i] == min(win) and win.count(values[i]) == 1:
            out.append(i)
        if mode == "high" and values[i] == max(win) and win.count(values[i]) == 1:
            out.append(i)
    return out


@detector("Double Bottom")
def double_bottom(candles: list) -> int:
    if len(candles) < MIN_CANDLES:
        return 0
    lows = [c.low for c in candles[-40:]]
    pv = _pivots(lows, 2, 2, "low")
    if len(pv) < 2:
        return 0
    a, b = pv[-2], pv[-1]
    if abs(lows[a] - lows[b]) / max(lows[a], 1e-9) > 0.02:
        return 0
    neckline = max(c.high for c in candles[-40:][a:b + 1])
    return 1 if candles[-1].close > neckline else 0


@detector("Double Top")
def double_top(candles: list) -> int:
    if len(candles) < MIN_CANDLES:
        return 0
    highs = [c.high for c in candles[-40:]]
    pv = _pivots(highs, 2, 2, "high")
    if len(pv) < 2:
        return 0
    a, b = pv[-2], pv[-1]
    if abs(highs[a] - highs[b]) / max(highs[a], 1e-9) > 0.02:
        return 0
    neckline = min(c.low for c in candles[-40:][a:b + 1])
    return -1 if candles[-1].close < neckline else 0


@detector("Head and Shoulders")
def head_and_shoulders(candles: list) -> int:
    if len(candles) < 15:
        return 0
    highs = [c.high for c in candles[-60:]]
    pv = _pivots(highs, 2, 2, "high")
    if len(pv) < 3:
        return 0
    l, h, r = pv[-3], pv[-2], pv[-1]
    if highs[h] > highs[l] and highs[h] > highs[r] and abs(highs[l] - highs[r]) / max(highs[l], 1e-9) <= 0.05:
        neckline = min(c.low for c in candles[-60:][l:r + 1])
        if candles[-1].close < neckline:
            return -1
    return 0


@detector("Inverse Head and Shoulders")
def inverse_head_and_shoulders(candles: list) -> int:
    if len(candles) < 15:
        return 0
    lows = [c.low for c in candles[-60:]]
    pv = _pivots(lows, 2, 2, "low")
    if len(pv) < 3:
        return 0
    l, h, r = pv[-3], pv[-2], pv[-1]
    if lows[h] < lows[l] and lows[h] < lows[r] and abs(lows[l] - lows[r]) / max(lows[l], 1e-9) <= 0.05:
        neckline = max(c.high for c in candles[-60:][l:r + 1])
        if candles[-1].close > neckline:
            return 1
    return 0


@detector("Ascending Triangle")
def ascending_triangle(candles: list) -> int:
    if len(candles) < 12:
        return 0
    win = candles[-20:]
    highs = [c.high for c in win]
    lows = [c.low for c in win]
    resistance = max(highs[:-1])
    higher_lows = lows[-1] > lows[0] and min(lows[len(lows) // 2:-1]) > lows[0]
    return 1 if higher_lows and abs(highs[-1] - resistance) / max(resistance, 1e-9) <= 0.01 and candles[-1].close > resistance else 0


@detector("Descending Triangle")
def descending_triangle(candles: list) -> int:
    if len(candles) < 12:
        return 0
    win = candles[-20:]
    highs = [c.high for c in win]
    lows = [c.low for c in win]
    support = min(lows[:-1])
    lower_highs = highs[-1] < highs[0] and max(highs[len(highs) // 2:-1]) < highs[0]
    return -1 if lower_highs and abs(lows[-1] - support) / max(support, 1e-9) <= 0.01 and candles[-1].close < support else 0


@detector("Bullish Flag")
def bullish_flag(candles: list) -> int:
    if len(candles) < 12:
        return 0
    pole_start = candles[-12].open
    pole_top = max(c.high for c in candles[-12:-5])
    flag_low = min(c.low for c in candles[-5:])
    flag_high = max(c.high for c in candles[-5:-1])
    return 1 if (pole_top - pole_start) > 2 * (flag_high - flag_low) and candles[-1].close > flag_high else 0


@detector("Bearish Flag")
def bearish_flag(candles: list) -> int:
    if len(candles) < 12:
        return 0
    pole_start = candles[-12].open
    pole_low = min(c.low for c in candles[-12:-5])
    flag_high = max(c.high for c in candles[-5:])
    flag_low = min(c.low for c in candles[-5:-1])
    return -1 if (pole_start - pole_low) > 2 * (flag_high - flag_low) and candles[-1].close < flag_low else 0


@detector("Cup and Handle")
def cup_and_handle(candles: list) -> int:
    if len(candles) < 25:
        return 0
    win = candles[-30:]
    lows = [c.low for c in win]
    highs = [c.high for c in win]
    mid = len(win) // 2
    left_high = max(highs[:mid // 2 + 1])
    right_high = max(highs[-mid // 2:])
    cup_low = min(lows)
    handle_low = min(lows[-3:])
    return 1 if cup_low < min(left_high, right_high) * 0.98 and abs(left_high - right_high) / max(left_high, 1e-9) <= 0.03 and handle_low < right_high and candles[-1].close > right_high else 0


@detector("Breakout")
def breakout(candles: list) -> int:
    if len(candles) < 11:
        return 0
    prev = candles[-11:-1]
    hi = max(c.high for c in prev)
    lo = min(c.low for c in prev)
    if candles[-1].close > hi:
        return 1
    if candles[-1].close < lo:
        return -1
    return 0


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
    timeframe: str = "15"
    marketwise: str = "All"
    pattern: str = "Double Bottom"          # ETPattern
    trade_type: str = "BUY"                 # TType
    show_second: bool = False
    marketwise2: str = "All"
    pattern2: str = ""
    trade_type2: str = "SELL"
    ts_type: str = "Point"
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
    reversal_exit: bool = True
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
        errs += validate_positive("Targetvalue", self.target)
        errs += validate_positive("Slvalue", self.sl)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        errs += validate_required("WorkingDay", self.working_days)
        if self.show_second and not self.pattern2:
            errs.append("Pattern Name 2 is required when the second chart entry is enabled")
        return errs


class ChartingPatternStrategy(StrategyBase):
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
    return ChartingPatternStrategy(**overrides)
