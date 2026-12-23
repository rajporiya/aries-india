# -*- coding: utf-8 -*-
"""
Shared engine for all Option Strategy multi-leg templates (and backtest-only templates).

Each template module subclasses OptionStrategyBase and only declares:
  - NAME, CATEGORY, DESCRIPTION, LEGS (list[LegSpec]), DEFAULT_PRESET, PAYOFF
  - flags: STRADDLE, REQUIRES_DEEP, FOUR_LEG, SHIFTING, BACKTEST_ONLY
The base class handles:
  - strike resolution (ATM / Depth / Deep / premium-range placeholders / calendar NEAR-FAR)
  - basket entry (ENTER intents for every leg with premium prices)
  - basket exit by risk handle: Future | Leg vice | Premium Addition (+ Cost to Cost rule)
  - shifting templates: auto re-center when |price - anchor| >= shifting_point (up to shifting_value)
  - daily profit / loss caps and auto square-off at exit_time
  - validation mirroring the website rules
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import ClassVar, Optional

from .base import PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window
from .core import (
    Action, MarketContext, OrderIntent, Side, hms_to_seconds, in_time_window,
    move_value, round_to_step, working_day_ok,
)

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


@dataclass
class LegSpec:
    option: str          # CE | PE | FUT
    rule: str            # ATM | ATM+D | ATM-D | ATM+DEEP | ATM-DEEP | ATM+DEEP_P
                         # ATM|NEAR | ATM|FAR | FUTURE | CE_MAIN | CE_HEDGE | PE_MAIN | PE_HEDGE
    side: str            # BUY | SELL
    lots: int = 1        # qty multiplier (e.g. 2 for ratio second short leg)


@dataclass
class OptionConfig(PayloadMixin):
    strategy: str = ""
    username: str = ""
    risk_handle: str = "Leg vice"        # ETPattern: Future | Leg vice | Premium Addition
    category: str = ""                   # stretegytag (outlook / category)
    exchange: str = "NFO"
    symbol: str = "NIFTY"
    instrument: str = "FUTIDX"
    expiry: str = "2026-12-24"
    expiry_type: str = "Weekly"
    strike_type: str = "Depth_of_Strike"  # Depth_of_Strike | Straddle_Width | Premium_Range | Per_ATM
    depth: float = 1.0                   # DepthofStrike (or Shifting_Value for shifting templates)
    deep: float = 0.0                    # DeepStrike
    lower_range: float = 0.0             # LowerRange  (Premium_Range)
    higher_range: float = 0.0            # HigherRange (Premium_Range)
    shifting_point: float = 30.0         # Shifting templates only
    shifting_value: int = 2              # number of shifts (1..5)
    # four-leg range fields (four-leg templates only)
    ce_depth_lower: float = 0.0
    ce_depth_higher: float = 0.0
    ce_deep_lower: float = 0.0
    ce_deep_higher: float = 0.0
    pe_depth_lower: float = 0.0
    pe_depth_higher: float = 0.0
    pe_deep_lower: float = 0.0
    pe_deep_higher: float = 0.0
    target: float = 25.0                 # Targetvalue
    sl: float = 15.0                     # Slvalue
    ts_type: str = "Point"               # TStype: Point | Percentage
    qty: float = 1.0                     # Quantity (lots)
    trade_count: int = 1                 # TradeCount (cycles per day)
    max_profit: float = 0.0              # Profit
    max_loss: float = 0.0                # Loss
    entry_time: str = "09:20:00"
    exit_time: str = "15:15:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    exit_rule: str = "Normal"            # ExitRuleO: Normal | Cost to Cost
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_OPT_092000"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP: ClassVar[dict] = {
        "strategy": "Strategy", "username": "Username", "risk_handle": "ETPattern",
        "category": "stretegytag", "exchange": "Exchange", "symbol": "Symbol",
        "instrument": "Instrument", "expiry": "expirydata1", "expiry_type": "Expirytype",
        "strike_type": "Striketype", "depth": "DepthofStrike", "deep": "DeepStrike",
        "lower_range": "LowerRange", "higher_range": "HigherRange",
        "target": "Targetvalue", "sl": "Slvalue", "ts_type": "TStype", "qty": "Quantity",
        "trade_count": "TradeCount", "max_profit": "Profit", "max_loss": "Loss",
        "entry_time": "EntryTime", "exit_time": "ExitTime", "exit_day": "ExitDay",
        "trade_execution": "TradeExecution", "exit_rule": "ExitRuleO",
        "ce_depth_lower": "CEDepthLower", "ce_depth_higher": "CEDepthHigher",
        "ce_deep_lower": "CEDeepLower", "ce_deep_higher": "CEDeepHigher",
        "pe_depth_lower": "PEDepthLower", "pe_depth_higher": "PEDepthHigher",
        "pe_deep_lower": "PEDeepLower", "pe_deep_higher": "PEDeepHigher",
        "working_days": "WorkingDay", "group": "Group",
        "plan_name": "Planname", "service_end": "serendate",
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
        if self.risk_handle not in ("Future", "Leg vice", "Premium Addition"):
            errs.append("ETPattern (risk handle) must be Future, Leg vice or Premium Addition")
        if self.max_profit and self.max_profit < 0:
            errs.append("Profit cannot be negative")
        if self.max_loss and self.max_loss < 0:
            errs.append("Loss cannot be negative")
        return errs


class OptionStrategyBase(StrategyBase):
    NAME: str = ""
    FAMILY: str = "Option Strategy"
    MAIN_STRATEGY: str = "Option Strategy"
    API_NAME_FIELD: str = "STG"
    ConfigClass = OptionConfig

    LEGS: list[LegSpec] = []
    CATEGORY: str = ""
    CATEGORY_NAME: str = ""
    DESCRIPTION: str = ""
    PAYOFF: dict = {}
    DEFAULT_PRESET: Optional[tuple] = None    # backtest default (SL %, Target %)
    STRADDLE: bool = False                    # Long/ShortStraddle (both legs ATM)
    REQUIRES_DEEP: bool = False               # Ladders / Condors / BullPutSpread
    FOUR_LEG: bool = False                    # 8 range fields templates
    SHIFTING: bool = False                    # ShortShifting / LongShifting
    RATIO: bool = False                       # 1:2 ratio templates
    BACKTEST_ONLY: bool = False               # Calendar / ratio backtest engine names

    def __init__(self, config=None, **overrides):
        if config is None:
            config = self.ConfigClass(strategy=self.NAME, category=self.CATEGORY or "Neutral")
        if self.REQUIRES_DEEP and not getattr(config, "deep", 0) and "deep" not in overrides:
            config = replace(config, deep=2.0)
        super().__init__(config, **overrides)
        self.basket: list[dict] = []
        self._anchor: Optional[float] = None
        self._entry_future: Optional[float] = None
        self._shifts: int = 0
        self._day: str = ""
        self._entries_today: int = 0
        self._realized_pnl: float = 0.0
        self._cost_armed: bool = False

    # ------------------------------------------------------------ validation
    def validate(self) -> list[str]:
        errs = list(self.config.validate())
        c = self.config
        if not self.BACKTEST_ONLY and self.FAMILY == "Option Strategy":
            if not self.STRADDLE and not self.FOUR_LEG and not self.SHIFTING:
                if c.strike_type == "Depth_of_Strike":
                    if not (-10 <= float(c.depth) <= 10):
                        errs.append("DepthofStrike must be between -10 and 10")
                elif c.strike_type == "Straddle_Width":
                    if float(c.depth) == 0 or not (-250 <= float(c.depth) <= 250):
                        errs.append("Straddle Width must be between -250 and 250 and not 0")
                elif c.strike_type == "Per_ATM":
                    if float(c.depth) == 0 or not (-2.5 <= float(c.depth) <= 2.5):
                        errs.append("Per_ATM must be between -2.5 and 2.5 and not 0")
                elif c.strike_type == "Premium_Range":
                    if float(c.higher_range) <= float(c.lower_range):
                        errs.append("Higher Range should be greater than Lower Range")
        if self.REQUIRES_DEEP:
            if float(c.deep) in (0, 1, -1) or not (-10 <= float(c.deep) <= 10):
                errs.append("DeepStrike must be between -10 and 10 and not 0, 1 or -1 for this template")
        if self.SHIFTING:
            if not (1 <= int(c.shifting_value) <= 5):
                errs.append("Shifting_Value (number of shifts) must be between 1 and 5")
            if float(c.shifting_point) <= 0:
                errs.append("Shifting_Point must be greater than 0")
        if self.FOUR_LEG:
            if not c.group:
                errs.append("Group (Unique_ID) is required for four-leg templates")
            if not (c.ce_depth_higher > c.ce_depth_lower):
                errs.append("CE Main Higher must be greater than CE Main Lower")
            if not (c.pe_depth_higher > c.pe_depth_lower):
                errs.append("PE Main Higher must be greater than PE Main Lower")
            if not (c.ce_deep_higher > c.ce_deep_lower):
                errs.append("CE Hedge Higher must be greater than CE Hedge Lower")
            if not (c.pe_deep_higher > c.pe_deep_lower):
                errs.append("PE Hedge Higher must be greater than PE Hedge Lower")
            if c.ce_depth_lower <= c.ce_deep_lower or c.ce_depth_lower <= c.ce_deep_higher:
                errs.append("CE Hedge Lower & CE Hedge Higher must be smaller than CE Main Lower")
            if c.pe_depth_lower <= c.pe_deep_lower or c.pe_depth_lower <= c.pe_deep_higher:
                errs.append("PE Hedge Lower & PE Hedge Higher must be smaller than PE Main Lower")
        return errs

    # ------------------------------------------------------------ leg helpers
    def _leg_premium(self, ctx: MarketContext, leg: dict) -> float:
        if leg["option"] == "FUT":
            return float(ctx.future_price)
        return ctx.premium(leg["option"], leg["strike"], leg.get("tag"))

    def resolve_legs(self, ctx: MarketContext) -> list[dict]:
        c = self.config
        step = ctx.strike_step or 50.0
        atm = round_to_step(ctx.price, step)
        deep_steps = float(c.deep) if float(c.deep) else 2.0
        legs = []
        for spec in self.LEGS:
            rule = spec.rule
            tag = None
            if rule == "ATM":
                strike = atm
            elif rule == "ATM+D":
                strike = atm + float(c.depth) * step
            elif rule == "ATM-D":
                strike = atm - float(c.depth) * step
            elif rule == "ATM+DEEP":
                strike = atm + deep_steps * step
            elif rule == "ATM-DEEP":
                strike = atm - deep_steps * step
            elif rule == "ATM+DEEP_P":
                # put-side wing: below the inner put strike (source label kept for PDF parity)
                strike = atm - deep_steps * step
            elif rule in ("ATM|NEAR", "ATM|FAR"):
                strike = atm
                tag = rule.split("|")[1]
            elif rule == "FUTURE":
                strike = atm
            elif rule == "CE_MAIN":
                strike = round_to_step(ctx.price + (c.ce_depth_lower + c.ce_depth_higher) / 2.0, step)
            elif rule == "CE_HEDGE":
                strike = round_to_step(ctx.price + (c.ce_deep_lower + c.ce_deep_higher) / 2.0, step)
            elif rule == "PE_MAIN":
                strike = round_to_step(ctx.price - (c.pe_depth_lower + c.pe_depth_higher) / 2.0, step)
            elif rule == "PE_HEDGE":
                strike = round_to_step(ctx.price - (c.pe_deep_lower + c.pe_deep_higher) / 2.0, step)
            else:
                strike = atm
            legs.append({
                "option": spec.option, "rule": rule, "strike": float(strike), "tag": tag,
                "side": spec.side, "lots": float(c.qty) * spec.lots, "qty_mult": spec.lots,
            })
        return legs

    def _leg_meta(self, leg: dict) -> dict:
        return {
            "option": leg["option"], "strike": leg["strike"], "tag": leg.get("tag"),
            "rule": leg.get("rule"), "qty_mult": leg.get("qty_mult", 1),
        }

    # ------------------------------------------------------------ basket ops
    def enter_basket(self, ctx: MarketContext, reason: str = "ENTRY", count_entry: bool = True) -> list[OrderIntent]:
        legs = self.resolve_legs(ctx)
        intents: list[OrderIntent] = []
        self.basket = []
        for leg in legs:
            px = self._leg_premium(ctx, leg)
            self.basket.append({**leg, "entry": float(px)})
            intents.append(OrderIntent(
                Action.ENTER, Side(leg["side"]), leg["lots"], float(px), reason, self._leg_meta(leg),
            ))
        self._anchor = ctx.price
        self._entry_future = ctx.future_price
        self._cost_armed = False
        if count_entry:
            self._entries_today += 1
        return intents

    def basket_value(self, ctx: MarketContext, at_entry: bool = False) -> float:
        total = 0.0
        for leg in self.basket:
            px = leg["entry"] if at_entry else self._leg_premium(ctx, leg)
            total += px * leg["lots"]
        return total

    def basket_pnl(self, ctx: MarketContext) -> float:
        total = 0.0
        for leg in self.basket:
            px = self._leg_premium(ctx, leg)
            move = (px - leg["entry"]) if leg["side"] == "BUY" else (leg["entry"] - px)
            total += move * leg["lots"]
        return total

    def exit_basket(self, ctx: MarketContext, reason: str) -> list[OrderIntent]:
        intents: list[OrderIntent] = []
        for leg in self.basket:
            px = self._leg_premium(ctx, leg)
            move = (px - leg["entry"]) if leg["side"] == "BUY" else (leg["entry"] - px)
            leg_pnl = move * leg["lots"]
            self._realized_pnl += leg_pnl
            meta = {**self._leg_meta(leg), "pnl": round(leg_pnl, 4)}
            intents.append(OrderIntent(
                Action.EXIT, Side(leg["side"]), leg["lots"], float(px), reason, meta,
            ))
        self.basket = []
        self._anchor = None
        self._entry_future = None
        return intents

    # ------------------------------------------------------------ exit logic
    def _exit_reason(self, ctx: MarketContext) -> Optional[str]:
        c = self.config
        handle = c.risk_handle
        if handle == "Premium Addition":
            pnl = self.basket_pnl(ctx)
            base = self.basket_value(ctx, at_entry=True)
            mv = pnl if str(c.ts_type).lower() == "point" else (pnl / base * 100.0 if base else 0.0)
            if mv >= float(c.target):
                return "TARGET"
            if -mv >= float(c.sl):
                return "STOPLOSS"
            if c.exit_rule == "Cost to Cost":
                if pnl < 0:
                    self._cost_armed = True
                if self._cost_armed and pnl >= 0:
                    return "COST_TO_COST"
            return None
        if handle == "Leg vice":
            pnl = self.basket_pnl(ctx)
            if pnl < 0:
                self._cost_armed = True
            for leg in self.basket:
                px = self._leg_premium(ctx, leg)
                mv = move_value(leg["entry"], px, leg["side"], c.ts_type)
                if mv >= float(c.target):
                    return "TARGET"
                if -mv >= float(c.sl):
                    return "STOPLOSS"
            if c.exit_rule == "Cost to Cost" and self._cost_armed and pnl >= 0:
                return "COST_TO_COST"
            return None
        if handle == "Future":
            direction = 0.0
            for leg in self.basket:
                if leg["option"] == "FUT":
                    direction += leg["lots"] if leg["side"] == "BUY" else -leg["lots"]
                else:
                    direction += leg["lots"] if leg["side"] == "BUY" else -leg["lots"]
            sign = 1.0 if direction >= 0 else -1.0
            move = (float(ctx.future_price) - float(self._entry_future)) * sign
            if move >= float(c.target):
                return "TARGET"
            if -move >= float(c.sl):
                return "STOPLOSS"
            return None
        return None

    # ------------------------------------------------------------ main loop
    def _roll_day(self, ctx: MarketContext):
        if self._day != ctx.date_str:
            self._day = ctx.date_str
            self._entries_today = 0
            self._realized_pnl = 0.0
            self._shifts = 0
            self.state.entries_today = 0

    def can_enter(self, ctx: MarketContext) -> bool:
        c = self.config
        if not working_day_ok(ctx.weekday, c.working_days):
            return False
        return in_time_window(ctx.time_str, c.entry_time, c.exit_time)

    def on_tick(self, ctx: MarketContext) -> list[OrderIntent]:
        c = self.config
        intents: list[OrderIntent] = []
        self._roll_day(ctx)

        if self.basket:
            # 1) shifting templates: re-center legs when index moves Shifting_Point
            if self.SHIFTING and self._anchor is not None:
                if abs(ctx.price - self._anchor) >= float(c.shifting_point) and self._shifts < int(c.shifting_value):
                    intents += self.exit_basket(ctx, "SHIFT")
                    intents += self.enter_basket(ctx, "SHIFT_ENTRY", count_entry=False)
                    self._shifts += 1
                    return intents

            # 2) target / stop-loss / cost-to-cost
            reason = self._exit_reason(ctx)
            if reason:
                intents += self.exit_basket(ctx, reason)

            # 3) auto square-off at ExitTime
            if self.basket and hms_to_seconds(ctx.time_str) >= hms_to_seconds(c.exit_time):
                intents += self.exit_basket(ctx, "TIME_EXIT")

            # 4) daily profit / loss caps
            if self.basket:
                if c.max_profit and self._realized_pnl >= float(c.max_profit):
                    intents += self.exit_basket(ctx, "MAX_PROFIT")
                elif c.max_loss and self._realized_pnl <= -float(c.max_loss):
                    intents += self.exit_basket(ctx, "MAX_LOSS")

        # 5) fresh entry
        if not self.basket and self.can_enter(ctx) and self._entries_today < int(c.trade_count or 1):
            intents += self.enter_basket(ctx, "ENTRY")

        self.state.entries_today = self._entries_today
        self.state.realized_pnl = self._realized_pnl
        return intents

    # convenience
    def entry_signal(self, ctx: MarketContext) -> int:   # option structures enter by time/structure
        return 1

    def entry_side(self, signal: int) -> Side:
        return Side.BUY
