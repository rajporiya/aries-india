# -*- coding: utf-8 -*-
"""Scalping variant: Multi_Conditional  (MainStrategy = "NewScalping", Strategy = "Multi_Conditional")

FixedSM = "Single"   -> up to 3 lots opened together, each with its own target/sl (Target 1/2/3)
FixedSM = "Multiple" -> repeated re-entries with step-up sizing, repetition count and
                        Target Selection: Fixed Target | Entry Wise Target | Average Target | Entry Wise SL
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position, Side, move_value

NAME = "Multi_Conditional"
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
    position_type: str = "Single"                 # FixedSM: Single | Multiple
    entry_price: float = 25400.0
    entry_range: float = 25450.0
    lower_range: float = 25200.0
    higher_range: float = 25600.0
    ts_type: str = "Point"
    qty: float = 1.0                              # Quantity  (lot 1)
    qty2: float = 0.0                             # quantity2 (lot 2)
    qty3: float = 0.0                             # quantity3 (lot 3)
    target: float = 20.0                          # Targetvalue (Target 1)
    tgp2: float = 0.0                             # Target 2
    tgp3: float = 0.0                             # Target 3
    sl: float = 10.0                              # Slvalue (SL in Single / re-entry gap in Multiple)
    target_selection: str = "Fixed Target"        # Fixed Target | Entry Wise Target | Average Target | Entry Wise SL
    final_target: float = 0.0                     # FinalTarget (Entry Wise SL)
    repeat_count: int = 1                         # RepeatationCount
    stepup: int = 0                               # Step Up
    quantityselection: str = "Addition"           # Increment Type: Addition | Multiplication
    quantityvalue: float = 0.0                    # Increment Value
    hold_exit: str = "Hold"
    trade_count: int = 5
    max_profit: float = 0.0
    max_loss: float = 0.0
    cycle_profit: float = 0.0
    cycle_loss: float = 0.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    order_type: str = "Pending"
    rollover_tf: bool = False
    rollover_day: str = "0"
    rollover_time: str = "00:00:00"
    target_exit: bool = True
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_sig_FixedTarget_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "Strategy", "username": "Username", "exchange": "Exchange",
        "instrument": "Instrument", "symbol": "Symbol", "option_type": "Optiontype",
        "strike": "Strike", "scalp_type": "ScalpType", "expiry": "expirydata1",
        "expiry_type": "Expirytype", "trade_type": "TType", "position_type": "FixedSM",
        "entry_price": "EntryPrice", "entry_range": "EntryRange",
        "lower_range": "LowerRange", "higher_range": "HigherRange", "ts_type": "TStype",
        "qty": "Quantity", "qty2": "quantity2", "qty3": "quantity3",
        "target": "Targetvalue", "tgp2": "tgp2", "tgp3": "tgp3", "sl": "Slvalue",
        "target_selection": "targetselection", "final_target": "FinalTarget",
        "repeat_count": "RepeatationCount", "stepup": "stepup",
        "quantityselection": "quantityselection", "quantityvalue": "quantityvalue",
        "hold_exit": "HoldExit", "trade_count": "TradeCount",
        "max_profit": "Profit", "max_loss": "Loss",
        "cycle_profit": "cycleprofit", "cycle_loss": "cycleloss",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "order_type": "OrderType",
        "rollover_tf": "RolloverTF", "rollover_day": "RolloverDay", "rollover_time": "RolloverTime",
        "target_exit": "TargetExit", "working_days": "WorkingDay", "group": "Group",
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
        if self.position_type not in ("Single", "Multiple"):
            errs.append("Position Type (FixedSM) must be Single or Multiple")
        if self.entry_range <= self.entry_price:
            errs.append("First Trade Higher Range should be greater than First Trade Lower Range")
        if self.position_type == "Multiple":
            if (self.lower_range or self.higher_range) and self.higher_range <= self.lower_range:
                errs.append("Higher Range should be greater than Lower Range")
            if self.target_selection not in ("Fixed Target", "Entry Wise Target", "Average Target", "Entry Wise SL"):
                errs.append("Invalid Target Type")
            if self.repeat_count < 1:
                errs.append("Repetition Count must be at least 1")
            if self.stepup < 0:
                errs.append("Step Up cannot be negative")
            if self.quantityselection not in ("Addition", "Multiplication"):
                errs.append("Increment Type must be Addition or Multiplication")
        else:
            # Single mode: lot 2/3 must be paired with targets; targets ascending
            if self.qty2 == 0 and self.qty3 > 0:
                errs.append("Please Enter Lot 2 before Lot 3")
            if (self.qty2 > 0) != (self.tgp2 > 0):
                errs.append("Lot 2 and Target 2 must be provided together")
            if (self.qty3 > 0) != (self.tgp3 > 0):
                errs.append("Lot 3 and Target 3 must be provided together")
            if self.tgp2 and self.tgp2 <= self.target:
                errs.append("Target 2 must be greater than Target 1")
            if self.tgp3 and self.tgp3 <= self.tgp2:
                errs.append("Target 3 must be greater than Target 2")
        return errs


class MultiConditionalStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "Scalping"
    MAIN_STRATEGY = "NewScalping"
    ConfigClass = Config
    MAX_OPEN = 3

    # ------------------------------------------------------------ helpers
    def _in_band(self, price: float) -> bool:
        c = self.config
        lo, hi = sorted((float(c.entry_price), float(c.entry_range)))
        if not (lo <= price <= hi):
            return False
        if c.lower_range or c.higher_range:
            if not (float(c.lower_range) <= price <= float(c.higher_range)):
                return False
        return True

    def _next_qty(self, reentry_index: int) -> float:
        c = self.config
        base = float(c.qty)
        if c.position_type != "Multiple" or reentry_index <= 0 or c.stepup <= 0:
            return base
        batches = reentry_index // int(c.stepup)
        if c.quantityselection == "Multiplication":
            return base * (float(c.quantityvalue) ** batches) if c.quantityvalue else base
        return base + batches * float(c.quantityvalue)

    def entry_signal(self, ctx: MarketContext) -> int:
        return (1 if self.config.trade_type.upper() == "BUY" else -1) if self._in_band(ctx.price) else 0

    def build_entries(self, ctx: MarketContext, signal: int) -> list[Position]:
        c = self.config
        side = self.entry_side(signal)
        if c.position_type == "Single":
            out: list[Position] = []
            lots = [(float(c.qty), float(c.target)), (float(c.qty2), float(c.tgp2)), (float(c.qty3), float(c.tgp3))]
            for i, (q, t) in enumerate(lots):
                if q > 0:
                    out.append(Position(side=side, entry=ctx.price, qty=q, lot_index=i,
                                        target=t, stop=float(c.sl), meta={"signal": signal, "target_selection": "Single"}))
            return out
        # Multiple: one position per re-entry, step-up sizing
        idx = self.state.entries_today
        qty = self._next_qty(idx)
        target = float(c.final_target if (c.target_selection == "Entry Wise SL" and c.final_target) else c.target)
        return [Position(side=side, entry=ctx.price, qty=qty, lot_index=idx, target=target,
                         stop=float(c.sl), meta={"signal": signal, "target_selection": c.target_selection})]

    def exit_reason(self, ctx: MarketContext, pos: Position):
        c = self.config
        ts = c.ts_type
        # cycle profit / loss on the whole open basket
        if self.state.positions and (c.cycle_profit or c.cycle_loss):
            unreal = 0.0
            for p in self.state.positions:
                diff = (ctx.price - p.entry) if p.side == Side.BUY else (p.entry - ctx.price)
                unreal += diff * p.qty
            if c.cycle_profit and unreal >= c.cycle_profit:
                return "CYCLE_PROFIT"
            if c.cycle_loss and unreal <= -c.cycle_loss:
                return "CYCLE_LOSS"
        # Average Target: compare with average entry price across open positions
        if c.position_type == "Multiple" and c.target_selection == "Average Target" and self.state.positions:
            total_qty = sum(p.qty for p in self.state.positions)
            if total_qty > 0:
                avg_entry = sum(p.entry * p.qty for p in self.state.positions) / total_qty
                if move_value(avg_entry, ctx.price, pos.side, ts) >= float(c.target):
                    return "TARGET"
                if -move_value(avg_entry, ctx.price, pos.side, ts) >= float(c.sl):
                    return "STOPLOSS"
                return None
        reason = super().exit_reason(ctx, pos)
        if reason:
            return reason
        if c.hold_exit == "Exit" and not self._in_band(ctx.price):
            return "HOLD_EXIT"
        return None


def create(**overrides):
    return MultiConditionalStrategy(**overrides)
