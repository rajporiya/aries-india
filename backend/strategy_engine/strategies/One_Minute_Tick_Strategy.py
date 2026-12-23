# -*- coding: utf-8 -*-
"""Golden / Indicator template: One_Minute_Tick_Strategy  (MainStrategy = "Indicator")

Tick / 1-minute granular momentum breakout with a buffer. Timeframe selector is hidden on the
website for this template; UseTSL / SL_movement / SL_Shift are enabled, ReversalExit hidden.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from strategy_engine.base import (
    PayloadMixin, StrategyBase, trailing_exit_reason, validate_positive,
    validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position

NAME = "One_Minute_Tick_Strategy"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


@dataclass
class Config(PayloadMixin):
    strategy: str = NAME
    strategy_tag: str = "Tick"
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
    trade_type: str = "BUY"
    ts_type: str = "Point"
    target: float = 20.0
    sl: float = 10.0
    qty: float = 1.0
    trade_count: int = 10
    max_profit: float = 1500.0
    max_loss: float = 1000.0
    use_tsl: bool = True
    sl_movement: float = 4.0
    sl_shift: float = 2.0
    buffer: float = 2.0                           # IndicatorParams.buffer
    take_trade: str = "In_Direction"              # In_Direction | Opposite_Direction
    tick_window: int = 60
    indicator_params: dict = field(default_factory=lambda: {"buffer": 2.0, "TakeTrade": "In_Direction"})
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_ONE_DOS_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "strategy_tag": "StrategyTag", "username": "Username",
        "exchange": "Exchange", "instrument": "Instrument", "symbol": "Symbol",
        "market_type": "MarketType", "strike_type": "Striketype", "depth": "DepthofStrike",
        "lower_range": "LowerRange", "higher_range": "HigherRange", "expiry": "expirydata1",
        "expiry_type": "Expirytype", "trade_type": "TType", "ts_type": "TStype",
        "target": "Targetvalue", "sl": "Slvalue", "qty": "Quantity",
        "trade_count": "TradeCount", "max_profit": "Profit", "max_loss": "Loss",
        "use_tsl": "UseTSL", "sl_movement": "SL_movement", "sl_shift": "SL_Shift",
        "indicator_params": "IndicatorParams", "entry_time": "EntryTime",
        "exit_time": "ExitTime", "exit_day": "ExitDay", "trade_execution": "TradeExecution",
        "working_days": "WorkingDay", "group": "Group", "plan_name": "Planname",
        "service_end": "serendate",
    }

    def validate(self) -> list[str]:
        errs: list[str] = []
        errs += validate_required("Strategy", self.strategy)
        errs += validate_required("StrategyTag", self.strategy_tag)
        errs += validate_required("Symbol", self.symbol)
        errs += validate_required("Group", self.group)
        errs += validate_positive("Targetvalue", self.target)
        errs += validate_positive("Slvalue", self.sl)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        errs += validate_required("WorkingDay", self.working_days)
        return errs


class OneMinuteTickStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Golden / Indicator"
    MAIN_STRATEGY = "Indicator"
    ConfigClass = Config

    def _params(self) -> dict:
        p = dict(self.config.indicator_params or {})
        p.setdefault("buffer", self.config.buffer)
        p.setdefault("TakeTrade", self.config.take_trade)
        return p

    def raw_signal(self, ctx: MarketContext) -> int:
        closes = [c.close for c in ctx.candles][-int(self.config.tick_window or 60):]
        if len(closes) < 5:
            return 0
        buf = float(self._params().get("buffer", 2.0) or 0.0)
        last = closes[-1]
        prior = closes[:-1]
        if last > max(prior) - buf and last > closes[0]:
            return 1
        if last < min(prior) + buf and last < closes[0]:
            return -1
        return 0

    def entry_signal(self, ctx: MarketContext) -> int:
        raw = self.raw_signal(ctx)
        if self._params().get("TakeTrade") == "Opposite_Direction":
            raw = -raw
        return raw

    def exit_reason(self, ctx: MarketContext, pos: Position):
        return trailing_exit_reason(self, ctx, pos)


def create(**overrides):
    return OneMinuteTickStrategy(**overrides)
