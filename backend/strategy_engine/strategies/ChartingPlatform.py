# -*- coding: utf-8 -*-
"""ChartingPlatform  (MainStrategy = "ChartingPlatform")

Signal-driven strategy family:
  - consumes tagged charting signals (TSymbol, StrategyTag, TType, EntryPrice, SL, Target, ...)
  - filters signals by segment / strategy tags / date / status (Signals page model)
  - manages an active signal position: exit when price hits Target / Sl (absolute prices)
  - helpers: query_signals(...), visible_signals_for_user(...), tradehistory_query(...)
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Optional

from strategy_engine.base import (
    PayloadMixin, StrategyBase, validate_positive, validate_required, validate_time_window,
)
from strategy_engine.core import MarketContext, Position, Side

NAME = "ChartingPlatform"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]


@dataclass
class ChartingSignal:
    """Signal document shape from the admin Signals table (AdminChartingPlatformData1 .Admin[])."""
    tsymbol: str
    strategy_tag: str
    ttype: str                       # BUY | SELL
    entry_time: str                  # "YYYY-MM-DD HH:MM:SS"
    entry_price: float
    status: str = "Open"             # Open | Close | Not Executed
    sl: float = 0.0
    target: float = 0.0
    username: str = ""
    exit_time: str = ""
    expiry_date: str = ""
    option_type: str = ""            # CE | PE
    price: float = 0.0
    data_source: str = "Option Chain"  # MT4 | Option Chain
    id: Optional[str] = None


def query_signals(signals: list, segment: str = "All", from_date: str = "", to_date: str = "",
                  status: str = "All") -> list:
    """Mirror of the admin Signals page filters (dates 'YYYY-MM-DD')."""
    out = []
    for s in signals:
        d = s.entry_time[:10]
        if from_date and d < from_date:
            continue
        if to_date and d > to_date:
            continue
        if status != "All" and s.status != status:
            continue
        out.append(s)
    return out


def visible_signals_for_user(signals: list, user_tags: set, active_filters: Optional[list] = None) -> list:
    tags = set(active_filters or ["All"])
    return [s for s in signals if s.strategy_tag in user_tags and ("All" in tags or s.strategy_tag in tags)]


def tradehistory_query(cfg: "Config", dataid: str = "") -> dict:
    """Exact payload for POST /backend/Tradehistory on the ChartingPlatform tab."""
    return {
        "MainStrategy": "ChartingPlatform",
        "Strategy": cfg.segment,
        "Username": cfg.username,
        "From_date": cfg.from_date.replace("-", "."),
        "To_date": cfg.to_date.replace("-", "."),
        "mult": cfg.lot_multiplier,
        "strategytag": cfg.strategy_tags or ["All"],
        "DataSource": cfg.data_source,
        "Index": cfg.index,
        "Dataid": dataid,
    }


@dataclass
class Config(PayloadMixin):
    strategy: str = NAME
    username: str = "Admin"
    segment: str = "Cash"                           # Cash | NFO | ... (ChartingPlatformSegment)
    symbol: str = "NIFTY"
    data_source: str = "All"                        # All | MT4 | Option Chain
    index: str = "All"                              # All | NIFTY | BANKNIFTY | SENSEX | BANKEX
    lot_multiplier: int = 1
    strategy_tags: list = field(default_factory=lambda: ["All"])
    from_date: str = "2026-12-16"
    to_date: str = "2026-12-17"
    trade_mode: str = "PaperTrade"                  # PaperTrade | LiveTrade
    ts_type: str = "Point"
    target: float = 30.0
    sl: float = 20.0
    qty: float = 1.0
    trade_count: int = 3
    max_profit: float = 0.0
    max_loss: float = 0.0
    entry_time: str = "09:15:00"
    exit_time: str = "15:14:00"
    exit_day: str = "Intraday"
    trade_execution: str = "Mock Trade"
    working_days: list = field(default_factory=lambda: list(WEEKDAYS))
    group: str = "Adm_NIFTY_CHART_091500"
    plan_name: str = ""
    service_end: str = "2026-12-31"

    API_FIELD_MAP = {
        "strategy": "MainStrategy", "username": "Username", "segment": "Strategy",
        "symbol": "Symbol", "data_source": "DataSource", "index": "Index",
        "lot_multiplier": "mult", "strategy_tags": "strategytag",
        "from_date": "From_date", "to_date": "To_date",
    }

    def validate(self) -> list[str]:
        errs: list[str] = []
        errs += validate_required("Symbol", self.symbol)
        errs += validate_positive("Quantity", self.qty)
        errs += validate_time_window(self.entry_time, self.exit_time)
        errs += validate_required("WorkingDay", self.working_days)
        if self.data_source not in ("All", "MT4", "Option Chain"):
            errs.append("DataSource must be All, MT4 or Option Chain")
        return errs


class ChartingPlatformStrategy(StrategyBase):
    NAME = NAME
    FAMILY = "ChartingPlatform"
    MAIN_STRATEGY = "ChartingPlatform"
    ConfigClass = Config

    def __init__(self, config=None, **overrides):
        super().__init__(config, **overrides)
        self.pending_signal: Optional[ChartingSignal] = None

    # ---- signal feed ----
    def feed_signal(self, signal) -> None:
        if isinstance(signal, dict):
            signal = ChartingSignal(**{k: signal[k] for k in signal if k in ChartingSignal.__dataclass_fields__})
        self.pending_signal = signal

    def _signal_allowed(self, sig: ChartingSignal) -> bool:
        c = self.config
        if sig.tsymbol and c.symbol and sig.tsymbol.upper() != c.symbol.upper() and c.symbol != "ALL":
            return False
        tags = c.strategy_tags or ["All"]
        if "All" not in tags and sig.strategy_tag not in tags:
            return False
        return True

    def entry_signal(self, ctx: MarketContext) -> int:
        sig = self.pending_signal
        if sig is None or not self._signal_allowed(sig):
            return 0
        if sig.status not in ("Open", "Not Executed"):
            return 0
        return 1 if sig.ttype.upper() == "BUY" else -1

    def entry_meta(self, ctx: MarketContext, signal: int) -> dict:
        sig = self.pending_signal
        return {
            "signal": signal, "strategy_tag": getattr(sig, "strategy_tag", ""),
            "option_type": getattr(sig, "option_type", ""), "data_source": getattr(sig, "data_source", ""),
        }

    def build_entries(self, ctx: MarketContext, signal: int) -> list[Position]:
        sig = self.pending_signal
        side = Side.BUY if signal > 0 else Side.SELL
        # absolute-price target/SL come from the signal itself
        tgt = abs(float(sig.target) - float(sig.entry_price)) if sig and sig.target else float(self.config.target)
        stp = abs(float(sig.entry_price) - float(sig.sl)) if sig and sig.sl else float(self.config.sl)
        pos = Position(side=side, entry=ctx.price, qty=float(self.config.qty),
                       target=tgt, stop=stp, meta=self.entry_meta(ctx, signal))
        if self.pending_signal is not None:
            self.pending_signal.status = "Open"
        return [pos]

    def exit_reason(self, ctx: MarketContext, pos: Position):
        sig = self.pending_signal
        if sig is not None and sig.target and sig.sl:
            if pos.side == Side.BUY:
                if ctx.price >= sig.target:
                    return "TARGET"
                if ctx.price <= sig.sl:
                    return "STOPLOSS"
            else:
                if ctx.price <= sig.target:
                    return "TARGET"
                if ctx.price >= sig.sl:
                    return "STOPLOSS"
        return super().exit_reason(ctx, pos)


def create(**overrides):
    return ChartingPlatformStrategy(**overrides)
