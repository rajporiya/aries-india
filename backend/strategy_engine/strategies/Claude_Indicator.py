# -*- coding: utf-8 -*-
"""NEW clone strategy: Claude Indicator  (from Indicator.py)

Applied as a NEW strategy only — the original Indicator.py stays unchanged.
Generic indicator engine with the same 7 evaluator templates + fallback EMA crossover and
trailing stop-loss (UseTSL / SL_movement / SL_Shift) + optional reversal exit.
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

NAME = "Claude Indicator"

INDICATOR_TEMPLATES: dict[str, dict[str, Any]] = {
    "Candle_Breakout_Strategy": {"no_of_candles": 3, "buffer": 10.0, "last_candle_color": True, "TakeTrade": "In_Direction"},
    "Dual_Breakout_Strategy": {"no_of_candles": 5, "buffer": 5.0, "TakeTrade": "In_Direction"},
    "One_Minute_Tick_Strategy": {"buffer": 2.0, "TakeTrade": "In_Direction"},
    "Momentum_Picker": {"no_of_candles": 10, "buffer": 5.0, "TakeTrade": "In_Direction"},
    "RSI_Reversal": {"rsi_period": 14, "oversold": 30.0, "overbought": 70.0, "TakeTrade": "In_Direction"},
    "EMA_Crossover": {"fast": 9, "slow": 21, "TakeTrade": "In_Direction"},
    "Bollinger_Breakout": {"bb_period": 20, "bb_std": 2.0, "TakeTrade": "In_Direction"},
}

EVALUATORS: dict[str, Callable[[list, dict], int]] = {}


def evaluator(name: str):
    def deco(fn):
        EVALUATORS[name] = fn
        return fn
    return deco


@evaluator("Candle_Breakout_Strategy")
def candle_breakout(candles: list, p: dict) -> int:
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


@evaluator("Dual_Breakout_Strategy")
def dual_breakout(candles: list, p: dict) -> int:
    n = int(p.get("no_of_candles", 2) or 2)
    buf = float(p.get("buffer", 0.0) or 0.0)
    if len(candles) < n + 1:
        return 0
    window = candles[-n - 1:-1]
    last = candles[-1]
    hi = max(c.high for c in window) + buf
    lo = min(c.low for c in window) - buf
    if last.close > hi:
        return 1
    if last.close < lo:
        return -1
    return 0


@evaluator("One_Minute_Tick_Strategy")
def one_minute_tick(candles: list, p: dict) -> int:
    closes = [c.close for c in candles]
    if len(closes) < 5:
        return 0
    win = closes[-60:]
    buf = float(p.get("buffer", 2.0) or 0.0)
    last = win[-1]
    prior = win[:-1]
    if last > max(prior) + buf and last > win[0]:
        return 1
    if last < min(prior) - buf and last < win[0]:
        return -1
    return 0


@evaluator("Momentum_Picker")
def momentum_picker(candles: list, p: dict) -> int:
    closes = [c.close for c in candles]
    n = int(p.get("no_of_candles", 10) or 10)
    if len(closes) < n + 1:
        return 0
    fast = ema(closes, max(2, n // 2))
    slow = ema(closes, n)
    if fast[-1] > slow[-1] and fast[-2] <= slow[-2]:
        return 1
    if fast[-1] < slow[-1] and fast[-2] >= slow[-2]:
        return -1
    return 0


@evaluator("RSI_Reversal")
def rsi_reversal(candles: list, p: dict) -> int:
    closes = [c.close for c in candles]
    period = int(p.get("rsi_period", 14) or 14)
    vals = rsi(closes, period)
    if len(vals) < 2:
        return 0
    osold = float(p.get("oversold", 30.0) or 30.0)
    obought = float(p.get("overbought", 70.0) or 70.0)
    if vals[-2] <= osold < vals[-1]:
        return 1
    if vals[-2] >= obought > vals[-1]:
        return -1
    return 0


@evaluator("EMA_Crossover")
def ema_crossover(candles: list, p: dict) -> int:
    closes = [c.close for c in candles]
    fast_n = int(p.get("fast", 9) or 9)
    slow_n = int(p.get("slow", 21) or 21)
    if len(closes) < slow_n + 1:
        return 0
    f = ema(closes, fast_n)
    s = ema(closes, slow_n)
    if f[-1] > s[-1] and f[-2] <= s[-2]:
        return 1
    if f[-1] < s[-1] and f[-2] >= s[-2]:
        return -1
    return 0


@evaluator("Bollinger_Breakout")
def bollinger_breakout(candles: list, p: dict) -> int:
    closes = [c.close for c in candles]
    period = int(p.get("bb_period", 20) or 20)
    mult = float(p.get("bb_std", 2.0) or 2.0)
    upper, mid, lower = bollinger(closes, period, mult)
    if len(upper) < 2:
        return 0
    last = closes[-1]
    if closes[-2] <= upper[-2] and last > upper[-1]:
        return 1
    if closes[-2] >= lower[-2] and last < lower[-1]:
        return -1
    return 0


@dataclass
class Config(PayloadMixin):
    strategy_name: str = "Momentum_Picker"
    strategy_tag: str = "Momentum"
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
    custom_timeframe: str = ""
    trade_type: str = "BUY"
    ts_type: str = "Point"
    target: float = 20.0
    sl: float = 10.0
    qty: float = 1.0
    trade_count: int = 10
    no_of_entry: int = 1
    max_profit: float = 1500.0
    max_loss: float = 1000.0
    use_tsl: bool = True
    sl_movement: float = 5.0
    sl_shift: float = 2.0
    reversal_exit: bool = False
    indicator_params: dict = field(default_factory=dict)
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    order_type: str = "Pending"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_CLAUDE_IND_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    # NOTE: uses IndicatorStrategyName (not Strategy) so the catalog row's strategy name
    # ("Claude Indicator") never overwrites the selected indicator template.
    API_FIELD_MAP = {
        "strategy_name": "IndicatorStrategyName", "strategy_tag": "StrategyTag", "username": "Username",
        "exchange": "Exchange", "instrument": "Instrument", "symbol": "Symbol",
        "market_type": "MarketType", "strike_type": "Striketype", "depth": "DepthofStrike",
        "lower_range": "LowerRange", "higher_range": "HigherRange", "expiry": "expirydata1",
        "expiry_type": "Expirytype", "timeframe_value": "TimeframeValue",
        "custom_timeframe": "CustomTimeframe", "trade_type": "TType", "ts_type": "TStype",
        "target": "Targetvalue", "sl": "Slvalue", "qty": "Quantity",
        "trade_count": "TradeCount", "no_of_entry": "NoofEntry", "max_profit": "Profit",
        "max_loss": "Loss", "use_tsl": "UseTSL", "sl_movement": "SL_movement",
        "sl_shift": "SL_Shift", "reversal_exit": "ReversalExit",
        "indicator_params": "IndicatorParams", "entry_time": "EntryTime",
        "exit_time": "ExitTime", "exit_day": "ExitDay", "trade_execution": "TradeExecution",
        "order_type": "OrderType", "working_days": "WorkingDay", "group": "Group",
        "plan_name": "Planname", "service_end": "serendate",
    }

    def validate(self) -> list[str]:
        errs: list[str] = []
        errs += validate_required("IndicatorStrategyName", self.strategy_name)
        errs += validate_required("StrategyTag", self.strategy_tag)
        errs += validate_required("Symbol", self.symbol)
        errs += validate_positive("Targetvalue", self.target)
        errs += validate_positive("Slvalue", self.sl)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        errs += validate_required("WorkingDay", self.working_days)
        if (self.lower_range or self.higher_range) and self.higher_range <= self.lower_range:
            errs.append("Higher Range should be greater than Lower Range")
        return errs

    def timeframe(self) -> str:
        v = str(self.custom_timeframe if str(self.timeframe_value) == "Custom" else self.timeframe_value)
        digits = "".join(ch for ch in v if ch.isdigit())
        return f"{digits or '1'}M"


class ClaudeIndicatorStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Golden / Indicator"
    MAIN_STRATEGY = "Indicator"
    API_NAME_FIELD = "IndicatorStrategyName"
    ConfigClass = Config

    def params(self) -> dict:
        c = self.config
        p = dict(INDICATOR_TEMPLATES.get(c.strategy_name, {}))
        p.update(c.indicator_params or {})
        return p

    def raw_signal(self, ctx: MarketContext) -> int:
        c = self.config
        fn = EVALUATORS.get(c.strategy_name)
        if fn is not None:
            return fn(ctx.candles, self.params())
        closes = [x.close for x in ctx.candles]
        p = self.params()
        fast_n = int(p.get("fast", 9) or 9)
        slow_n = int(p.get("slow", 21) or 21)
        if len(closes) < slow_n + 1:
            return 0
        f = ema(closes, fast_n)
        s = ema(closes, slow_n)
        if f[-1] > s[-1] and f[-2] <= s[-2]:
            return 1
        if f[-1] < s[-1] and f[-2] >= s[-2]:
            return -1
        return 0

    def entry_signal(self, ctx: MarketContext) -> int:
        raw = self.raw_signal(ctx)
        if raw == 0:
            return 0
        if self.params().get("TakeTrade") == "Opposite_Direction":
            raw = -raw
        return raw

    def exit_reason(self, ctx: MarketContext, pos: Position):
        reason = trailing_exit_reason(self, ctx, pos)
        if reason:
            return reason
        c = self.config
        if c.reversal_exit:
            sig = self.entry_signal(ctx)
            if (pos.side == Side.BUY and sig < 0) or (pos.side == Side.SELL and sig > 0):
                return "REVERSAL"
        return None


def create(**overrides):
    return ClaudeIndicatorStrategy(**overrides)
