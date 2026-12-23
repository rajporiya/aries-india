# -*- coding: utf-8 -*-
"""
StrategyBase + PayloadMixin: shared lifecycle for single-instrument strategies
(Scalping, Pattern, Golden/Indicator, ChartingPlatform).

Lifecycle handled by StrategyBase.on_tick(ctx):
  1. new-day rollover (resets entries_today, realized_pnl)
  2. exit checks for every open position via self.exit_reason(ctx, pos)
  3. daily MAX_PROFIT / MAX_LOSS caps -> square off
  4. auto square-off at config.exit_time
  5. entry checks: working day, time window, trade_count, MAX_OPEN -> self.entry_signal(ctx)
     -> self.build_entries(ctx, signal) -> ENTER intents

Subclasses normally only implement:
  - Config dataclass (with API field map for to_payload / from_payload)
  - entry_signal(ctx) -> +1 / -1 / 0
  - optional build_entries / exit_reason / lot_size / lot_target / lot_sl overrides
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Optional

from .core import (
    Action, MarketContext, OrderIntent, Position, Side, StrategyState,
    hms_to_seconds, in_time_window, move_value, working_day_ok,
)


class PayloadMixin:
    """Map a config dataclass <-> API payload using API_FIELD_MAP {config_attr: api_key}."""
    API_FIELD_MAP: dict = {}

    def to_payload(self) -> dict:
        out = {}
        for attr, api in self.API_FIELD_MAP.items():
            if hasattr(self, attr):
                out[api] = getattr(self, attr)
        return out

    @classmethod
    def from_payload(cls, payload: dict):
        kwargs = {}
        for attr, api in cls.API_FIELD_MAP.items():
            if api in payload:
                kwargs[attr] = payload[api]
        valid = {f for f in getattr(cls, "__dataclass_fields__", {})}
        kwargs = {k: v for k, v in kwargs.items() if k in valid}
        return cls(**kwargs)


class StrategyBase:
    NAME: str = ""                    # exact strategy name used by the app / PDF file
    FAMILY: str = ""                  # Scalping | Option Strategy | Pattern | Golden / Indicator | ChartingPlatform | Backtest
    MAIN_STRATEGY: str = ""           # MainStrategy value sent to the API
    API_NAME_FIELD: str = "Strategy"
    ConfigClass = None
    MAX_OPEN: int = 1

    def __init__(self, config=None, **overrides):
        if config is None:
            config = self.ConfigClass()
        if overrides:
            valid = {f for f in getattr(config, "__dataclass_fields__", {})}
            clean = {k: v for k, v in overrides.items() if k in valid}
            if clean:
                config = replace(config, **clean)
        self.config = config
        self.state = StrategyState()

    # ------------------------------------------------------------------ hooks
    def validate(self) -> list[str]:
        fn = getattr(self.config, "validate", None)
        return list(fn()) if callable(fn) else []

    def entry_signal(self, ctx: MarketContext) -> int:
        """+1 -> BUY side, -1 -> SELL side, 0 -> no entry."""
        return 0

    def exit_reason(self, ctx: MarketContext, pos: Position) -> Optional[str]:
        """Default target / stop check on pos.target and pos.stop (in config.ts_type units)."""
        ts = getattr(self.config, "ts_type", "Point")
        if pos.target:
            if move_value(pos.entry, ctx.price, pos.side, ts) >= pos.target:
                return "TARGET"
        if pos.stop:
            if -move_value(pos.entry, ctx.price, pos.side, ts) >= pos.stop:
                return "STOPLOSS"
        return None

    def lot_count(self) -> int:
        return 1

    def lot_size(self, lot_index: int) -> float:
        return float(getattr(self.config, "qty", 1.0))

    def lot_target(self, lot_index: int) -> float:
        return float(getattr(self.config, "target", 0.0) or 0.0)

    def lot_sl(self, lot_index: int) -> float:
        return float(getattr(self.config, "sl", 0.0) or 0.0)

    def entry_side(self, signal: int) -> Side:
        return Side.BUY if signal > 0 else Side.SELL

    def entry_reason(self, ctx: MarketContext, signal: int) -> str:
        return "SIGNAL"

    def entry_meta(self, ctx: MarketContext, signal: int) -> dict:
        return {"signal": signal}

    def build_entries(self, ctx: MarketContext, signal: int) -> list[Position]:
        """Default: one position with lot 0 sizing/target/sl."""
        side = self.entry_side(signal)
        pos = Position(
            side=side, entry=ctx.price, qty=self.lot_size(0), lot_index=0,
            target=self.lot_target(0), stop=self.lot_sl(0),
            meta=self.entry_meta(ctx, signal),
        )
        return [pos]

    def can_enter(self, ctx: MarketContext) -> bool:
        c = self.config
        if not working_day_ok(ctx.weekday, getattr(c, "working_days", [])):
            return False
        return in_time_window(ctx.time_str, c.entry_time, c.exit_time)

    # ------------------------------------------------------------ generic flow
    def reset_day(self):
        self.state.entries_today = 0
        self.state.realized_pnl = 0.0

    def _close(self, pos: Position, ctx: MarketContext, reason: str, intents: list, meta_extra: Optional[dict] = None):
        mult = float(pos.qty)
        pnl = ((ctx.price - pos.entry) if pos.side == Side.BUY else (pos.entry - ctx.price)) * mult
        self.state.realized_pnl += pnl
        meta = {"lot_index": pos.lot_index, "pnl": round(pnl, 4), **(meta_extra or {})}
        intents.append(OrderIntent(Action.EXIT, pos.side, pos.qty, ctx.price, reason, meta))
        if pos in self.state.positions:
            self.state.positions.remove(pos)

    def on_tick(self, ctx: MarketContext) -> list[OrderIntent]:
        c = self.config
        intents: list[OrderIntent] = []

        # 1) day rollover
        if self.state.day != ctx.date_str:
            self.state.day = ctx.date_str
            self.reset_day()

        # 2) exit checks
        for pos in list(self.state.positions):
            reason = self.exit_reason(ctx, pos)
            if reason:
                self._close(pos, ctx, reason, intents)

        # 3) daily profit / loss caps
        cap_reason = None
        max_profit = float(getattr(c, "max_profit", 0.0) or 0.0)
        max_loss = float(getattr(c, "max_loss", 0.0) or 0.0)
        if max_profit and self.state.realized_pnl >= max_profit:
            cap_reason = "MAX_PROFIT"
        elif max_loss and self.state.realized_pnl <= -max_loss:
            cap_reason = "MAX_LOSS"
        if cap_reason:
            for pos in list(self.state.positions):
                self._close(pos, ctx, cap_reason, intents)

        # 4) auto square-off at ExitTime
        if self.state.positions and hms_to_seconds(ctx.time_str) >= hms_to_seconds(c.exit_time):
            for pos in list(self.state.positions):
                self._close(pos, ctx, "TIME_EXIT", intents)

        # 5) entries
        if (
            not cap_reason
            and self.can_enter(ctx)
            and len(self.state.positions) < self.MAX_OPEN
            and self.state.entries_today < int(getattr(c, "trade_count", 1) or 1)
        ):
            sig = self.entry_signal(ctx)
            if sig:
                self.state.last_signal = sig
                new_positions = self.build_entries(ctx, sig)
                for pos in new_positions:
                    self.state.positions.append(pos)
                    intents.append(OrderIntent(
                        Action.ENTER, pos.side, pos.qty, pos.entry,
                        self.entry_reason(ctx, sig),
                        {"lot_index": pos.lot_index, **pos.meta},
                    ))
                if new_positions:
                    self.state.entries_today += 1

        return intents


# ---------------------------------------------------------------------------
# Trailing stop helper (used by Golden / Indicator templates with UseTSL)
# ---------------------------------------------------------------------------
def trailing_exit_reason(strategy, ctx: MarketContext, pos: Position) -> Optional[str]:
    """Target / original SL / trailing stop logic shared by TSL-enabled templates.

    pos.target, pos.stop, sl_movement, sl_shift are in config.ts_type units
    (Point or Percentage). pos.best stores the best favourable price seen.
    """
    c = strategy.config
    ts = getattr(c, "ts_type", "Point")
    if pos.best is None:
        pos.best = pos.entry
    if pos.side == Side.BUY:
        if ctx.price > pos.best:
            pos.best = ctx.price
    else:
        if ctx.price < pos.best:
            pos.best = ctx.price

    cur_move = move_value(pos.entry, ctx.price, pos.side, ts)
    best_move = move_value(pos.entry, pos.best, pos.side, ts)

    if pos.target and cur_move >= pos.target:
        return "TARGET"
    if pos.stop and -cur_move >= pos.stop:
        return "STOPLOSS"
    if getattr(c, "use_tsl", False):
        sl_movement = float(getattr(c, "sl_movement", 0.0) or 0.0)
        sl_shift = float(getattr(c, "sl_shift", 0.0) or 0.0)
        if sl_shift > 0 and best_move >= sl_movement:
            trail_level = best_move - sl_shift
            if cur_move <= trail_level:
                return "TRAILING_STOP"
    return None


# ---------------------------------------------------------------------------
# Shared validation helpers (mirroring the website rules)
# ---------------------------------------------------------------------------
def validate_time_window(entry: str, exit_: str, mc: bool = False) -> list[str]:
    errs = []
    lo = "09:00:00" if mc else "09:15:00"
    hi = "23:29:59" if mc else "15:29:59"
    if not entry:
        errs.append("EntryTime is required")
    elif entry < lo:
        errs.append(f"EntryTime must be after {lo}")
    if not exit_:
        errs.append("ExitTime is required")
    elif exit_ > hi:
        errs.append(f"ExitTime must be before {hi}")
    if entry and exit_ and hms_to_seconds(entry) >= hms_to_seconds(exit_):
        errs.append("ExitTime should be greater than EntryTime")
    return errs


def validate_positive(name: str, value) -> list[str]:
    try:
        if value is None or value == "" or float(value) <= 0:
            return [f"{name} must be greater than 0"]
    except Exception:
        return [f"{name} must be a number"]
    return []


def validate_required(name: str, value) -> list[str]:
    if value is None or value == "" or (isinstance(value, (list, dict)) and len(value) == 0):
        return [f"{name} is required"]
    return []
