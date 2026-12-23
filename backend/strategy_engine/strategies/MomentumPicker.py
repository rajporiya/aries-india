# -*- coding: utf-8 -*-
"""Golden Strategy sub-mode: MomentumPicker  (MainStrategy = "Golden Strategy", Strategy = "MomentumPicker")

3-lot momentum option strategy:
  - FirstOptiontype (First Trade Option Type) = CE | PE
  - lots 1..3 with targets 1..3 and SLs 1..3
  - re-entry mapping after target / stop-loss:
      CallExitTargettype, CallExitSltype, PutExitTargettype, PutExitSltype (CE | PE)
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


NAME = "MomentumPicker"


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
    first_option_type: str = "CE"                 # FirstOptiontype: CE | PE
    call_exit_target_type: str = "CE"             # CallExitTargettype
    call_exit_sl_type: str = "PE"                 # CallExitSltype
    put_exit_target_type: str = "PE"              # PutExitTargettype
    put_exit_sl_type: str = "CE"                  # PutExitSltype
    qty: float = 1.0                              # Quantity  (lot 1)
    qty1: float = 1.0                             # Quantity1 (lot 2)
    qty2: float = 1.0                             # Quantity2 (lot 3)
    target: float = 20.0
    sl: float = 10.0
    target1: float = 40.0
    sl1: float = 15.0
    target2: float = 60.0
    sl2: float = 20.0
    trade_count: int = 5
    no_of_entry: int = 1
    max_profit: float = 1500.0
    max_loss: float = 1000.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_MP_DOS_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "market_type": "MarketType",
        "strike_type": "Striketype", "depth": "DepthofStrike", "lower_range": "LowerRange",
        "higher_range": "HigherRange", "expiry": "expirydata1", "expiry_type": "Expirytype",
        "trade_type": "TType", "ts_type": "TStype", "first_option_type": "FirstOptiontype",
        "call_exit_target_type": "CallExitTargettype", "call_exit_sl_type": "CallExitSltype",
        "put_exit_target_type": "PutExitTargettype", "put_exit_sl_type": "PutExitSltype",
        "qty": "Quantity", "qty1": "Quantity1", "qty2": "Quantity2",
        "target": "Targetvalue", "sl": "Slvalue", "target1": "Targetvalue1", "sl1": "Slvalue1",
        "target2": "Targetvalue2", "sl2": "Slvalue2", "trade_count": "TradeCount",
        "no_of_entry": "NoofEntry", "max_profit": "Profit", "max_loss": "Loss",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "working_days": "WorkingDay", "group": "Group",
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
        errs += validate_required("WorkingDay", self.working_days)
        for nm, val in (("FirstOptiontype", self.first_option_type),
                        ("CallExitTargettype", self.call_exit_target_type),
                        ("CallExitSltype", self.call_exit_sl_type),
                        ("PutExitTargettype", self.put_exit_target_type),
                        ("PutExitSltype", self.put_exit_sl_type)):
            if val not in ("CE", "PE"):
                errs.append(f"{nm} must be CE or PE")
        if (self.qty1 > 0) != (self.target1 > 0 and self.sl1 > 0):
            errs.append("Quantity1 > 0 requires Targetvalue1 and Slvalue1 (zero lot -> zero target/SL)")
        if (self.qty2 > 0) != (self.target2 > 0 and self.sl2 > 0):
            errs.append("Quantity2 > 0 requires Targetvalue2 and Slvalue2 (zero lot -> zero target/SL)")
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


class MomentumPickerStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Golden / Indicator"
    MAIN_STRATEGY = "Golden Strategy"
    ConfigClass = Config
    MAX_OPEN = 3

    def __init__(self, config=None, **overrides):
        super().__init__(config, **overrides)
        self.next_option_type = None

    def lot_count(self) -> int:
        return 3

    def lot_size(self, lot_index: int) -> float:
        return float(self.config.lots[lot_index % 3])

    def lot_target(self, lot_index: int) -> float:
        return float(self.config.targets[lot_index % 3])

    def lot_sl(self, lot_index: int) -> float:
        return float(self.config.sls[lot_index % 3])

    def _reentry_map(self, option_type: str, reason: str) -> str:
        c = self.config
        return {
            ("CE", "TARGET"): c.call_exit_target_type,
            ("CE", "STOPLOSS"): c.call_exit_sl_type,
            ("PE", "TARGET"): c.put_exit_target_type,
            ("PE", "STOPLOSS"): c.put_exit_sl_type,
        }.get((option_type, reason), option_type)

    def entry_option_type(self, signal: int) -> str:
        if self.next_option_type:
            return self.next_option_type
        if self.state.entries_today == 0:
            return self.config.first_option_type
        return "CE" if signal > 0 else "PE"

    def entry_side(self, signal: int) -> Side:
        # option buying: both CE and PE legs are BUY on option premium
        return Side.BUY if signal > 0 or signal < 0 else Side.BUY

    def entry_signal(self, ctx: MarketContext) -> int:
        candles = ctx.candles
        if len(candles) < 3:
            return 0
        prev = candles[-3:-1]
        hi = max(c.high for c in prev)
        lo = min(c.low for c in prev)
        last = candles[-1].close
        if last > hi:
            return 1
        if last < lo:
            return -1
        return 0

    def build_entries(self, ctx: MarketContext, signal: int) -> list[Position]:
        c = self.config
        idx = self.state.entries_today % 3
        qty = float(c.lots[idx])
        if qty <= 0:
            idx, qty = 0, float(c.qty)
        opt = self.entry_option_type(signal)
        self.next_option_type = None
        return [Position(side=Side.BUY, entry=ctx.price, qty=qty, lot_index=idx,
                         target=float(c.targets[idx]), stop=float(c.sls[idx]),
                         meta={"signal": signal, "option_type": opt})]

    def exit_reason(self, ctx: MarketContext, pos: Position):
        reason = super().exit_reason(ctx, pos)
        if reason in ("TARGET", "STOPLOSS"):
            opt = pos.meta.get("option_type", self.config.first_option_type)
            self.next_option_type = self._reentry_map(opt, reason)
        return reason

    def can_enter(self, ctx: MarketContext) -> bool:
        if self.state.entries_today >= int(self.config.trade_count or 1):
            return False
        return super().can_enter(ctx)


def create(**overrides):
    return MomentumPickerStrategy(**overrides)
