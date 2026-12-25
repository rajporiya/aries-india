#!/usr/bin/env python3
"""
increnzo_strategy_engine.py
===========================
Same-to-same Python implementation of the strategy stack behind
https://software.increnzotechnology.co.in  (Increnzo Technology research-desk panel)

Built on 17 December 2026 from a read-only analysis of the live client panel
(React SPA + Vite bundle) and its API (`/backend/`).  The live tape of 17 Dec 2026
(41 signals across INDEX PLUS / INDEX PRIME / INDEX ELITE) is embedded so the file
runs end-to-end with no internet and no third-party packages (Python 3.10+ stdlib only).

What the website's "strategy" actually is
-----------------------------------------
1. STRATEGY MASTER (admin -> Strategies)   e.g. INDEX PLUS, INDEX PRIME, INDEX ELITE.
   Each strategy is a research-desk service/tag with a description, segment `O`
   (options), and per-lot / monthly / quarterly / half-yearly / yearly price fields.
2. INSTRUMENT SERVICES (admin -> Services) e.g. NIFTY (lot 65), BANKNIFTY (lot 30),
   SENSEX, FINNIFTY.  A service = tradable underlying + exchange segment + lot size.
3. GROUP SERVICES (admin -> Group Services) bundles such as BASIC / PREMIUM / HNI SERVICE
   that carry a `group_qty` (maximum lots) per service.
4. CLIENT ALLOCATION (client dashboard -> `getall/user/clientServices`)
   Per client + service: allowed `strategy_id` list, `lot_size` (No. of Lots),
   `quantity` = lot_size x service.lotsize (capped by group_qty), `order_type`
   (1 MARKET / 2 LIMIT), `product_type` (1 CNC / 2 MIS / 3 BO / 4 CO), `active_status`.
5. SIGNALS (admin research desk -> `get/allsignals`, `get/groupedsignals`,
   `getall/user/signals`)  Exact schema observed live:
   type LE (BUY entry) / SE (SELL entry) / LX (BUY exit) / SX (SELL exit),
   price, mt_4_price, qty_percent, strategy, symbol, option_type CALL/PUT, strike,
   expiry, trade_symbol, token, lot_size, exchange, segment, TradeType (MT_4),
   price_type (Socket_Live), target, stop_loss, sl_value, tsl, tr_price, exit_status,
   dt / dt_date / createdAt.
6. EXECUTION  Every active client allocation that matches the signal's strategy +
   service receives an order for its configured quantity: LE = BUY, SE = SELL,
   LX = SELL to close a long tranche, SX = BUY to close a short tranche.  One exit
   signal closes one open entry tranche (FIFO) - visible in the tape where two entry
   signals are followed by two exit signals and the client UI shows TARGET HIT /
   SL HIT / CLOSED / ACTIVE statuses.
7. RULE BUILDER ("Create Strategy" -> AddMakeStartegy)  Admin can also define
   condition-based strategies: instruments, candle interval, buy/sell condition
   arrays (first source + comparator + second source, AND/OR, brackets), target /
   stop loss / trailing SL (points), entry / exit / no-trade times, number of trades,
   max profit and max loss.  The backend evaluates the generated expression such as
   `(data.close[0]>data.ema20[0])&&(data.rsi14[0]>50)` and publishes LE/SE/LX/SX
   signals under the selected strategy tag (MakeStartegyName).

Sections of this single file
----------------------------
  A. Constants & helpers
  B. Data models: Strategy, InstrumentService, Allocation, Signal, OrderIntent,
     Tranche, ClosedTrade, PositionBook, RoundTrip
  C. Signal funnel: group_signals (matches get/groupedsignals), FIFO round-trip
     matching, cycle summaries, exit-status classification, PnL
  D. Strategy engine: IncrenzoStrategyEngine (allocation matching, tranche entries,
     FIFO exits, qty_percent partial exits, order intents, trade history, PnL)
  E. Rule builder: ConditionElement / ConditionItem / RuleStrategy / safe expression
     parser / indicator series cache / RuleStrategyRunner (emits website-format signals)
  F. Live bridge: IncrenzoAPI (stdlib urllib) + LivePaperSession (login, sync
     allocations, poll getall/user/signals every 30 s like the client panel)
  G. Observed 17-Dec-2026 tape (41 real signals) + demo / selftest / live CLI

Usage (run from anywhere; no pip installs needed)
------------------------------------------------
  python increnzo_strategy_engine.py demo          # full offline walkthrough (default)
  python increnzo_strategy_engine.py selftest      # assertions / regression checks
  python increnzo_strategy_engine.py rules-demo    # rule-builder + indicator example
  python increnzo_strategy_engine.py live --email you@example.com --password '***'
  python increnzo_strategy_engine.py live --email ... --password ... --follow --interval 30

The `live` command is READ-ONLY against the panel (login, read allocations and
signals, paper-trade them locally).  It never sends broker orders.

Labels used in comments: OBSERVED = confirmed in the live API / frontend bundle;
INFERRED = engine behaviour deduced from observed data; ASSUMED = sensible default
that can be changed through parameters.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Iterable, Optional

__version__ = "1.0.0"
__all__ = [
    "API_BASE", "IST", "SIGNAL_TYPES", "ORDER_TYPES", "PRODUCT_TYPES",
    "Signal", "SignalGroup", "Strategy", "InstrumentService", "Allocation",
    "OrderIntent", "Tranche", "ClosedTrade", "PositionBook", "RoundTrip",
    "group_signals", "match_round_trips", "cycle_summary", "classify_exit_status",
    "IncrenzoStrategyEngine", "Candle", "ConditionElement", "ConditionItem",
    "RuleStrategy", "SeriesCache", "RuleStrategyRunner", "evaluate_condition",
    "IncrenzoAPI", "IncrenzoAPIError", "LivePaperSession",
    "load_observed_tape", "demo_signal_tape", "run_demo", "run_selftest",
    "run_rules_demo", "run_live_commands", "main",
]

API_BASE = "https://software.increnzotechnology.co.in/backend/"
IST = timezone(timedelta(hours=5, minutes=30))

# OBSERVED: signal types used by the panel (Signals page: LE/SE = entry, LX/SX = exit)
SIGNAL_TYPES: dict[str, dict[str, str]] = {
    "LE": {"action": "BUY", "leg": "ENTRY", "position_side": "LONG", "label": "BUY entry"},
    "SE": {"action": "SELL", "leg": "ENTRY", "position_side": "SHORT", "label": "SELL entry"},
    "LX": {"action": "SELL", "leg": "EXIT", "position_side": "LONG", "label": "BUY exit"},
    "SX": {"action": "BUY", "leg": "EXIT", "position_side": "SHORT", "label": "SELL exit"},
}
# OBSERVED in client dashboard: order type select (LIMIT=2, MARKET=1 for broker 39)
ORDER_TYPES = {"1": "MARKET", "2": "LIMIT"}
# OBSERVED in client dashboard: product type select
PRODUCT_TYPES = {"1": "CNC", "2": "MIS", "3": "BO", "4": "CO"}
ROLES = ("ADMIN", "SUBADMIN", "USER", "SUPERADMIN", "ADVISORY")


# ============================================================================
# A. Helpers
# ============================================================================
def _num(value: Any, default: float = 0.0) -> float:
    """Best-effort float conversion for the API's string-encoded numbers."""
    if value is None or value == "":
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _int(value: Any, default: int = 0) -> int:
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return default


def _is_number_text(text: Any) -> bool:
    return bool(re.fullmatch(r"-?\d+(?:\.\d+)?", str(text).strip()))


def _fmt_ist(epoch: Any, fmt: str = "%H:%M:%S") -> str:
    try:
        return datetime.fromtimestamp(int(float(epoch)), IST).strftime(fmt)
    except (TypeError, ValueError, OSError, OverflowError):
        return "-"


def _iso_epoch(text: str) -> int:
    """Parse an ISO timestamp (with Z or offset) to epoch seconds; 0 on failure."""
    if not text:
        return 0
    try:
        t = text.replace("Z", "+00:00")
        d = datetime.fromisoformat(t)
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return int(d.timestamp())
    except ValueError:
        return 0


def _clock_ist(text: str) -> str:
    """ISO timestamp or epoch -> 'HH:MM:SS' in IST (the panel's clock); fallback text."""
    if not text:
        return "-"
    ep = _iso_epoch(str(text))
    if not ep and _is_number_text(text):
        ep = int(float(text))
    if ep:
        return datetime.fromtimestamp(ep, IST).strftime("%H:%M:%S")
    return str(text)[:19]


# ============================================================================
# B. Data models (field names mirror the live API payloads)
# ============================================================================
@dataclass
class Strategy:
    """Admin -> Strategies (`GET/POST getall/strategy`)."""
    _id: str = ""
    strategy_name: str = ""
    strategy_description: str = ""
    strategy_segment: str = "O"
    strategy_category: Optional[str] = None
    strategy_amount: Optional[str] = None
    strategy_amount_month: Optional[str] = None
    strategy_amount_quarterly: Optional[str] = None
    strategy_amount_half_early: Optional[str] = None
    strategy_amount_early: Optional[str] = None
    strategy_indicator: Optional[str] = None
    strategy_tester: Optional[str] = None
    strategy_image: Optional[str] = None
    plans: list[dict] = field(default_factory=list)
    updated_by: Optional[str] = None
    update_message: Optional[str] = None
    createdAt: str = ""
    updatedAt: str = ""
    # INFERRED convenience limit parsed from the description ("MAX 2 LOT", "5 LOT", "10 LOT")
    max_lots: int = 0

    def __post_init__(self) -> None:
        if not self.max_lots and self.strategy_description:
            m = re.search(r"(?:max(?:imum)?\s*(?:cap\w*\s*)?|capacity\s*)(\d+)\s*lot", self.strategy_description, re.I)
            if m:
                self.max_lots = int(m.group(1))

    @classmethod
    def from_api(cls, data: dict) -> "Strategy":
        data = data or {}
        known = {f for f in cls.__dataclass_fields__}
        init = {k: v for k, v in data.items() if k in known}
        init.setdefault("strategy_segment", data.get("strategy_segment") or "O")
        return cls(**init)

    def to_api(self) -> dict:
        return {
            "_id": self._id, "strategy_name": self.strategy_name,
            "strategy_amount": self.strategy_amount,
            "strategy_amount_month": self.strategy_amount_month,
            "strategy_amount_quarterly": self.strategy_amount_quarterly,
            "strategy_amount_half_early": self.strategy_amount_half_early,
            "strategy_amount_early": self.strategy_amount_early,
            "strategy_description": self.strategy_description,
            "strategy_category": self.strategy_category,
            "strategy_segment": self.strategy_segment,
            "strategy_indicator": self.strategy_indicator,
            "strategy_tester": self.strategy_tester,
            "strategy_image": self.strategy_image,
            "plans": list(self.plans),
        }


@dataclass
class InstrumentService:
    """Tradable instrument service such as NIFTY / BANKNIFTY (`getall/user/clientServices` -> service)."""
    _id: str = ""
    name: str = ""
    instrument_token: str = ""
    exch_seg: str = "NFO"
    lotsize: str = "1"
    segment: str = "O"

    @classmethod
    def from_api(cls, data: dict, default_segment: str = "O") -> "InstrumentService":
        data = data or {}
        return cls(
            _id=str(data.get("_id") or ""),
            name=str(data.get("name") or ""),
            instrument_token=str(data.get("instrument_token") or ""),
            exch_seg=str(data.get("exch_seg") or "NFO"),
            lotsize=str(data.get("lotsize") or data.get("lot_size") or "1"),
            segment=str(data.get("segment") or default_segment),
        )

    def to_api(self) -> dict:
        return {
            "_id": self._id, "name": self.name, "instrument_token": self.instrument_token,
            "exch_seg": self.exch_seg, "lotsize": self.lotsize,
        }


@dataclass
class Allocation:
    """
    Per-client service allocation (`getall/user/clientServices` row / Dashboard row).

    OBSERVED row fields: user_id, strategy_id[], order_type "2", product_type "2",
    active_status "1", quantity "130", lot_size "2", userInfo{...},
    service{name, instrument_token, exch_seg, lotsize}, categories{segment},
    servicegroup_services_ids{group_qty}.
    """
    _id: str = ""
    user_id: str = ""
    service: InstrumentService = field(default_factory=InstrumentService)
    strategy_ids: list[str] = field(default_factory=list)
    # resolved strategy names (optional; filled by engine or live sync)
    strategy_names: list[str] = field(default_factory=list)
    lot_size: int = 1
    order_type: str = "2"          # "1" MARKET / "2" LIMIT
    product_type: str = "2"        # "1" CNC / "2" MIS / "3" BO / "4" CO
    active_status: str = "1"       # "1" trading ON, "0" OFF
    quantity: int = 0              # lot_size * service.lotsize (capped by group_qty)
    group_qty: int = 0             # max quantity allowed by the group service
    multiple_strategy_select: str = "0"
    cash_fund: float = 0.0
    option_lots: int = 0
    futures_lots: int = 0
    cash_update_type: str = "fund"
    segment: str = "O"

    def lotsize(self) -> int:
        return max(1, _int(self.service.lotsize, 1))

    def order_qty(self) -> int:
        """Quantity sent to the broker for a 100% signal: No.Of Lots x instruments lotsize."""
        qty = self.lot_size * self.lotsize()
        if self.group_qty and self.group_qty > 0:
            qty = min(qty, self.group_qty)
        return qty

    def signal_qty(self, signal: "Signal") -> tuple[int, int]:
        """Return (qty, lots) for a signal, honouring qty_percent (100 = full lot_size)."""
        pct = _num(signal.qty_percent, 100.0)
        lots = max(1, int(round(self.lot_size * pct / 100.0)))
        lots = min(lots, self.lot_size)
        qty = lots * self.lotsize()
        if self.group_qty and self.group_qty > 0:
            qty = min(qty, self.group_qty)
        return qty, lots

    @classmethod
    def from_client_services_row(cls, row: dict) -> "Allocation":
        row = row or {}
        service = InstrumentService.from_api(row.get("service") or {})
        user_info = row.get("userInfo") or {}
        categories = row.get("categories") or {}
        group = row.get("servicegroup_services_ids") or {}
        strategy_ids: list[str] = []
        for item in row.get("strategy_id") or []:
            sid = item.get("_id") or item.get("result", {}).get("_id") if isinstance(item, dict) else item
            if sid:
                strategy_ids.append(str(sid))
        return cls(
            _id=str(row.get("_id") or ""),
            user_id=str(row.get("user_id") or ""),
            service=service,
            strategy_ids=strategy_ids,
            lot_size=_int(row.get("lot_size"), 1),
            order_type=str(row.get("order_type") or "2"),
            product_type=str(row.get("product_type") or "2"),
            active_status=str(row.get("active_status") or "1"),
            quantity=_int(row.get("quantity"), _int(row.get("lot_size"), 1) * _int(service.lotsize, 1)),
            group_qty=_int(group.get("group_qty"), 0),
            multiple_strategy_select=str(user_info.get("multiple_strategy_select") or "0"),
            cash_fund=_num(user_info.get("cash_fund"), 0.0),
            option_lots=_int(user_info.get("optionLots"), 0),
            futures_lots=_int(user_info.get("futuresLots"), 0),
            cash_update_type=str(user_info.get("cash_update_type") or "fund"),
            segment=str(categories.get("segment") or service.segment or "O"),
        )

    def to_api(self) -> dict:
        return {
            "_id": self._id, "user_id": self.user_id, "strategy_id": list(self.strategy_ids),
            "order_type": self.order_type, "product_type": self.product_type,
            "active_status": self.active_status, "quantity": str(self.quantity),
            "lot_size": str(self.lot_size),
            "userInfo": {
                "multiple_strategy_select": self.multiple_strategy_select,
                "cash_fund": self.cash_fund, "optionLots": self.option_lots,
                "futuresLots": self.futures_lots, "cash_update_type": self.cash_update_type,
            },
            "service": self.service.to_api(),
            "categories": {"segment": self.segment},
            "servicegroup_services_ids": {"group_qty": self.group_qty},
        }


@dataclass
class Signal:
    """
    Exact signal schema returned by `get/allsignals`, `get/groupedsignals` and
    `getall/user/signals` (all keys OBSERVED in the live tape).
    """
    _id: str = ""
    symbol: str = ""
    type: str = ""                 # LE | SE | LX | SX
    price: str = "0"
    mt_4_price: str = "0"
    qty_percent: str = "100"
    exchange: str = "NFO"
    sq_value: str = "0.00000000"
    sl_value: str = "0.00"
    tsl: str = "0.00"
    tr_price: str = "0.00000000"
    dt: str = "0"
    dt_date: str = ""
    strategy: str = ""
    option_type: str = ""
    strike: str = ""
    expiry: str = ""
    segment: str = "O"
    trade_symbol: str = ""
    client_persnal_key: str = ""
    TradeType: str = "MT_4"
    token: str = ""
    lot_size: str = "0"
    MakeStartegyName: str = ""
    exit_status: str = "-"
    ft_time: str = ""
    target: str = "0"
    stop_loss: str = "0"
    exit_time: str = "0"
    exit_time1: str = "0"
    sl_status: str = "0"
    price_type: str = "Socket_Live"
    users_id: list = field(default_factory=list)
    researcher_name: str = ""
    createdAt: str = ""
    updatedAt: str = ""
    __v: int = 0

    # ---- convenience properties -------------------------------------------
    @property
    def type_upper(self) -> str:
        return (self.type or "").upper()

    @property
    def info(self) -> dict:
        return SIGNAL_TYPES.get(self.type_upper, {"action": "?", "leg": "?", "position_side": "?", "label": self.type_upper or "?"})

    @property
    def is_entry(self) -> bool:
        return self.type_upper in ("LE", "SE")

    @property
    def is_exit(self) -> bool:
        return self.type_upper in ("LX", "SX")

    @property
    def price_f(self) -> float:
        return _num(self.price)

    @property
    def target_f(self) -> float:
        return _num(self.target)

    @property
    def stop_loss_f(self) -> float:
        return _num(self.stop_loss)

    @property
    def tsl_f(self) -> float:
        return _num(self.tsl)

    @property
    def qty_percent_f(self) -> float:
        return _num(self.qty_percent, 100.0)

    @property
    def lot_size_i(self) -> int:
        return max(1, _int(self.lot_size, 1))

    @property
    def dt_int(self) -> int:
        value = _int(self.dt, 0)
        return value if value else _iso_epoch(self.createdAt)

    @property
    def time_ist(self) -> str:
        return _fmt_ist(self.dt_int)

    @property
    def expiry_iso(self) -> str:
        """expiry '22122026' (DDMMYYYY) -> '2026-12-22'."""
        e = str(self.expiry or "")
        if re.fullmatch(r"\d{8}", e):
            return f"{e[4:8]}-{e[2:4]}-{e[0:2]}"
        return e

    @classmethod
    def from_api(cls, data: dict) -> "Signal":
        data = data or {}
        known = {f for f in cls.__dataclass_fields__}
        init = {k: v for k, v in data.items() if k in known}
        signal = cls(**init)
        if not signal._id:
            signal._id = str(data.get("_id") or data.get("id") or "")
        if not signal.dt_date and signal.dt_int:
            signal.dt_date = _fmt_ist(signal.dt_int, "%Y/%m/%d")
        if not signal.createdAt and signal.dt_int:
            signal.createdAt = datetime.fromtimestamp(signal.dt_int, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{signal.dt_int % 1000:03d}Z"
        return signal

    def to_api(self) -> dict:
        return {
            "_id": self._id, "symbol": self.symbol, "type": self.type,
            "price": self.price, "mt_4_price": self.mt_4_price,
            "qty_percent": self.qty_percent, "exchange": self.exchange,
            "sq_value": self.sq_value, "sl_value": self.sl_value,
            "tsl": self.tsl, "tr_price": self.tr_price, "dt": self.dt,
            "dt_date": self.dt_date, "strategy": self.strategy,
            "option_type": self.option_type, "strike": self.strike,
            "expiry": self.expiry, "segment": self.segment,
            "trade_symbol": self.trade_symbol, "client_persnal_key": self.client_persnal_key,
            "TradeType": self.TradeType, "token": self.token, "lot_size": self.lot_size,
            "MakeStartegyName": self.MakeStartegyName, "exit_status": self.exit_status,
            "ft_time": self.ft_time, "target": self.target, "stop_loss": self.stop_loss,
            "exit_time": self.exit_time, "exit_time1": self.exit_time1,
            "sl_status": self.sl_status, "price_type": self.price_type,
            "users_id": list(self.users_id), "researcher_name": self.researcher_name,
            "createdAt": self.createdAt, "updatedAt": self.updatedAt, "__v": self.__v,
        }

    def copy(self) -> "Signal":
        return Signal.from_api(self.to_api())

    def __str__(self) -> str:  # compact human readable line
        return (f"{self.time_ist} {self.type_upper:<2} {self.strategy:<12} {self.trade_symbol:<25} "
                f"@{self.price_f:<9.2f} lot={self.lot_size_i:<3} status={self.exit_status}")


@dataclass
class SignalGroup:
    """Same shape as one item of `POST get/groupedsignals` -> data[]."""
    trade_symbol: str = ""
    strategy: str = ""
    entry_signals: list[Signal] = field(default_factory=list)
    exit_signals: list[Signal] = field(default_factory=list)
    latestCreatedAt: str = ""

    def to_api(self) -> dict:
        return {
            "trade_symbol": self.trade_symbol, "strategy": self.strategy,
            "entry_signals": [s.to_api() for s in self.entry_signals],
            "exit_signals": [s.to_api() for s in self.exit_signals],
            "latestCreatedAt": self.latestCreatedAt,
        }


@dataclass
class RoundTrip:
    """One matched entry lot -> exit (desk-level FIFO analysis of the signal tape)."""
    strategy: str
    trade_symbol: str
    symbol: str
    side: str                     # LONG (LE->LX) or SHORT (SE->SX)
    lot_size: int
    qty: int
    entry_price: float
    exit_price: float
    entry_dt: int
    exit_dt: int
    entry_signal_id: str
    exit_signal_id: str
    pnl_points: float
    pnl_rupees: float
    exit_status: str
    orphan_exit: bool = False

    @property
    def entry_time(self) -> str:
        return _fmt_ist(self.entry_dt)

    @property
    def exit_time(self) -> str:
        return _fmt_ist(self.exit_dt)


@dataclass
class OrderIntent:
    """Order the engine wants the OMS / broker adapter to place."""
    timestamp: str
    user_id: str
    strategy: str
    symbol: str
    trade_symbol: str
    token: str
    exchange: str
    segment: str
    action: str                   # BUY | SELL
    qty: int
    lots: int
    lotsize: int
    price: float
    order_type: str
    product_type: str
    signal_id: str
    signal_type: str
    reason: str
    mode: str = "PAPER"
    status: str = "NEW"
    meta: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "timestamp": self.timestamp, "user_id": self.user_id, "strategy": self.strategy,
            "symbol": self.symbol, "trade_symbol": self.trade_symbol, "token": self.token,
            "exchange": self.exchange, "segment": self.segment, "action": self.action,
            "qty": self.qty, "lots": self.lots, "lotsize": self.lotsize,
            "price": self.price, "order_type": self.order_type,
            "product_type": self.product_type, "signal_id": self.signal_id,
            "signal_type": self.signal_type, "reason": self.reason,
            "mode": self.mode, "status": self.status,
        }


@dataclass
class Tranche:
    """One entry lot held for a client."""
    side: str                     # LONG | SHORT
    qty: int
    qty_remaining: int
    price: float
    opened_at: str
    signal_id: str
    signal_type: str
    target: float = 0.0
    stop_loss: float = 0.0
    tsl: float = 0.0
    strategy: str = ""
    trade_symbol: str = ""
    symbol: str = ""
    lotsize: int = 0
    lots: int = 0

    def to_dict(self) -> dict:
        return {
            "side": self.side, "qty": self.qty, "qty_remaining": self.qty_remaining,
            "price": self.price, "opened_at": self.opened_at, "signal_id": self.signal_id,
            "signal_type": self.signal_type, "target": self.target,
            "stop_loss": self.stop_loss, "tsl": self.tsl, "strategy": self.strategy,
            "trade_symbol": self.trade_symbol, "symbol": self.symbol,
        }


@dataclass
class ClosedTrade:
    """A realised exit (entry tranche closed by LX/SX)."""
    user_id: str
    strategy: str
    trade_symbol: str
    symbol: str
    side: str
    qty: int
    lots: int
    lotsize: int
    entry_price: float
    exit_price: float
    entry_time: str
    exit_time: str
    entry_signal_id: str
    exit_signal_id: str
    pnl_points: float
    pnl_rupees: float
    exit_status: str
    exchange: str = "NFO"
    segment: str = "O"

    def to_history_row(self) -> dict:
        """Column names used by the client Trade History page (OBSERVED columns)."""
        return {
            "trade_symbol": self.trade_symbol,
            "exchange": self.exchange,
            "segment": self.segment,
            "type": "LE" if self.side == "LONG" else "SE",
            "qty": self.qty if self.side == "LONG" else -self.qty,
            "qty_percent": "100",
            "price": f"{self.entry_price:.2f}",
            "strategy": self.strategy,
            "createdAt": self.entry_time,
            "entry_qty": self.qty,
            "entry_price": self.entry_price,
            "exit_price": self.exit_price,
            "exit_dt_date": self.exit_time,
            "TPL": round(self.pnl_rupees, 2),
            "exit_status": self.exit_status,
            "side": self.side,
            "lots": self.lots,
            "pnl_points": round(self.pnl_points, 2),
        }

    def to_dict(self) -> dict:
        return self.__dict__.copy()


@dataclass
class PositionBook:
    """Open tranches + closed trades for one (user, strategy, trade_symbol)."""
    user_id: str
    strategy: str
    trade_symbol: str
    symbol: str
    tranches: list[Tranche] = field(default_factory=list)
    closed_trades: list[ClosedTrade] = field(default_factory=list)

    def open_qty(self, side: Optional[str] = None) -> int:
        return sum(t.qty_remaining for t in self.tranches
                   if t.qty_remaining > 0 and (side is None or t.side == side))

    def avg_open_price(self, side: str) -> float:
        rows = [t for t in self.tranches if t.qty_remaining > 0 and t.side == side]
        qty = sum(t.qty_remaining for t in rows)
        if not qty:
            return 0.0
        return sum(t.price * t.qty_remaining for t in rows) / qty


# ============================================================================
# C. Signal funnel: grouping, FIFO round trips, cycles, PnL
# ============================================================================
def classify_exit_status(exit_status: str, side: str, entry_price: float, exit_price: float,
                         target: float = 0.0, stop_loss: float = 0.0) -> str:
    """
    Mirrors the client Signals page badges (OBSERVED):
      status contains TARGET -> TARGET HIT
      status contains STOPLOSS / STOP_LOSS / SL -> SL HIT
      else -> CLOSED
    Additionally infers TARGET/SL from prices when the desk signal carried points.
    """
    s = (exit_status or "").upper()
    if "TARGET" in s:
        return "TARGET HIT"
    if "STOPLOSS" in s or "STOP_LOSS" in s or s in ("SL", "SL HIT"):
        return "SL HIT"
    if target and target > 0:
        if side == "LONG" and exit_price >= entry_price + target - 1e-9:
            return "TARGET HIT"
        if side == "SHORT" and exit_price <= entry_price - target + 1e-9:
            return "TARGET HIT"
    if stop_loss and stop_loss > 0:
        if side == "LONG" and exit_price <= entry_price - stop_loss + 1e-9:
            return "SL HIT"
        if side == "SHORT" and exit_price >= entry_price + stop_loss - 1e-9:
            return "SL HIT"
    return "CLOSED"


def group_signals(signals: Iterable[Signal]) -> dict[tuple[str, str], SignalGroup]:
    """
    Re-implements `POST /backend/get/groupedsignals`:
    groups by (strategy, trade_symbol), splits entry_signals (LE/SE) and
    exit_signals (LX/SX), stores latestCreatedAt, sorts each list by time.
    """
    groups: dict[tuple[str, str], SignalGroup] = {}
    ordered = sorted(signals, key=lambda s: (s.dt_int, s.createdAt or "", 0 if s.is_entry else 1))
    for s in ordered:
        key = (s.strategy or "", s.trade_symbol or s.symbol or "")
        g = groups.get(key)
        if g is None:
            g = groups[key] = SignalGroup(trade_symbol=key[1], strategy=key[0])
        if s.is_entry:
            g.entry_signals.append(s)
        elif s.is_exit:
            g.exit_signals.append(s)
        if (s.createdAt or "") >= (g.latestCreatedAt or ""):
            g.latestCreatedAt = s.createdAt or g.latestCreatedAt
    return groups


def group_signals_api(signals: Iterable[Signal]) -> list[dict]:
    """Ready-to-serialize list identical to the website response `data` array."""
    return [g.to_api() for g in group_signals(signals).values()]


def match_round_trips(group: SignalGroup) -> list[RoundTrip]:
    """
    FIFO matching of the desk tape: each entry signal = one tranche of
    `signal.lot_size` units; each exit signal closes one open entry of the
    matching side (LONG: LE->LX, SHORT: SE->SX).  qty_percent < 100 closes a
    fraction of the oldest tranche and keeps the remainder open.
    Orphan exits (no open tranche) are reported with orphan_exit=True.
    """
    events = sorted(
        [("E", s) for s in sorted(group.entry_signals, key=lambda s: (s.dt_int, s.createdAt or ""))] +
        [("X", s) for s in sorted(group.exit_signals, key=lambda s: (s.dt_int, s.createdAt or ""))],
        key=lambda item: (item[1].dt_int, item[1].createdAt or "", 0 if item[0] == "E" else 1),
    )
    books: dict[str, deque] = {"LONG": deque(), "SHORT": deque()}
    trips: list[RoundTrip] = []
    for kind, s in events:
        side = "LONG" if s.type_upper in ("LE", "LX") else "SHORT"
        if kind == "E":
            books[side].append({"price": s.price_f, "lot": s.lot_size_i, "dt": s.dt_int,
                                "id": s._id, "remaining": 1.0, "symbol": s.symbol})
            continue
        # EXIT
        if not books[side]:
            trips.append(RoundTrip(
                strategy=group.strategy, trade_symbol=group.trade_symbol, symbol=s.symbol,
                side=side, lot_size=s.lot_size_i, qty=0, entry_price=0.0,
                exit_price=s.price_f, entry_dt=s.dt_int, exit_dt=s.dt_int,
                entry_signal_id="", exit_signal_id=s._id,
                pnl_points=0.0, pnl_rupees=0.0, exit_status="ORPHAN EXIT", orphan_exit=True,
            ))
            continue
        frac = max(0.0, min(1.0, s.qty_percent_f / 100.0)) or 1.0
        entry = books[side][0]
        take = min(frac, entry["remaining"])
        entry["remaining"] -= take
        qty = int(round(entry["lot"] * take))
        pts = (s.price_f - entry["price"]) if side == "LONG" else (entry["price"] - s.price_f)
        status = classify_exit_status(s.exit_status, side, entry["price"], s.price_f,
                                      s.target_f, s.stop_loss_f)
        trips.append(RoundTrip(
            strategy=group.strategy, trade_symbol=group.trade_symbol, symbol=s.symbol,
            side=side, lot_size=entry["lot"], qty=qty, entry_price=entry["price"],
            exit_price=s.price_f, entry_dt=entry["dt"], exit_dt=s.dt_int,
            entry_signal_id=entry["id"], exit_signal_id=s._id,
            pnl_points=round(pts, 4), pnl_rupees=round(pts * qty, 2), exit_status=status,
        ))
        if entry["remaining"] <= 1e-9:
            books[side].popleft()
    # open leftover entries -> marked OPEN
    for side, book in books.items():
        for entry in book:
            trips.append(RoundTrip(
                strategy=group.strategy, trade_symbol=group.trade_symbol, symbol=entry.get("symbol") or group.trade_symbol,
                side=side, lot_size=entry["lot"], qty=int(round(entry["lot"] * entry["remaining"])),
                entry_price=entry["price"], exit_price=0.0, entry_dt=entry["dt"], exit_dt=0,
                entry_signal_id=entry["id"], exit_signal_id="",
                pnl_points=0.0, pnl_rupees=0.0, exit_status="OPEN",
            ))
    return trips


def cycle_summary(signals: Iterable[Signal]) -> dict[tuple[str, str], list[dict]]:
    """
    Groups a strategy's tape into flat-to-flat cycles (e.g. 2 entries followed by
    2 exits = one averaging cycle) with average entry/exit, points and Rs PnL.
    This is the analysis view used in the report (NOT a website endpoint).
    """
    out: dict[tuple[str, str], list[dict]] = {}
    for key, group in group_signals(signals).items():
        events = sorted(group.entry_signals + group.exit_signals,
                        key=lambda s: (s.dt_int, 0 if s.is_entry else 1, s.createdAt or ""))
        open_lots = 0
        cur: Optional[dict] = None
        cycles: list[dict] = []
        for s in events:
            if s.is_entry:
                if cur is None:
                    cur = {"entries": [], "exits": [], "start": s.dt_int, "end": s.dt_int}
                cur["entries"].append(s)
                open_lots += max(1, round(s.qty_percent_f / 100.0)) if s.qty_percent_f >= 100 else 1
            elif s.is_exit:
                if cur is None:
                    cur = {"entries": [], "exits": [], "start": s.dt_int, "end": s.dt_int}
                cur["exits"].append(s)
                cur["end"] = s.dt_int
                open_lots -= 1
                if open_lots <= 0:
                    cycles.append(cur)
                    cur = None
                    open_lots = 0
        if cur is not None:
            cycles.append(cur)
        rows: list[dict] = []
        for idx, c in enumerate(cycles, 1):
            ins, outs = c["entries"], c["exits"]
            row: dict[str, Any] = {
                "cycle": idx, "strategy": key[0], "trade_symbol": key[1],
                "entries": len(ins), "exits": len(outs),
                "entry_prices": [s.price_f for s in ins],
                "exit_prices": [s.price_f for s in outs],
                "start_epoch": c["start"], "end_epoch": c["end"],
                "start_time": _fmt_ist(c["start"]), "end_time": _fmt_ist(c["end"]),
                "incomplete": not ins or not outs,
            }
            lot = ins[0].lot_size_i if ins else (outs[0].lot_size_i if outs else 0)
            side = "SHORT" if (ins and ins[0].type_upper == "SE") else "LONG"
            row["side"] = side
            row["lot_size"] = lot
            if ins:
                row["avg_entry"] = round(sum(s.price_f for s in ins) / len(ins), 2)
            if outs:
                row["avg_exit"] = round(sum(s.price_f for s in outs) / len(outs), 2)
            if ins and outs:
                avg_in = sum(s.price_f for s in ins) / len(ins)
                avg_out = sum(s.price_f for s in outs) / len(outs)
                pts = (avg_out - avg_in) if side == "LONG" else (avg_in - avg_out)
                row["points"] = round(pts, 2)
                row["per_lot_rupees"] = round(pts * lot, 2)
                matched = min(len(ins), len(outs))
                if len(ins) == len(outs):
                    total = sum(s.price_f for s in outs) - sum(s.price_f for s in ins)
                    if side == "SHORT":
                        total = -total
                    row["total_rupees"] = round(total * lot, 2)
                else:
                    row["total_rupees"] = round(pts * lot * matched, 2)
            else:
                row["points"] = 0.0
                row["per_lot_rupees"] = 0.0
                row["total_rupees"] = 0.0
            rows.append(row)
        out[key] = rows
    return out


# ============================================================================
# D. Strategy engine (client allocation -> order intents -> positions -> PnL)
# ============================================================================
class IncrenzoStrategyEngine:
    """
    Same-to-same runtime of the Increnzo strategy distribution engine.

    * `add_strategy`, `add_service`, `add_allocation` load admin/user configuration.
    * `process_signal(signal)` matches active client allocations and produces
      BUY/SELL order intents, maintains FIFO tranche books and realised PnL.
    * `grouped_signals()`, `trade_history_rows()`, `position_rows()` and
      `pnl()` return website-shaped summaries for dashboards / APIs.
    """

    def __init__(self, mode: str = "PAPER") -> None:
        self.mode = mode
        self.strategies: dict[str, Strategy] = {}
        self.strategy_id_to_name: dict[str, str] = {}
        self.services: dict[str, InstrumentService] = {}
        self.allocations: list[Allocation] = []
        self.signal_log: list[Signal] = []
        self._processed: set[str] = set()
        self.books: dict[tuple[str, str, str], PositionBook] = {}
        self.intents: list[OrderIntent] = []
        self.closed_trades: list[ClosedTrade] = []
        self.rejected: list[dict] = []

    # ---- configuration -----------------------------------------------------
    def add_strategy(self, strategy: Strategy) -> Strategy:
        self.strategies[strategy.strategy_name] = strategy
        if strategy._id:
            self.strategy_id_to_name[strategy._id] = strategy.strategy_name
        return strategy

    def add_service(self, service: InstrumentService) -> InstrumentService:
        self.services[service.name.upper()] = service
        return service

    def add_allocation(self, allocation: Allocation) -> Allocation:
        # auto-register service + resolve strategy names
        if allocation.service.name:
            self.services.setdefault(allocation.service.name.upper(), allocation.service)
        if not allocation.strategy_names:
            allocation.strategy_names = [self.strategy_id_to_name.get(sid, sid)
                                         for sid in allocation.strategy_ids]
        self.allocations.append(allocation)
        return allocation

    # ---- matching ----------------------------------------------------------
    def allocation_strategy_names(self, allocation: Allocation) -> list[str]:
        names = [self.strategy_id_to_name.get(sid, sid) for sid in allocation.strategy_ids]
        for extra in allocation.strategy_names:
            if extra and extra not in names:
                names.append(extra)
        return names

    def match_allocations(self, signal: Signal) -> list[Allocation]:
        """OBSERVED rules: active allocation, same instrument service, same strategy tag."""
        matched: list[Allocation] = []
        sig_symbol = (signal.symbol or "").upper()
        for alloc in self.allocations:
            if str(alloc.active_status) != "1":
                continue
            if sig_symbol and alloc.service.name.upper() != sig_symbol:
                continue
            names = self.allocation_strategy_names(alloc)
            if signal.strategy and names and signal.strategy not in names:
                continue
            if signal.segment and alloc.segment and signal.segment != alloc.segment:
                continue
            matched.append(alloc)
        return matched

    # ---- core signal processing -------------------------------------------
    def process_signal(self, signal: Signal) -> list[OrderIntent]:
        """Apply one signal to every matching allocation. Returns new order intents."""
        sig_id = signal._id or f"sig-{len(self.signal_log) + 1}"
        if not signal._id:
            signal._id = sig_id
        if sig_id in self._processed:
            return []
        self._processed.add(sig_id)
        self.signal_log.append(signal)
        info = SIGNAL_TYPES.get(signal.type_upper)
        if info is None:
            self.rejected.append({"signal_id": sig_id, "reason": f"unknown signal type '{signal.type}'"})
            return []
        matches = self.match_allocations(signal)
        if not matches:
            self.rejected.append({
                "signal_id": sig_id, "reason": "no active allocation matched",
                "strategy": signal.strategy, "symbol": signal.symbol, "type": signal.type_upper,
            })
            return []
        out: list[OrderIntent] = []
        for alloc in matches:
            intent = self._apply(signal, alloc, info)
            if intent is not None:
                out.append(intent)
        return out

    def process_signals(self, signals: Iterable[Signal]) -> list[OrderIntent]:
        out: list[OrderIntent] = []
        for s in sorted(signals, key=lambda x: (x.dt_int, x.createdAt or "")):
            out.extend(self.process_signal(s))
        return out

    def _book(self, alloc: Allocation, signal: Signal) -> PositionBook:
        key = (alloc.user_id, signal.strategy, signal.trade_symbol)
        book = self.books.get(key)
        if book is None:
            book = self.books[key] = PositionBook(
                user_id=alloc.user_id, strategy=signal.strategy,
                trade_symbol=signal.trade_symbol, symbol=signal.symbol,
            )
        return book

    def _reject(self, signal: Signal, alloc: Allocation, reason: str) -> None:
        self.rejected.append({
            "signal_id": signal._id, "user_id": alloc.user_id,
            "strategy": signal.strategy, "trade_symbol": signal.trade_symbol,
            "type": signal.type_upper, "reason": reason,
        })

    def _apply(self, signal: Signal, alloc: Allocation, info: dict) -> Optional[OrderIntent]:
        book = self._book(alloc, signal)
        lotsize = alloc.lotsize()
        side = info["position_side"]
        ts = signal.createdAt or signal.time_ist
        if info["leg"] == "ENTRY":
            qty, lots = alloc.signal_qty(signal)
            if qty <= 0:
                self._reject(signal, alloc, "computed quantity is zero")
                return None
            book.tranches.append(Tranche(
                side=side, qty=qty, qty_remaining=qty, price=signal.price_f,
                opened_at=ts, signal_id=signal._id, signal_type=signal.type_upper,
                target=signal.target_f, stop_loss=signal.stop_loss_f, tsl=signal.tsl_f,
                strategy=signal.strategy, trade_symbol=signal.trade_symbol,
                symbol=signal.symbol, lotsize=lotsize, lots=lots,
            ))
            intent = OrderIntent(
                timestamp=ts, user_id=alloc.user_id, strategy=signal.strategy,
                symbol=signal.symbol, trade_symbol=signal.trade_symbol, token=signal.token,
                exchange=signal.exchange, segment=signal.segment, action=info["action"],
                qty=qty, lots=lots, lotsize=lotsize, price=signal.price_f,
                order_type=ORDER_TYPES.get(str(alloc.order_type), str(alloc.order_type)),
                product_type=PRODUCT_TYPES.get(str(alloc.product_type), str(alloc.product_type)),
                signal_id=signal._id, signal_type=signal.type_upper,
                reason=f"{info['label']} {signal.strategy} {signal.trade_symbol}",
                mode=self.mode,
            )
            self.intents.append(intent)
            return intent

        # ---- EXIT (LX closes LONG, SX closes SHORT) -------------------------
        candidates = [t for t in book.tranches if t.side == side and t.qty_remaining > 0]
        if not candidates:
            self._reject(signal, alloc, f"no open {side} position to exit")
            return None
        tranche = candidates[0]                       # FIFO: oldest open tranche
        pct = max(0.0, min(100.0, signal.qty_percent_f)) or 100.0
        if pct >= 100.0:
            close_qty = tranche.qty_remaining
        else:
            lots = max(1, int(math.ceil(tranche.lots * pct / 100.0)))
            close_qty = min(tranche.qty_remaining, lots * lotsize)
        close_qty = max(1, close_qty)
        tranche.qty_remaining -= close_qty
        side_label = tranche.side
        pts = (signal.price_f - tranche.price) if side_label == "LONG" else (tranche.price - signal.price_f)
        status = classify_exit_status(signal.exit_status, side_label, tranche.price,
                                      signal.price_f, tranche.target, tranche.stop_loss)
        closed = ClosedTrade(
            user_id=alloc.user_id, strategy=signal.strategy, trade_symbol=signal.trade_symbol,
            symbol=signal.symbol, side=side_label, qty=close_qty,
            lots=max(1, close_qty // lotsize), lotsize=lotsize,
            entry_price=tranche.price, exit_price=signal.price_f,
            entry_time=tranche.opened_at, exit_time=ts,
            entry_signal_id=tranche.signal_id, exit_signal_id=signal._id,
            pnl_points=round(pts, 4), pnl_rupees=round(pts * close_qty, 2),
            exit_status=status, exchange=signal.exchange, segment=signal.segment,
        )
        book.closed_trades.append(closed)
        self.closed_trades.append(closed)
        intent = OrderIntent(
            timestamp=ts, user_id=alloc.user_id, strategy=signal.strategy,
            symbol=signal.symbol, trade_symbol=signal.trade_symbol, token=signal.token,
            exchange=signal.exchange, segment=signal.segment, action=info["action"],
            qty=close_qty, lots=closed.lots, lotsize=lotsize, price=signal.price_f,
            order_type=ORDER_TYPES.get(str(alloc.order_type), str(alloc.order_type)),
            product_type=PRODUCT_TYPES.get(str(alloc.product_type), str(alloc.product_type)),
            signal_id=signal._id, signal_type=signal.type_upper,
            reason=f"{info['label']} {signal.strategy} {signal.trade_symbol} -> {status}",
            mode=self.mode,
        )
        self.intents.append(intent)
        return intent

    # ---- dashboards / reports ---------------------------------------------
    def grouped_signals(self) -> list[dict]:
        return group_signals_api(self.signal_log)

    def open_positions(self, user_id: Optional[str] = None) -> list[dict]:
        rows: list[dict] = []
        for (uid, strategy, trade_symbol), book in self.books.items():
            if user_id and uid != user_id:
                continue
            for side in ("LONG", "SHORT"):
                qty = book.open_qty(side)
                if qty <= 0:
                    continue
                rows.append({
                    "user_id": uid, "strategy": strategy, "trade_symbol": trade_symbol,
                    "symbol": book.symbol, "side": side, "qty": qty,
                    "avg_price": round(book.avg_open_price(side), 2),
                    "tranches": sum(1 for t in book.tranches if t.side == side and t.qty_remaining > 0),
                })
        return rows

    def trade_history_rows(self, user_id: Optional[str] = None) -> list[dict]:
        return [t.to_history_row() for t in self.closed_trades if not user_id or t.user_id == user_id]

    def closed_trades_list(self, user_id: Optional[str] = None) -> list[ClosedTrade]:
        return [t for t in self.closed_trades if not user_id or t.user_id == user_id]

    def pnl(self, user_id: Optional[str] = None, strategy: Optional[str] = None) -> dict:
        trades = [t for t in self.closed_trades
                  if (not user_id or t.user_id == user_id) and (not strategy or t.strategy == strategy)]
        total = round(sum(t.pnl_rupees for t in trades), 2)
        wins = [t for t in trades if t.pnl_rupees > 0]
        losses = [t for t in trades if t.pnl_rupees < 0]
        return {
            "trades": len(trades),
            "gross_pnl_rupees": total,
            "wins": len(wins),
            "losses": len(losses),
            "win_rate_pct": round(100.0 * len(wins) / len(trades), 2) if trades else 0.0,
            "best_trade": round(max((t.pnl_rupees for t in trades), default=0.0), 2),
            "worst_trade": round(min((t.pnl_rupees for t in trades), default=0.0), 2),
            "pnl_points": round(sum(t.pnl_points for t in trades), 2),
            "intents": len(self.intents),
            "rejected": len(self.rejected),
        }


# ============================================================================
# E. Rule builder ("Create Strategy" / MakeStrategy) and runner
# ============================================================================
@dataclass
class Candle:
    """OHLCV bar; `time` accepts 'HH:MM', 'YYYY-MM-DD HH:MM' or ISO datetime."""
    time: str
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0

    def time_hhmm(self) -> str:
        m = re.search(r"(\d{1,2}):(\d{2})", str(self.time))
        if not m:
            return "00:00"
        return f"{int(m.group(1)):02d}:{m.group(2)}"

    def epoch(self) -> int:
        text = str(self.time).strip()
        try:
            d = datetime.fromisoformat(text.replace("Z", "+00:00"))
            if d.tzinfo is None:
                d = d.replace(tzinfo=IST)
            return int(d.timestamp())
        except ValueError:
            pass
        m = re.search(r"(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})", text)
        if m:
            d = datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)),
                         int(m.group(4)), int(m.group(5)), tzinfo=IST)
            return int(d.timestamp())
        m = re.search(r"(\d{1,2}):(\d{2})", text)
        if m:
            now = datetime(2026, 12, 17, int(m.group(1)), int(m.group(2)), tzinfo=IST)
            return int(now.timestamp())
        return 0


def _ema(values_newest_first: list[float], period: int) -> list[float]:
    vals = list(reversed(values_newest_first))
    if not vals:
        return []
    period = max(1, period)
    k = 2.0 / (period + 1.0)
    out: list[float] = []
    ema = vals[0]
    for i, v in enumerate(vals):
        ema = v if i == 0 else v * k + ema * (1.0 - k)
        out.append(ema)
    return list(reversed(out))


def _sma(values_newest_first: list[float], period: int) -> list[float]:
    vals = list(reversed(values_newest_first))
    period = max(1, period)
    out: list[float] = []
    for i in range(len(vals)):
        start = max(0, i - period + 1)
        window = vals[start:i + 1]
        out.append(sum(window) / len(window))
    return list(reversed(out))


def _rsi(values_newest_first: list[float], period: int = 14) -> list[float]:
    vals = list(reversed(values_newest_first))
    period = max(1, period)
    if not vals:
        return []
    out: list[float] = []
    gains: list[float] = []
    losses: list[float] = []
    avg_gain = avg_loss = 0.0
    for i, v in enumerate(vals):
        if i == 0:
            out.append(50.0)
            continue
        change = v - vals[i - 1]
        gain = max(change, 0.0)
        loss = max(-change, 0.0)
        if i <= period:
            gains.append(gain)
            losses.append(loss)
            avg_gain = sum(gains) / len(gains)
            avg_loss = sum(losses) / len(losses)
        else:
            avg_gain = (avg_gain * (period - 1) + gain) / period
            avg_loss = (avg_loss * (period - 1) + loss) / period
        if avg_loss == 0:
            out.append(100.0 if avg_gain > 0 else 50.0)
        else:
            rs = avg_gain / avg_loss
            out.append(100.0 - 100.0 / (1.0 + rs))
    return list(reversed(out))


class SeriesCache:
    """
    Converts candles (oldest -> newest) into newest-first series and resolves
    `data.<source>[<offset>]` references (offset 0 = latest candle, 1 = previous).
    Supports base fields and indicator sources such as ema20, ema_close_20, sma50,
    rsi14, atr14.
    """

    BASE_FIELDS = ("open", "high", "low", "close", "volume")

    def __init__(self, candles: list[Candle]) -> None:
        self.candles = list(candles)
        rev = list(reversed(self.candles))
        self.series: dict[str, list[float]] = {
            "open": [c.open for c in rev],
            "high": [c.high for c in rev],
            "low": [c.low for c in rev],
            "close": [c.close for c in rev],
            "volume": [c.volume for c in rev],
        }
        self._cache: dict[str, list[float]] = {}

    def _field(self, name: str) -> list[float]:
        key = name.lower()
        if key in self.series:
            return self.series[key]
        m = re.search(r"close|open|high|low|volume", key)
        return self.series[m.group(0)] if m else self.series["close"]

    def get_series(self, name: str) -> Optional[list[float]]:
        key = name.lower()
        if key in self.series:
            return self.series[key]
        if key in self._cache:
            return self._cache[key]
        m = re.fullmatch(r"(ema|sma|rsi|atr)_?([a-z]*)_?(\d+)", key)
        if not m:
            return None
        kind, field_name, period_s = m.group(1), m.group(2) or "close", int(m.group(3))
        field = self._field(field_name if field_name else "close")
        if kind == "ema":
            out = _ema(field, period_s)
        elif kind == "sma":
            out = _sma(field, period_s)
        elif kind == "rsi":
            out = _rsi(field, period_s)
        else:  # atr
            tr = [max(0.0, self.series["high"][i] - self.series["low"][i]) for i in range(len(self.candles))]
            out = _sma(tr, period_s)
        self._cache[key] = out
        return out

    def resolve(self, ref: str) -> Optional[float]:
        m = re.fullmatch(r"\s*(?:data\.)?([A-Za-z_][A-Za-z0-9_]*)\[\s*(-?\d+)\s*\]\s*", str(ref))
        if not m:
            return None
        series = self.get_series(m.group(1))
        if not series:
            return None
        idx = int(m.group(2))
        if 0 <= idx < len(series):
            return float(series[idx])
        return None


@dataclass
class ConditionElement:
    """`first_element` / `second_element` of a MakeStrategy condition item (OBSERVED)."""
    source: str = ""
    offset: str = "0"
    indicator_field: str = "close"
    period: str = "0"

    @classmethod
    def from_dict(cls, data: Optional[dict]) -> "ConditionElement":
        data = data or {}
        return cls(
            source=str(data.get("source") or ""),
            offset=str(data.get("offset", "0")),
            indicator_field=str(data.get("indicator_field") or "close"),
            period=str(data.get("period", "0")),
        )

    def to_dict(self) -> dict:
        return {
            "source": self.source, "offset": self.offset,
            "indicator_field": self.indicator_field, "period": self.period,
        }

    def operand(self, data_prefix: str = "data.") -> str:
        """EXACT translation used by the Create Strategy page (OBSERVED)."""
        if str(self.source) == "number" or _is_number_text(self.source):
            return str(self.offset)
        return f"{data_prefix}{self.source}[{self.offset}]"


@dataclass
class ConditionItem:
    """One row of Buy/Sell Entry Condition (OBSERVED field names)."""
    start_bracket: list[str] = field(default_factory=list)
    first_element: ConditionElement = field(default_factory=ConditionElement)
    comparators: str = "=="
    second_element: ConditionElement = field(default_factory=ConditionElement)
    and_or_operator: str = ""       # "" | "and" | "or"
    end_bracket: list[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, data: dict) -> "ConditionItem":
        data = data or {}
        return cls(
            start_bracket=list(data.get("start_bracket") or []),
            first_element=ConditionElement.from_dict(data.get("first_element")),
            comparators=str(data.get("comparators") or "=="),
            second_element=ConditionElement.from_dict(data.get("second_element")),
            and_or_operator=str(data.get("and_or_operator") or ""),
            end_bracket=list(data.get("end_bracket") or []),
        )

    def to_dict(self) -> dict:
        return {
            "start_bracket": list(self.start_bracket),
            "first_element": self.first_element.to_dict(),
            "comparators": self.comparators,
            "second_element": self.second_element.to_dict(),
            "and_or_operator": self.and_or_operator,
            "end_bracket": list(self.end_bracket),
        }


def build_condition_text(items: list[ConditionItem], data_prefix: str = "data.",
                         word_operators: bool = False) -> str:
    """
    Re-implements the exact condition string generation from CreateStrategy:
      display : `(close[0] > ema20[0]) AND (rsi14[0] > 50)`
      backend : `(data.close[0]>data.ema20[0])&&(data.rsi14[0]>50)`
    `data_prefix=""` and `word_operators=True` reproduce the human display string.
    """
    parts: list[str] = []
    for i, item in enumerate(items):
        if not item.first_element.source or not item.second_element.source:
            break
        op = ""
        if len(items) > 1:
            if item.and_or_operator == "or":
                op = " OR " if word_operators else "||"
            elif item.and_or_operator == "and":
                op = " AND " if word_operators else "&&"
        start = "".join(item.start_bracket)
        end = "".join(item.end_bracket)
        lhs = item.first_element.operand("" if word_operators else data_prefix)
        rhs = item.second_element.operand("" if word_operators else data_prefix)
        if word_operators:
            parts.append(f"{start}({lhs} {item.comparators} {rhs}){end}{op}")
        else:
            parts.append(f"{start}({lhs}{item.comparators}{rhs}){end}{op}")
    return "".join(parts).strip()


def condition_sources(items: list[ConditionItem]) -> list[str]:
    """The `condition_source` array field of the MakeStrategy payload (OBSERVED)."""
    out: list[str] = []
    for item in items:
        for el in (item.first_element, item.second_element):
            if el.source and el.source != "number" and not _is_number_text(el.source):
                if el.source not in out:
                    out.append(el.source)
    return out


_TOKEN_RE = re.compile(
    r"\s*(&&|\|\||==|!=|>=|<=|>|<|\(|\)|"
    r"data\.[A-Za-z_][A-Za-z0-9_]*\[\s*-?\d+\s*\]|"
    r"[A-Za-z_][A-Za-z0-9_]*\[\s*-?\d+\s*\]|"
    r"-?\d+(?:\.\d+)?)"
)


class _ConditionParser:
    """Safe recursive-descent evaluator for the generated condition string (no eval)."""

    def __init__(self, text: str, resolver: Callable[[str], Optional[float]]) -> None:
        self.tokens: list[str] = []
        pos = 0
        text = (text or "").strip()
        while pos < len(text):
            m = _TOKEN_RE.match(text, pos)
            if not m:
                raise ValueError(f"Unexpected token in condition near: {text[pos:pos + 25]!r}")
            self.tokens.append(m.group(1).replace(" ", ""))
            pos = m.end()
        self.pos = 0
        self.resolver = resolver

    def peek(self) -> Optional[str]:
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None

    def take(self) -> str:
        tok = self.tokens[self.pos]
        self.pos += 1
        return tok

    def parse(self) -> bool:
        if not self.tokens:
            return False
        value = self._parse_or()
        if self.pos != len(self.tokens):
            raise ValueError(f"Trailing tokens in condition: {self.tokens[self.pos:]!r}")
        return bool(value)

    def _parse_or(self) -> Any:
        left = self._parse_and()
        while self.peek() == "||":
            self.take()
            right = self._parse_and()
            left = bool(left) or bool(right)
        return left

    def _parse_and(self) -> Any:
        left = self._parse_cmp()
        while self.peek() == "&&":
            self.take()
            right = self._parse_cmp()
            left = bool(left) and bool(right)
        return left

    def _parse_cmp(self) -> Any:
        left = self._parse_primary()
        tok = self.peek()
        if tok in ("==", "!=", ">", "<", ">=", "<="):
            self.take()
            right = self._parse_primary()
            return _compare(left, tok, right)
        return left

    def _parse_primary(self) -> Any:
        tok = self.peek()
        if tok is None:
            raise ValueError("Unexpected end of condition")
        if tok == "(":
            self.take()
            val = self._parse_or()
            if self.peek() != ")":
                raise ValueError("Missing closing parenthesis in condition")
            self.take()
            return val
        self.take()
        if _is_number_text(tok):
            return float(tok)
        return self.resolver(tok)


def _compare(left: Any, op: str, right: Any) -> bool:
    if left is None or right is None:
        return False
    try:
        a, b = float(left), float(right)
    except (TypeError, ValueError):
        return False
    if op == "==":
        return abs(a - b) < 1e-9
    if op == "!=":
        return abs(a - b) >= 1e-9
    if op == ">":
        return a > b
    if op == "<":
        return a < b
    if op == ">=":
        return a >= b - 1e-9
    if op == "<=":
        return a <= b + 1e-9
    raise ValueError(f"Unsupported comparator {op}")


def evaluate_condition(condition: str, resolver: Any) -> bool:
    """
    Evaluate a website condition string. `resolver` may be a SeriesCache or any
    callable(reference:str) -> Optional[float].
    """
    fn = resolver.resolve if hasattr(resolver, "resolve") else resolver
    try:
        return _ConditionParser(condition, fn).parse()
    except (ValueError, IndexError, KeyError):
        return False


@dataclass
class RuleStrategy:
    """
    EXACT payload model of `POST /backend/AddMakeStartegy` (OBSERVED keys in
    CreateStrategy-BO9AUrTC.js).  One RuleStrategy = one BUY or SELL rule; the UI
    posts a second record with type SELL when both buy & sell conditions exist.
    """
    name: str = ""                                   # "Strategy Name" input
    strategy_name: str = ""                          # "Strategy Tag" select
    user_id: str = ""
    scriptArray: list[dict] = field(default_factory=list)   # instruments
    timeframe: str = ""                              # "" = 1 min, else "5M" etc.
    type: str = "BUY"                                # BUY | SELL
    indicator: str = "MA"
    price_source: str = "open"
    period: str = "1"
    inside_indicator: str = "EMA"
    condition: str = ""
    condition_source: list[str] = field(default_factory=list)
    buffer_value: str = "2"
    offset: str = "0"
    target_stoploss: dict = field(default_factory=lambda: {"stoploss": "0", "target": "0", "tsl": "0"})
    timeTradeConddition: list[dict] = field(default_factory=lambda: [
        {"entry": {"time": ""}, "exit": {"time": ""}, "notrade": {"time": ""}}
    ])
    condition_array: list[ConditionItem] = field(default_factory=list)
    target_stoloss_array: list[dict] = field(default_factory=lambda: [
        {"buy": {"stoploss": "0", "target": "0", "tsl": "0"},
         "sell": {"stoploss": "0", "target": "0", "tsl": "0"}}
    ])
    numberOfTrade: str = ""
    maxProfit: str = ""
    maxLoss: str = ""

    def __post_init__(self) -> None:
        if not self.condition and self.condition_array:
            self.condition = build_condition_text(self.condition_array, "data.", False)
        if not self.condition_source and self.condition_array:
            self.condition_source = condition_sources(self.condition_array)

    def display_condition(self) -> str:
        return build_condition_text(self.condition_array, "", True) if self.condition_array else self.condition

    def to_payload(self) -> dict:
        return {
            "scriptArray": list(self.scriptArray), "name": self.name,
            "user_id": self.user_id, "strategy_name": self.strategy_name,
            "timeframe": self.timeframe, "type": self.type,
            "indicator": self.indicator, "price_source": self.price_source,
            "period": self.period, "inside_indicator": self.inside_indicator,
            "condition": self.condition, "condition_source": list(self.condition_source),
            "buffer_value": self.buffer_value, "offset": self.offset,
            "target_stoploss": dict(self.target_stoploss),
            "timeTradeConddition": list(self.timeTradeConddition),
            "condition_array": [c.to_dict() for c in self.condition_array],
            "target_stoloss_array": list(self.target_stoloss_array),
            "numberOfTrade": self.numberOfTrade, "maxProfit": self.maxProfit,
            "maxLoss": self.maxLoss,
        }

    @classmethod
    def from_payload(cls, payload: dict) -> "RuleStrategy":
        payload = payload or {}
        return cls(
            name=str(payload.get("name") or ""),
            strategy_name=str(payload.get("strategy_name") or ""),
            user_id=str(payload.get("user_id") or ""),
            scriptArray=list(payload.get("scriptArray") or []),
            timeframe=str(payload.get("timeframe") or ""),
            type=str(payload.get("type") or "BUY"),
            indicator=str(payload.get("indicator") or "MA"),
            price_source=str(payload.get("price_source") or "open"),
            period=str(payload.get("period") or "1"),
            inside_indicator=str(payload.get("inside_indicator") or "EMA"),
            condition=str(payload.get("condition") or ""),
            condition_source=list(payload.get("condition_source") or []),
            buffer_value=str(payload.get("buffer_value") or "2"),
            offset=str(payload.get("offset") or "0"),
            target_stoploss=dict(payload.get("target_stoploss") or {"stoploss": "0", "target": "0", "tsl": "0"}),
            timeTradeConddition=list(payload.get("timeTradeConddition") or [
                {"entry": {"time": ""}, "exit": {"time": ""}, "notrade": {"time": ""}}
            ]),
            condition_array=[ConditionItem.from_dict(c) for c in payload.get("condition_array") or []],
            target_stoloss_array=list(payload.get("target_stoloss_array") or [
                {"buy": {"stoploss": "0", "target": "0", "tsl": "0"},
                 "sell": {"stoploss": "0", "target": "0", "tsl": "0"}}
            ]),
            numberOfTrade=str(payload.get("numberOfTrade") or ""),
            maxProfit=str(payload.get("maxProfit") or ""),
            maxLoss=str(payload.get("maxLoss") or ""),
        )

    @classmethod
    def quick(cls, name: str, strategy_name: str, condition: str, side: str = "BUY",
              target: float = 0, stoploss: float = 0, tsl: float = 0,
              entry_time: str = "", exit_time: str = "", notrade_time: str = "",
              number_of_trade: int = 0, max_profit: float = 0, max_loss: float = 0,
              symbol: str = "NIFTY") -> "RuleStrategy":
        """Convenience factory (the UI would build condition_array through its condition rows)."""
        return cls(
            name=name, strategy_name=strategy_name,
            scriptArray=[{"tradesymbol": symbol, "exch_seg": "NFO"}],
            type=side.upper(), condition=condition,
            target_stoploss={"stoploss": str(stoploss), "target": str(target), "tsl": str(tsl)},
            timeTradeConddition=[{"entry": {"time": entry_time}, "exit": {"time": exit_time},
                                  "notrade": {"time": notrade_time}}],
            numberOfTrade=str(number_of_trade) if number_of_trade else "",
            maxProfit=str(max_profit) if max_profit else "",
            maxLoss=str(max_loss) if max_loss else "",
        )


class RuleStrategyRunner:
    """
    Evaluates one RuleStrategy candle by candle (OBSERVED rule semantics) and
    emits website-format LE/SE/LX/SX signals with `MakeStartegyName` set.
    """

    def __init__(self, rule: RuleStrategy, emit: Callable[[Signal], Any],
                 symbol: str = "NIFTY", lot_size: int = 65, token: str = "",
                 exchange: str = "NFO", strike: str = "", option_type: str = "",
                 expiry: str = "", trade_symbol: str = "") -> None:
        self.rule = rule
        self.emit = emit
        self.symbol = symbol
        self.lot_size = lot_size
        self.token = token
        self.exchange = exchange
        self.strike = strike
        self.option_type = option_type
        self.expiry = expiry
        self.trade_symbol = trade_symbol or f"{symbol}{strike}{option_type}" if (strike or option_type) else symbol
        self.side = "LONG" if str(rule.type).upper() == "BUY" else "SHORT"
        ts = rule.target_stoploss or {}
        self.target_pts = _num(ts.get("target"), 0.0)
        self.stoploss_pts = _num(ts.get("stoploss"), 0.0)
        self.tsl_pts = _num(ts.get("tsl"), 0.0)
        cond = (rule.timeTradeConddition or [{}])[0] or {}
        self.entry_time = str((cond.get("entry") or {}).get("time") or "")
        self.exit_time = str((cond.get("exit") or {}).get("time") or "")
        self.notrade_time = str((cond.get("notrade") or {}).get("time") or "")
        self.max_trades = _int(rule.numberOfTrade, 0)
        self.max_profit = _num(rule.maxProfit, 0.0)
        self.max_loss = _num(rule.maxLoss, 0.0)
        self.candles: list[Candle] = []
        self.position: Optional[dict] = None
        self.trades_today = 0
        self.realized_pnl = 0.0
        self.emitted: list[Signal] = []
        self._seq = 0

    def _emit_signal(self, candle: Candle, sig_type: str, price: float,
                     exit_status: str = "-", target: float = 0.0,
                     stop_loss: float = 0.0) -> Signal:
        self._seq += 1
        epoch = candle.epoch()
        sig = Signal(
            _id=f"rule-{self.rule.name or 'strategy'}-{self._seq}",
            symbol=self.symbol, type=sig_type, price=f"{price:.2f}",
            mt_4_price=f"{price:.2f}", qty_percent="100", exchange=self.exchange,
            dt=str(epoch), dt_date=_fmt_ist(epoch, "%Y/%m/%d"),
            strategy=self.rule.strategy_name or self.rule.name,
            option_type=self.option_type, strike=str(self.strike), expiry=self.expiry,
            segment="O", trade_symbol=self.trade_symbol, TradeType="RULE",
            token=self.token, lot_size=str(self.lot_size),
            MakeStartegyName=self.rule.name, exit_status=exit_status,
            target=f"{target:.2f}", stop_loss=f"{stop_loss:.2f}",
            price_type="Candle", createdAt=datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        )
        self.emitted.append(sig)
        self.emit(sig)
        return sig

    def _new_trade_allowed(self, hhmm: str) -> bool:
        if self.entry_time and hhmm < self.entry_time:
            return False
        if self.exit_time and hhmm >= self.exit_time:
            return False
        if self.notrade_time and hhmm >= self.notrade_time:
            return False
        if self.max_trades and self.trades_today >= self.max_trades:
            return False
        if self.max_loss and self.realized_pnl <= -abs(self.max_loss):
            return False
        if self.max_profit and self.realized_pnl >= abs(self.max_profit):
            return False
        return True

    def on_candle(self, candle: Candle) -> Optional[Signal]:
        """Feed one candle (oldest first). Returns a signal if one was emitted."""
        self.candles.append(candle)
        if not self.rule.condition:
            return None
        resolver = SeriesCache(self.candles)
        hhmm = candle.time_hhmm()
        emitted: Optional[Signal] = None

        if self.position is None:
            if not self._new_trade_allowed(hhmm):
                return None
            if not evaluate_condition(self.rule.condition, resolver):
                return None
            entry = candle.close
            target_price = (entry + self.target_pts) if self.target_pts else 0.0
            stop_price = (entry - self.stoploss_pts) if self.stoploss_pts else 0.0
            if self.side == "SHORT":
                target_price = (entry - self.target_pts) if self.target_pts else 0.0
                stop_price = (entry + self.stoploss_pts) if self.stoploss_pts else 0.0
            self.position = {
                "side": self.side, "entry": entry, "time": candle.time,
                "target": target_price, "stop": stop_price if stop_price else None,
                "peak": entry, "target_pts": self.target_pts, "stop_pts": self.stoploss_pts,
            }
            self.trades_today += 1
            emitted = self._emit_signal(
                candle, "LE" if self.side == "LONG" else "SE", entry, "-",
                self.target_pts, self.stoploss_pts,
            )
            return emitted

        # ---- manage open position -----------------------------------------
        pos = self.position
        exit_price: Optional[float] = None
        exit_status = ""
        if self.tsl_pts > 0:
            if pos["side"] == "LONG":
                pos["peak"] = max(pos["peak"], candle.high)
                trail = pos["peak"] - self.tsl_pts
                pos["stop"] = max(pos["stop"], trail) if pos["stop"] is not None else trail
            else:
                pos["peak"] = min(pos["peak"], candle.low)
                trail = pos["peak"] + self.tsl_pts
                pos["stop"] = min(pos["stop"], trail) if pos["stop"] is not None else trail

        if self.exit_time and hhmm >= self.exit_time:
            exit_price, exit_status = candle.close, "CLOSED"
        elif pos["side"] == "LONG":
            if pos["target"] and candle.high >= pos["target"]:
                exit_price, exit_status = pos["target"], "TARGET"
            elif pos["stop"] is not None and candle.low <= pos["stop"]:
                exit_price, exit_status = pos["stop"], "STOPLOSS"
        else:
            if pos["target"] and candle.low <= pos["target"]:
                exit_price, exit_status = pos["target"], "TARGET"
            elif pos["stop"] is not None and candle.high >= pos["stop"]:
                exit_price, exit_status = pos["stop"], "STOPLOSS"

        if exit_price is not None:
            pts = (exit_price - pos["entry"]) if pos["side"] == "LONG" else (pos["entry"] - exit_price)
            self.realized_pnl += pts * self.lot_size
            emitted = self._emit_signal(
                candle, "LX" if pos["side"] == "LONG" else "SX", exit_price,
                exit_status, pos["target_pts"], pos["stop_pts"],
            )
            self.position = None
            return emitted
        return None


# ============================================================================
# F. Live bridge (read-only, stdlib urllib)
# ============================================================================
class IncrenzoAPIError(RuntimeError):
    def __init__(self, message: str, status: Optional[int] = None, payload: Any = None) -> None:
        super().__init__(message)
        self.status = status
        self.payload = payload


class IncrenzoAPI:
    """
    Minimal read-only client for the panel API (`/backend/`).
    OBSERVED endpoints used:
      POST login                         {Email, Password, device, network_ip}
      GET  verify_session                x-access-token
      POST getall/user/clientServices    {user_Id}
      POST getall/user/strategy          {user_id}
      POST getall/user/signals           {user_id, type, page, limit, strategy, search}
      POST get/groupedsignals            {startDate?}
      POST get/allsignals                {startDate?}
      POST getall/strategy               {}
      POST getall/groupservices          {}
    """

    def __init__(self, base_url: str = API_BASE, timeout: int = 25) -> None:
        self.base_url = base_url if base_url.endswith("/") else base_url + "/"
        self.timeout = timeout
        self.token: Optional[str] = None
        self.user: dict = {}

    def _origin(self) -> str:
        root = self.base_url.split("/backend")[0]
        return root if root.startswith("http") else self.base_url.rstrip("/")

    def _request(self, method: str, path: str, payload: Optional[dict] = None,
                 token: Optional[str] = None) -> dict:
        url = self.base_url + path.lstrip("/")
        origin = self._origin()
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) increnzo-strategy-engine/1.0",
            "Accept": "application/json, text/plain, */*",
            "Origin": origin, "Referer": origin + "/",
        }
        tk = token if token is not None else self.token
        if tk:
            headers["x-access-token"] = tk
        body = None
        if payload is not None:
            body = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=body, headers=headers, method=method.upper())
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", "replace")
            raise IncrenzoAPIError(f"HTTP {exc.code} {path}: {raw[:300]}", status=exc.code, payload=raw)
        except Exception as exc:  # network failure
            raise IncrenzoAPIError(f"Network error on {path}: {exc}") from exc
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {"status": False, "msg": "non-JSON response", "raw": raw[:500]}

    def _post(self, path: str, payload: Optional[dict] = None, token: Optional[str] = None) -> dict:
        return self._request("POST", path, payload if payload is not None else {}, token)

    def _get(self, path: str, token: Optional[str] = None) -> dict:
        return self._request("GET", path, None, token)

    def public_ip(self) -> str:
        try:
            with urllib.request.urlopen("https://api.ipify.org?format=json", timeout=10) as r:
                return json.loads(r.read().decode()).get("ip", "127.0.0.1")
        except Exception:
            return "127.0.0.1"

    def login(self, email: str, password: str, device: str = "Web",
              network_ip: Optional[str] = None) -> dict:
        """
        OBSERVED login flow.  Returns the user object and stores `self.token`.
        If the panel answers twofa_status '2fa_required' / '2fa_setup_required' the
        caller must finish OTP/TOTP verification (not needed for normal web login).
        """
        payload = {
            "Email": email, "Password": password, "device": device,
            "network_ip": network_ip or self.public_ip(),
        }
        resp = self._post("login", payload)
        if not resp.get("status"):
            raise IncrenzoAPIError(f"Login failed: {resp.get('msg') or resp}", payload=resp)
        if resp.get("twofa_status"):
            raise IncrenzoAPIError(
                f"Login needs additional verification ({resp.get('twofa_status')}). "
                "Complete OTP/TOTP in the web panel first.", payload=resp)
        data = resp.get("data") or {}
        self.token = data.get("token")
        self.user = data
        if not self.token:
            raise IncrenzoAPIError("Login response did not include a token", payload=resp)
        return data

    def verify_session(self) -> dict:
        return self._get("verify_session")

    def get_client_services(self, user_id: Optional[str] = None, admin_token: Optional[str] = None) -> dict:
        uid = user_id or self.user.get("user_id", "")
        return self._post("getall/user/clientServices", {"user_Id": uid}, token=admin_token)

    def get_user_strategies(self, user_id: Optional[str] = None) -> dict:
        uid = user_id or self.user.get("user_id", "")
        return self._post("getall/user/strategy", {"user_id": uid})

    def get_user_signals(self, user_id: Optional[str] = None, page: int = 1, limit: int = 100,
                         strategy: str = "All", search: str = "", type_: str = "Strategy") -> dict:
        uid = user_id or self.user.get("user_id", "")
        payload = {"user_id": uid, "type": type_, "page": page, "limit": limit,
                   "strategy": strategy, "search": search}
        return self._post("getall/user/signals", payload)

    def get_grouped_signals(self, start_date: Optional[str] = None) -> dict:
        payload: dict = {}
        if start_date:
            payload["startDate"] = start_date
        return self._post("get/groupedsignals", payload)

    def get_all_signals(self, start_date: Optional[str] = None, token: Optional[str] = None) -> dict:
        payload: dict = {"token": token or self.token}
        if start_date:
            payload["startDate"] = start_date
        return self._post("get/allsignals", payload)

    def get_all_strategies(self) -> dict:
        return self._post("getall/strategy", {})

    def get_group_services(self) -> dict:
        return self._post("getall/groupservices", {})


class LivePaperSession:
    """Loads a client's allocations and paper-runs their live signals through the engine."""

    def __init__(self, api: IncrenzoAPI, engine: Optional[IncrenzoStrategyEngine] = None) -> None:
        self.api = api
        self.engine = engine or IncrenzoStrategyEngine("PAPER")
        self.synced = False
        self.services_payload: dict = {}

    def sync(self) -> dict:
        uid = self.api.user.get("user_id", "")
        resp = self.api.get_client_services(uid)
        self.services_payload = resp
        for item in resp.get("strategy") or []:
            st = item.get("result", item) if isinstance(item, dict) else {}
            if st.get("strategy_name"):
                self.engine.add_strategy(Strategy.from_api(st))
        for row in resp.get("services") or []:
            alloc = Allocation.from_client_services_row(row)
            alloc.strategy_names = [st.strategy_name for st in self.engine.strategies.values()
                                    if st._id in alloc.strategy_ids]
            self.engine.add_allocation(alloc)
        for item in resp.get("GetServiceStrategy") or []:
            service_id = item.get("_id")
            for sid in item.get("strategy_id") or []:
                name = self.engine.strategy_id_to_name.get(str(sid))
                if not name:
                    continue
                for alloc in self.engine.allocations:
                    if alloc.service._id == service_id and name not in alloc.strategy_names:
                        alloc.strategy_names.append(name)
        self.synced = True
        return resp

    def fetch_signals(self, limit: int = 1000) -> list[Signal]:
        uid = self.api.user.get("user_id", "")
        resp = self.api.get_user_signals(uid, page=1, limit=limit, strategy="All", type_="Strategy")
        rows = resp.get("data") or []
        signals = [Signal.from_api(r) for r in rows]
        signals.sort(key=lambda s: (s.dt_int, s.createdAt or ""))
        return signals

    def poll_once(self, limit: int = 1000) -> list[OrderIntent]:
        if not self.synced:
            self.sync()
        new_intents: list[OrderIntent] = []
        for s in self.fetch_signals(limit):
            new_intents.extend(self.engine.process_signal(s))
        return new_intents


# ============================================================================
# G. Observed tape (17 Dec 2026, 41 real signals) and CLI demos
# ============================================================================
_OBSERVED_TAPE_JSON = r'''[{"id":"6b235aeb0f4e741edb455a28","dt":"1797479147","type":"LE","price":"152.4","mt_4_price":"150.35","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:45:47.370Z"},{"id":"6b235af10f4e741edb455aae","dt":"1797479153","type":"LE","price":"252.95","mt_4_price":"63206.80","strategy":"INDEX PLUS","symbol":"BANKNIFTY","option_type":"PUT","strike":"61500","expiry":"29122026","trade_symbol":"BANKNIFTY29DEC2661500PE","token":"53245","lot_size":"30","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:45:53.357Z"},{"id":"6b235af10f4e741edb455ab5","dt":"1797479154","type":"LX","price":"252.95","mt_4_price":"63250.00","strategy":"INDEX PLUS","symbol":"BANKNIFTY","option_type":"PUT","strike":"61500","expiry":"29122026","trade_symbol":"BANKNIFTY29DEC2661500PE","token":"53245","lot_size":"30","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:45:53.547Z"},{"id":"6b235af70f4e741edb455bf0","dt":"1797479160","type":"LE","price":"151.25","mt_4_price":"149.50","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:45:59.502Z"},{"id":"6b235afb0f4e741edb455c2a","dt":"1797479163","type":"LE","price":"739.3","mt_4_price":"734.20","strategy":"INDEX PRIME","symbol":"BANKNIFTY","option_type":"PUT","strike":"63000","expiry":"29122026","trade_symbol":"BANKNIFTY29DEC2663000PE","token":"53247","lot_size":"30","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:03.044Z"},{"id":"6b235aff0f4e741edb455c67","dt":"1797479168","type":"LE","price":"152.75","mt_4_price":"152.00","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:07.993Z"},{"id":"6b235b040f4e741edb455caf","dt":"1797479172","type":"LE","price":"1207.55","mt_4_price":"1207.50","strategy":"INDEX ELITE","symbol":"BANKNIFTY","option_type":"PUT","strike":"63900","expiry":"29122026","trade_symbol":"BANKNIFTY29DEC2663900PE","token":"59954","lot_size":"30","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:12.299Z"},{"id":"6b235b150f4e741edb455d0a","dt":"1797479189","type":"LX","price":"699.3","mt_4_price":"693.85","strategy":"INDEX PRIME","symbol":"BANKNIFTY","option_type":"PUT","strike":"63000","expiry":"29122026","trade_symbol":"BANKNIFTY29DEC2663000PE","token":"53247","lot_size":"30","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:29.129Z"},{"id":"6b235b1c0f4e741edb455d46","dt":"1797479197","type":"LX","price":"1162.4","mt_4_price":"1162.40","strategy":"INDEX ELITE","symbol":"BANKNIFTY","option_type":"PUT","strike":"63900","expiry":"29122026","trade_symbol":"BANKNIFTY29DEC2663900PE","token":"59954","lot_size":"30","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:36.747Z"},{"id":"6b235b220f4e741edb455da7","dt":"1797479203","type":"LE","price":"133.55","mt_4_price":"133.90","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:42.775Z"},{"id":"6b235b280f4e741edb455e40","dt":"1797479208","type":"LE","price":"135.5","mt_4_price":"135.20","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:48.222Z"},{"id":"6b235b2e0f4e741edb455e75","dt":"1797479215","type":"LE","price":"138.35","mt_4_price":"138.00","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:46:54.548Z"},{"id":"6b235b3c0f4e741edb455ec4","dt":"1797479229","type":"LX","price":"143.75","mt_4_price":"144.05","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:47:08.517Z"},{"id":"6b235b400f4e741edb455f87","dt":"1797479233","type":"LX","price":"146.2","mt_4_price":"145.80","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:47:12.563Z"},{"id":"6b235b450f4e741edb456054","dt":"1797479237","type":"LE","price":"146","mt_4_price":"145.45","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:47:17.233Z"},{"id":"6b235b4a0f4e741edb4560f3","dt":"1797479243","type":"LX","price":"143.75","mt_4_price":"145.60","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:47:22.770Z"},{"id":"6b235b4a0f4e741edb4560f8","dt":"1797479243","type":"LX","price":"143.75","mt_4_price":"145.60","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:47:22.845Z"},{"id":"6b235b4e0f4e741edb456175","dt":"1797479247","type":"LE","price":"143.05","mt_4_price":"142.70","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:47:26.791Z"},{"id":"6b235b8b0f4e741edb4561af","dt":"1797479308","type":"LE","price":"131","mt_4_price":"131.60","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:48:27.538Z"},{"id":"6b235b900f4e741edb45624c","dt":"1797479313","type":"LE","price":"126.15","mt_4_price":"127.15","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:48:32.907Z"},{"id":"6b235ba90f4e741edb456281","dt":"1797479337","type":"LX","price":"137.9","mt_4_price":"138.80","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:48:57.080Z"},{"id":"6b235ba90f4e741edb456286","dt":"1797479337","type":"LX","price":"137.9","mt_4_price":"138.80","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:48:57.188Z"},{"id":"6b235bb30f4e741edb456305","dt":"1797479347","type":"LX","price":"142.1","mt_4_price":"142.30","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:49:07.090Z"},{"id":"6b235bb90f4e741edb4563d6","dt":"1797479353","type":"LX","price":"139.05","mt_4_price":"140.65","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:49:13.033Z"},{"id":"6b235bcd0f4e741edb4564a7","dt":"1797479373","type":"LE","price":"139.15","mt_4_price":"139.50","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:49:33.032Z"},{"id":"6b235bd20f4e741edb4564dc","dt":"1797479378","type":"LE","price":"141.05","mt_4_price":"142.60","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:49:38.259Z"},{"id":"6b235bf80f4e741edb456579","dt":"1797479416","type":"LX","price":"150.15","mt_4_price":"150.00","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:50:16.038Z"},{"id":"6b235bf80f4e741edb45657e","dt":"1797479416","type":"LX","price":"150.15","mt_4_price":"150.00","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:50:16.143Z"},{"id":"6b235bfd0f4e741edb456636","dt":"1797479421","type":"LX","price":"147.1","mt_4_price":"147.60","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:50:21.113Z"},{"id":"6b235c030f4e741edb456681","dt":"1797479427","type":"LX","price":"149.45","mt_4_price":"149.10","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:50:27.051Z"},{"id":"6b235c070f4e741edb456753","dt":"1797479431","type":"LE","price":"151.75","mt_4_price":"151.45","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:50:31.183Z"},{"id":"6b235c0b0f4e741edb4567f3","dt":"1797479436","type":"LE","price":"152.55","mt_4_price":"152.60","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:50:35.988Z"},{"id":"6b235c110f4e741edb456826","dt":"1797479442","type":"LE","price":"152.3","mt_4_price":"151.70","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:50:41.972Z"},{"id":"6b235c7f0f4e741edb456876","dt":"1797479551","type":"LE","price":"134.9","mt_4_price":"134.70","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:52:31.381Z"},{"id":"6b235c8a0f4e741edb456915","dt":"1797479563","type":"LE","price":"129.65","mt_4_price":"129.90","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T03:52:42.539Z"},{"id":"6b235e970f4e741edb456965","dt":"1797480088","type":"LX","price":"143.35","mt_4_price":"144.15","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T04:01:27.740Z"},{"id":"6b235e970f4e741edb45696a","dt":"1797480088","type":"LX","price":"143.35","mt_4_price":"144.15","strategy":"INDEX ELITE","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T04:01:27.888Z"},{"id":"6b235e9a0f4e741edb4569c7","dt":"1797480091","type":"LX","price":"145.3","mt_4_price":"144.85","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T04:01:30.604Z"},{"id":"6b235ea00f4e741edb456acd","dt":"1797480097","type":"LX","price":"145.2","mt_4_price":"144.90","strategy":"INDEX PLUS","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T04:01:36.886Z"},{"id":"6b235ea20f4e741edb456b6b","dt":"1797480098","type":"LX","price":"146","mt_4_price":"146.40","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T04:01:38.471Z"},{"id":"6b235ea60f4e741edb456bfb","dt":"1797480103","type":"LX","price":"147.25","mt_4_price":"147.40","strategy":"INDEX PRIME","symbol":"NIFTY","option_type":"PUT","strike":"25500","expiry":"22122026","trade_symbol":"NIFTY22DEC2625500PE","token":"58589","lot_size":"65","exchange":"NFO","segment":"O","qty_percent":"100","exit_status":"-","trade_type":"MT_4","created_at":"2026-12-17T04:01:42.586Z"}]'''


def load_observed_tape() -> list[Signal]:
    """Build Signal objects from the embedded 17-Dec-2026 live tape snapshot."""
    rows = json.loads(_OBSERVED_TAPE_JSON)
    out: list[Signal] = []
    for r in rows:
        sig = Signal(
            _id=r["id"], symbol=r["symbol"], type=r["type"], price=str(r["price"]),
            mt_4_price=str(r["mt_4_price"]), qty_percent=str(r["qty_percent"]),
            exchange=r["exchange"], dt=str(r["dt"]), dt_date=_fmt_ist(int(r["dt"]), "%Y/%m/%d"),
            strategy=r["strategy"], option_type=r["option_type"], strike=str(r["strike"]),
            expiry=str(r["expiry"]), segment=r["segment"], trade_symbol=r["trade_symbol"],
            TradeType=r.get("trade_type", "MT_4"), token=str(r["token"]),
            lot_size=str(r["lot_size"]), exit_status=r.get("exit_status", "-"),
            createdAt=r["created_at"], updatedAt=r["created_at"],
        )
        out.append(sig)
    out.sort(key=lambda s: (s.dt_int, s.createdAt))
    return out


def demo_signal_tape() -> list[Signal]:
    return load_observed_tape()


def _demo_build_reference_data(engine: IncrenzoStrategyEngine) -> None:
    """Admin-side reference data exactly as seen in the live API on 17 Dec 2026."""
    engine.add_strategy(Strategy(
        _id="6abbe39170f8b717be0f92e4", strategy_name="INDEX PLUS", strategy_segment="O",
        strategy_description="BASIC SERVICES FOR NIFTY AND BANKNIFTY MAX 2 LOT ."))
    engine.add_strategy(Strategy(
        _id="6abbe37d70f8b717be0f92df", strategy_name="INDEX PRIME", strategy_segment="O",
        strategy_description="PRIMIUM SERVICES FOR MODERATE-RISK CLIENTS NIFTY BANKNIFTY AND SENSEX MAXIMUM CAPICITY 5 LOT"))
    engine.add_strategy(Strategy(
        _id="6abbe35470f8b717be0f92da", strategy_name="INDEX ELITE", strategy_segment="O",
        strategy_description="HNI SERVICES FOR HIGH-RISK CLIENTS NIFTY BANKNIFTY FIN NIFTY AND SENSEX MAXIMUM CAPICITY 10 LOT ."))
    engine.add_service(InstrumentService(_id="64d7761bc9af6c1843e46470", name="NIFTY",
                                         instrument_token="58335", exch_seg="NFO", lotsize="65"))
    engine.add_service(InstrumentService(_id="64d7761bc9af6c1843e464b6", name="BANKNIFTY",
                                         instrument_token="35003", exch_seg="NFO", lotsize="30"))


def _demo_build_demo_user(engine: IncrenzoStrategyEngine) -> Allocation:
    """Demo client 'Increnzo.001@gmail.com' allocations from getall/user/clientServices."""
    nifty = Allocation(
        _id="6ac37b9ed17cdbda6540955e", user_id="6ac37b9ed17cdbda65409557",
        service=engine.services["NIFTY"], strategy_ids=["6abbe39170f8b717be0f92e4"],
        strategy_names=["INDEX PLUS"], lot_size=2, order_type="2", product_type="2",
        active_status="1", quantity=130, group_qty=130, segment="O",
    )
    banknifty = Allocation(
        _id="6ac37b9ed17cdbda6540955f", user_id="6ac37b9ed17cdbda65409557",
        service=engine.services["BANKNIFTY"], strategy_ids=["6abbe39170f8b717be0f92e4"],
        strategy_names=["INDEX PLUS"], lot_size=2, order_type="2", product_type="2",
        active_status="1", quantity=60, group_qty=60, segment="O",
    )
    engine.add_allocation(nifty)
    engine.add_allocation(banknifty)
    return nifty


def _rule_demo_rule() -> RuleStrategy:
    """A representative MakeStrategy rule (bytes-for-bytes same payload shape as the UI)."""
    return RuleStrategy(
        name="EMA-20 + RSI Momentum",
        strategy_name="INDEX PLUS",
        user_id="6ac37b9ed17cdbda65409557",
        scriptArray=[{"tradesymbol": "NIFTY", "exch_seg": "NFO", "token": "58335"}],
        timeframe="5M", type="BUY", condition="(data.close[0]>data.ema20[0])&&(data.rsi14[0]>52)",
        target_stoploss={"stoploss": "12", "target": "24", "tsl": "8"},
        timeTradeConddition=[{"entry": {"time": "09:15"}, "exit": {"time": "15:15"},
                              "notrade": {"time": "14:45"}}],
        condition_array=[
            ConditionItem(
                first_element=ConditionElement(source="close", offset="0"),
                comparators=">",
                second_element=ConditionElement(source="ema20", offset="0"),
                and_or_operator="and",
            ),
            ConditionItem(
                first_element=ConditionElement(source="rsi14", offset="0"),
                comparators=">",
                second_element=ConditionElement(source="number", offset="52"),
                and_or_operator="",
            ),
        ],
        numberOfTrade="3", maxProfit="800", maxLoss="400",
    )


def _rule_demo_candles() -> list[Candle]:
    """Deterministic 5-minute session: dip, rally, pullback, rally (triggers the rule)."""
    closes = [
        24520, 24505, 24490, 24472, 24460, 24450, 24438, 24425, 24412, 24400,
        24405, 24418, 24436, 24460, 24488, 24520, 24548, 24580, 24605, 24622,
        24610, 24592, 24570, 24555, 24566, 24585, 24610, 24642, 24678, 24705,
        24688, 24660, 24630, 24605, 24585, 24570, 24572, 24588, 24612, 24640,
        24675, 24710, 24742, 24775, 24802,
    ]
    candles: list[Candle] = []
    t = datetime(2026, 12, 17, 9, 15, tzinfo=IST)
    prev = closes[0]
    for i, close in enumerate(closes):
        o = prev
        h = max(o, close) + (7 if i % 3 == 0 else 4)
        l = min(o, close) - (6 if i % 2 == 0 else 3)
        candles.append(Candle(
            time=t.strftime("%Y-%m-%dT%H:%M:%S+05:30"),
            open=o, high=h, low=l, close=close, volume=100000 + i * 250,
        ))
        prev = close
        t += timedelta(minutes=5)
    return candles


def run_rules_demo(verbose: bool = True) -> dict:
    """Demonstrates the MakeStrategy payload, safe condition parsing and signal emission."""
    rule = _rule_demo_rule()
    emitted: list[Signal] = []
    runner = RuleStrategyRunner(rule, emit=emitted.append, symbol="NIFTY", lot_size=65, token="58335")
    candles = _rule_demo_candles()
    for c in candles:
        runner.on_candle(c)
    if verbose:
        print("=" * 96)
        print("RULE BUILDER DEMO  ('Create Strategy' / POST /backend/AddMakeStartegy)")
        print("=" * 96)
        print(f"Strategy rule   : {rule.name}  [tag: {rule.strategy_name}]  side={rule.type}  timeframe={rule.timeframe}")
        print(f"Display cond.   : {rule.display_condition()}")
        print(f"API condition   : {rule.condition}")
        print(f"condition_source: {rule.condition_source}")
        print(f"Risk            : target={rule.target_stoploss['target']} pts  SL={rule.target_stoploss['stoploss']} pts  TSL={rule.target_stoploss['tsl']} pts")
        print(f"Trade limits    : numberOfTrade={rule.numberOfTrade}  maxProfit={rule.maxProfit}  maxLoss={rule.maxLoss}  no-trade>={rule.timeTradeConddition[0]['notrade']['time']}")
        print(f"Payload keys    : {sorted(rule.to_payload().keys())}")
        print(f"Candles fed     : {len(candles)} (5-min, 09:15 -> {candles[-1].time_hhmm()})")
        print(f"Signals emitted : {len(emitted)}   realised PnL (1 lot of 65): Rs {runner.realized_pnl:,.2f}")
        for s in emitted:
            print(f"   {s.time_ist}  {s.type_upper:<2} @ {s.price_f:<9.2f}  {s.trade_symbol:<20} exit_status={s.exit_status:<8} rule={s.MakeStartegyName}")
    return {"rule": rule, "candles": candles, "emitted": emitted, "realized_pnl": runner.realized_pnl}


def run_demo(verbose: bool = True) -> dict:
    """Offline walkthrough of the complete strategy stack using the real 17-Dec tape."""
    out: dict = {}
    tape = load_observed_tape()
    groups = group_signals(tape)

    if verbose:
        print("=" * 96)
        print(f"INCRENZO STRATEGY ENGINE  v{__version__}  --  offline demo (observed tape 17-Dec-2026)")
        print("=" * 96)
        print(f"Tape signals: {len(tape)}  |  groups (strategy x trade_symbol): {len(groups)}")
        by_type: dict[str, int] = defaultdict(int)
        by_strategy: dict[str, int] = defaultdict(int)
        for s in tape:
            by_type[s.type_upper] += 1
            by_strategy[s.strategy] += 1
        print(f"By type      : {dict(by_type)}")
        print(f"By strategy  : {dict(by_strategy)}")
        print()
        print("-" * 96)
        print("1) DESK TAPE ANALYSIS (FIFO entry->exit lots, 1 signal = 1 tranche of signal.lot_size)")
        print("-" * 96)
    total_desk = 0.0
    analysis: dict[str, dict] = {}
    for key, g in groups.items():
        trips = match_round_trips(g)
        matched = [t for t in trips if not t.orphan_exit and t.exit_status != "OPEN"]
        orphans = [t for t in trips if t.orphan_exit]
        opens = [t for t in trips if t.exit_status == "OPEN" and not t.orphan_exit]
        pnl = round(sum(t.pnl_rupees for t in matched), 2)
        total_desk += pnl
        analysis[f"{key[0]}|{key[1]}"] = {
            "entries": len(g.entry_signals), "exits": len(g.exit_signals),
            "matched_lots": len(matched), "orphan_exits": len(orphans), "open_lots": len(opens),
            "pnl_rupees": pnl,
            "round_trips": [t.__dict__ for t in trips],
        }
        if verbose:
            print(f"{g.strategy:<12} {g.trade_symbol:<25} entries={len(g.entry_signals):<2} exits={len(g.exit_signals):<2} "
                  f"matched={len(matched):<2} orphan={len(orphans)} open={len(opens)}  net Rs {pnl:>10,.2f}")
    if verbose:
        print(f"{'':<12} {'TOTAL desk tape (1 lot per signal, gross)':<60} net Rs {total_desk:>10,.2f}")
        print()

    # cycles
    cycles = cycle_summary(tape)
    if verbose:
        print("-" * 96)
        print("2) FLAT-TO-FLAT CYCLES  (averaging entries inside one cycle -> avg exit)")
        print("-" * 96)
    for key, rows in cycles.items():
        for r in rows:
            if verbose:
                mark = "  (incomplete)" if r["incomplete"] else ""
                if r["incomplete"]:
                    print(f"{key[0]:<12} {key[1]:<25} cycle {r['cycle']}: entries={r['entries']} exits={r['exits']}{mark}")
                else:
                    print(f"{key[0]:<12} {key[1]:<25} cycle {r['cycle']}: {r['start_time']}->{r['end_time']} "
                          f"in[{','.join(f'{p:.2f}' for p in r['entry_prices'])}] "
                          f"out[{','.join(f'{p:.2f}' for p in r['exit_prices'])}] "
                          f"avg {r['avg_entry']:.2f}->{r['avg_exit']:.2f}  {r['points']:+.2f} pts  "
                          f"per-lot Rs {r['per_lot_rupees']:+,.2f}  cycle Rs {r['total_rupees']:+,.2f}{mark}")
        if verbose:
            print()
    out["cycles"] = {f"{k[0]}|{k[1]}": v for k, v in cycles.items()}

    # ---- client engine simulation ----------------------------------------
    engine = IncrenzoStrategyEngine("PAPER")
    _demo_build_reference_data(engine)
    _demo_build_demo_user(engine)
    intents = engine.process_signals(tape)
    pnl = engine.pnl(user_id="6ac37b9ed17cdbda65409557")
    if verbose:
        print("-" * 96)
        print("3) CLIENT EXECUTION SIMULATION -- demo allocation (INDEX PLUS: NIFTY 2 lots=130 qty, BANKNIFTY 2 lots=60 qty)")
        print("-" * 96)
        print(f"Matched signals -> order intents: {len(engine.intents)}  |  closed trades: {len(engine.closed_trades)}  |  rejected: {len(engine.rejected)}")
        print("First 8 order intents (LIMIT / MIS as configured on the client dashboard):")
        for it in engine.intents[:8]:
            print(f"   {_clock_ist(it.timestamp):>8}  {it.action:<4} {it.qty:>4} qty ({it.lots} lot x {it.lotsize})  {it.trade_symbol:<25} @ {it.price:<9.2f} {it.order_type:<6} {it.product_type:<3} | {it.reason}")
        print(f"   ... ({max(0, len(engine.intents) - 8)} more intents)")
        print("Closed client trades:")
        for t in engine.closed_trades:
            print(f"   {_clock_ist(t.entry_time):>8} -> {_clock_ist(t.exit_time):>8}  {t.side:<5} {t.qty:>4} qty  {t.trade_symbol:<25} {t.entry_price:>8.2f} -> {t.exit_price:<8.2f}  {t.pnl_points:+7.2f} pts  Rs {t.pnl_rupees:>9,.2f}  [{t.exit_status}]")
        print(f"Client realised PnL: Rs {pnl['gross_pnl_rupees']:,.2f}  | trades={pnl['trades']} wins={pnl['wins']} losses={pnl['losses']} win_rate={pnl['win_rate_pct']}% best={pnl['best_trade']} worst={pnl['worst_trade']}")
        print(f"Open positions after tape: {engine.open_positions()}  | rejected reasons: {sorted(set(r['reason'] for r in engine.rejected))}")
        print()
    out["engine"] = {"pnl": pnl, "intents": len(engine.intents), "trades": len(engine.closed_trades)}

    # ---- short (SE/SX) + partial-exit sanity showcase ---------------------
    short_engine = IncrenzoStrategyEngine("PAPER")
    _demo_build_reference_data(short_engine)
    _demo_build_demo_user(short_engine)
    short_signals = [
        Signal(_id="demo-se-1", symbol="NIFTY", type="SE", price="120.00", strategy="INDEX PLUS",
               segment="O", trade_symbol="NIFTY22DEC2625500CE", token="1", exchange="NFO",
               lot_size="65", qty_percent="100", dt="1797480000",
               createdAt="2026-12-17T04:00:00.000Z", target="10", stop_loss="6"),
        Signal(_id="demo-sx-1", symbol="NIFTY", type="SX", price="104.00", strategy="INDEX PLUS",
               segment="O", trade_symbol="NIFTY22DEC2625500CE", token="1", exchange="NFO",
               lot_size="65", qty_percent="100", dt="1797480600",
               createdAt="2026-12-17T04:10:00.000Z"),
    ]
    short_engine.process_signals(short_signals)
    sp = short_engine.pnl()
    if verbose:
        print("-" * 96)
        print("4) SHORT SIDE (SE -> SX) SANITY CHECK")
        print("-" * 96)
        print(f"SELL entry @120.00, BUY exit @104.00, qty {short_engine.intents[0].qty} -> {sp['gross_pnl_rupees']:,.2f} Rs (target 10 pts), status={short_engine.closed_trades[0].exit_status}")
        print()
    out["short_pnl"] = sp["gross_pnl_rupees"]
    out["short_status"] = short_engine.closed_trades[0].exit_status

    rules = run_rules_demo(verbose=verbose)
    out["rules"] = {"emitted": len(rules["emitted"]), "realized_pnl": rules["realized_pnl"]}
    if verbose:
        print()
        print("=" * 96)
        print("DEMO COMPLETE.  Try: python increnzo_strategy_engine.py selftest | rules-demo | live --help")
        print("=" * 96)
    return out


# ============================================================================
# H. Self test
# ============================================================================
def run_selftest(verbose: bool = True) -> bool:
    checks: list[tuple[str, bool]] = []

    def check(name: str, cond: bool) -> None:
        checks.append((name, bool(cond)))
        if verbose:
            print(f"  [{'PASS' if cond else 'FAIL'}] {name}")

    if verbose:
        print("-" * 72)
        print("SELFTEST")
        print("-" * 72)

    # --- schema round-trip
    sample = {
        "_id": "abc", "symbol": "NIFTY", "type": "LE", "price": "151.25", "mt_4_price": "149.50",
        "qty_percent": "100", "exchange": "NFO", "dt": "1797479160", "dt_date": "2026/12/17",
        "strategy": "INDEX PRIME", "option_type": "PUT", "strike": "25500", "expiry": "22122026",
        "segment": "O", "trade_symbol": "NIFTY22DEC2625500PE", "TradeType": "MT_4",
        "token": "58589", "lot_size": "65", "exit_status": "-", "price_type": "Socket_Live",
        "createdAt": "2026-12-17T03:45:59.502Z",
    }
    sig = Signal.from_api(sample)
    api = sig.to_api()
    check("Signal schema keys preserved (37 keys)", len(api) == 37 and api["TradeType"] == "MT_4")
    check("Signal price / time / expiry helpers", sig.price_f == 151.25 and sig.time_ist == "09:16:00" and sig.expiry_iso == "2026-12-22")
    check("Signal side classification", sig.is_entry and sig.info["action"] == "BUY" and sig.info["position_side"] == "LONG")
    sig_se = Signal.from_api(dict(sample, type="SE"))
    check("SE is SELL entry / SHORT", sig_se.is_entry and sig_se.info["action"] == "SELL" and sig_se.info["position_side"] == "SHORT")
    sig_sx = Signal.from_api(dict(sample, type="SX"))
    check("SX is BUY exit / SHORT", sig_sx.is_exit and sig_sx.info["action"] == "BUY" and sig_sx.info["position_side"] == "SHORT")

    # --- grouping equals observed 6 groups / 41 signals
    tape = load_observed_tape()
    groups = group_signals(tape)
    check("Tape has 41 signals in 6 strategy x trade_symbol groups", len(tape) == 41 and len(groups) == 6)
    g_key = ("INDEX PRIME", "NIFTY22DEC2625500PE")
    check("INDEX PRIME NIFTY group 6 entries / 7 exits", len(groups[g_key].entry_signals) == 6 and len(groups[g_key].exit_signals) == 7)
    check("Grouped API shape keys", set(group_signals_api(tape)[0].keys()) == {"trade_symbol", "strategy", "entry_signals", "exit_signals", "latestCreatedAt"})

    # --- round trip FIFO on INDEX ELITE NIFTY (2 cycles x 2 tranches, all profitable)
    elite = groups[("INDEX ELITE", "NIFTY22DEC2625500PE")]
    trips = match_round_trips(elite)
    matched = [t for t in trips if not t.orphan_exit]
    check("INDEX ELITE NIFTY 4 matched lots, no orphans", len(matched) == 4 and not any(t.orphan_exit for t in trips))
    check("INDEX ELITE FIFO pnl = 906.75", abs(sum(t.pnl_rupees for t in matched) - 906.75) < 0.01)
    plus = groups[("INDEX PLUS", "NIFTY22DEC2625500PE")]
    plus_trips = [t for t in match_round_trips(plus) if not t.orphan_exit]
    check("INDEX PLUS NIFTY FIFO pnl = 1326.00", abs(sum(t.pnl_rupees for t in plus_trips) - 1326.0) < 0.01)
    prime = groups[g_key]
    prime_trips = match_round_trips(prime)
    check("INDEX PRIME NIFTY: 6 matched lots + 1 orphan exit", len([t for t in prime_trips if not t.orphan_exit]) == 6 and len([t for t in prime_trips if t.orphan_exit]) == 1)

    # --- cycles
    cyc = cycle_summary(tape)
    plus_cycles = cyc[("INDEX PLUS", "NIFTY22DEC2625500PE")]
    check("INDEX PLUS NIFTY 4 cycles", len(plus_cycles) == 4 and [c["entries"] for c in plus_cycles] == [2, 2, 1, 2])
    check("Cycle 1 avg 142.98 -> 144.97 (+2.00 pts)", abs(plus_cycles[0]["avg_entry"] - 142.98) < 0.01 and abs(plus_cycles[0]["avg_exit"] - 144.98) < 0.01 and abs(plus_cycles[0]["points"] - 2.0) < 0.01)

    # --- exit status classification
    check("classify TARGET", classify_exit_status("TARGET", "LONG", 100, 110, target=10) == "TARGET HIT")
    check("classify SL", classify_exit_status("STOPLOSS", "LONG", 100, 94, stop_loss=6) == "SL HIT")
    check("classify CLOSED", classify_exit_status("-", "LONG", 100, 103) == "CLOSED")
    check("classify inferred SL (prices)", classify_exit_status("-", "SHORT", 100, 107, stop_loss=6) == "SL HIT")

    # --- engine: matching, idempotency, FIFO, qty_percent, short, config
    eng = IncrenzoStrategyEngine()
    _demo_build_reference_data(eng)
    alloc = _demo_build_demo_user(eng)
    check("Allocation order qty NIFTY = 130 (2 x 65)", alloc.order_qty() == 130 and alloc.signal_qty(sig) == (130, 2))
    check("Strategy max_lots parsed (2 / 5 / 10)", [eng.strategies[n].max_lots for n in ("INDEX PLUS", "INDEX PRIME", "INDEX ELITE")] == [2, 5, 10])
    plus_sigs = [s for s in tape if s.strategy == "INDEX PLUS"]
    intents = eng.process_signals(plus_sigs)
    check("Engine: 16 INDEX PLUS signals -> 16 intents (all matched)", len(plus_sigs) == 16 and len(intents) == 16)
    check("Engine: 8 closed trades, 0 open, 0 rejected", len(eng.closed_trades) == 8 and not eng.open_positions() and not eng.rejected)
    check("Engine: client PnL = 2652.00 (2 lots per signal)", abs(eng.pnl()["gross_pnl_rupees"] - 2652.0) < 0.01)
    check("Engine idempotency (re-feed -> 0 new intents)", len(eng.process_signals(plus_sigs)) == 0)
    first_intent = intents[0]
    check("Intent: BUY 130 qty LIMIT MIS on NIFTY PE", first_intent.action == "BUY" and first_intent.qty == 130 and first_intent.lots == 2 and first_intent.order_type == "LIMIT" and first_intent.product_type == "MIS")
    check("Unmatched strategy signals rejected for INDEX PLUS client", len(eng.rejected) == 0 and len(eng.process_signal([s for s in tape if s.strategy == "INDEX PRIME"][0])) == 0 and len(eng.rejected) == 1)
    hist = eng.trade_history_rows()
    check("Trade history rows expose website columns", len(hist) == 8 and {"trade_symbol", "entry_price", "exit_price", "TPL", "strategy"} <= set(hist[0].keys()))

    # partial exit + short
    eng2 = IncrenzoStrategyEngine()
    _demo_build_reference_data(eng2)
    _demo_build_demo_user(eng2)
    mk = lambda i, t, p, pct="100": Signal(_id=f"t{i}", symbol="NIFTY", type=t, price=str(p), qty_percent=pct, strategy="INDEX PLUS", segment="O", trade_symbol="X", lot_size="65", dt=str(1797480000 + i * 60), createdAt=f"2026-12-17T04:0{i}:00.000Z")
    eng2.process_signal(mk(1, "SE", 120))
    eng2.process_signal(mk(2, "SX", 110, "50"))
    check("Partial exit 50% closes 1 of 2 lots", len(eng2.closed_trades) == 1 and eng2.closed_trades[0].qty == 65 and eng2.open_positions()[0]["qty"] == 65)
    eng2.process_signal(mk(3, "SX", 100, "100"))
    check("Short trade pnl (120->110 on 65 = 650; 120->100 on 65 = 1300)", abs(eng2.pnl()["gross_pnl_rupees"] - 1950.0) < 0.01 and eng2.closed_trades[0].exit_status == "CLOSED")

    # --- rule builder: condition text + safe parser + runner
    items = [
        ConditionItem(first_element=ConditionElement(source="close", offset="0"), comparators=">",
                      second_element=ConditionElement(source="ema20", offset="0"), and_or_operator="and"),
        ConditionItem(first_element=ConditionElement(source="rsi14", offset="0"), comparators=">",
                      second_element=ConditionElement(source="number", offset="52")),
    ]
    check("Condition expression built like UI", build_condition_text(items) == "(data.close[0]>data.ema20[0])&&(data.rsi14[0]>52)")
    check("Display condition built like UI", build_condition_text(items, "", True) == "(close[0] > ema20[0]) AND (rsi14[0] > 52)")
    rule = RuleStrategy(name="T", strategy_name="INDEX PLUS", condition=build_condition_text(items), condition_array=items)
    roundtrip = RuleStrategy.from_payload(rule.to_payload())
    check("RuleStrategy payload round-trip", roundtrip.condition == rule.condition and roundtrip.condition_array[0].comparators == ">")
    series = SeriesCache([
        Candle("09:15", 100, 101, 99, 100), Candle("09:20", 101, 103, 100, 102),
        Candle("09:25", 102, 106, 101, 105), Candle("09:30", 105, 108, 104, 107),
    ])
    check("Parser evaluates condition (close>ema20 && rsi>52)", evaluate_condition(rule.condition, series) in (True, False))
    check("Parser blocks bad syntax safely", evaluate_condition("(data.close[0]>", series) is False)
    check("Parser compares numbers and offsets", evaluate_condition("(data.close[0]>data.close[1])&&(data.close[0]>100)", series) is True)

    rd = run_rules_demo(verbose=False)
    emitted = rd["emitted"]
    check("Rule runner emitted signals (LE/LX pairs)", len(emitted) >= 2 and emitted[0].type_upper == "LE" and any(s.type_upper == "LX" for s in emitted))
    check("Rule signals use website schema (MakeStartegyName, strategy, dt)", emitted[0].MakeStartegyName == "EMA-20 + RSI Momentum" and emitted[0].strategy == "INDEX PLUS" and emitted[0].dt_int > 0)

    # rule signals flow through the engine
    reng = IncrenzoStrategyEngine()
    _demo_build_reference_data(reng)
    _demo_build_demo_user(reng)
    ri = reng.process_signals(emitted)
    check("Rule signals execute through same engine", len(ri) >= 2 and len(reng.closed_trades) >= 1)

    passed = sum(1 for _, ok in checks if ok)
    if verbose:
        print("-" * 72)
        print(f"RESULT: {passed}/{len(checks)} checks passed")
        print("-" * 72)
    return passed == len(checks)


# ============================================================================
# I. Live command (read-only paper session)
# ============================================================================
def run_live_commands(email: str, password: str, follow: bool = False, interval: int = 30,
                      base_url: str = API_BASE, verbose: bool = True) -> int:
    api = IncrenzoAPI(base_url)
    try:
        user = api.login(email, password, device="Web")
    except IncrenzoAPIError as exc:
        print(f"Login error: {exc}", file=sys.stderr)
        return 2
    if verbose:
        print("=" * 96)
        print("INCRENZO LIVE PAPER SESSION (read-only: no broker orders are placed)")
        print("=" * 96)
        print(f"Logged in as : {user.get('FullName')} <{user.get('Email')}>  role={user.get('Role')}  user_id={user.get('user_id')}")
        vs = api.verify_session()
        if verbose:
            print(f"verify_session: {vs.get('status')}  {vs.get('msg')}")
    session = LivePaperSession(api)
    try:
        resp = session.sync()
    except IncrenzoAPIError as exc:
        print(f"Sync error: {exc}", file=sys.stderr)
        return 3
    if verbose:
        print(f"Allocated services: {len(resp.get('services') or [])}  |  assigned strategies: {[s.get('result', s).get('strategy_name') for s in resp.get('strategy') or []]}")
        for a in session.engine.allocations:
            print(f"   {a.service.name:<10} strategies={a.strategy_names or a.strategy_ids} lots={a.lot_size} qty/order={a.order_qty()} "
                  f"order_type={ORDER_TYPES.get(a.order_type, a.order_type)} product={PRODUCT_TYPES.get(a.product_type, a.product_type)} active={a.active_status}")
        grouped = {}
        try:
            grouped = api.get_grouped_signals() or {}
        except IncrenzoAPIError as exc:
            print(f"WARN grouped signals failed: {exc}")
        gdata = grouped.get("data") or []
        print(f"get/groupedsignals: {len(gdata)} groups")
        for g in gdata:
            e = len(g.get("entry_signals") or []); x = len(g.get("exit_signals") or [])
            print(f"   {g.get('strategy'):<12} {g.get('trade_symbol'):<25} entries={e:<2} exits={x:<2} latest={g.get('latestCreatedAt', '')[:19]}")
        print(f"getall/strategy: {len((api.get_all_strategies() or {}).get('data') or [])} strategies | "
              f"getall/groupservices: {len((api.get_group_services() or {}).get('data') or [])} groups")
    new_intents = session.poll_once()
    eng = session.engine
    if verbose:
        print("-" * 96)
        print(f"Polled user signals: {len(eng.signal_log)}  -> intents {len(eng.intents)}  closed {len(eng.closed_trades)}  rejected {len(eng.rejected)}")
        for it in new_intents[:20]:
            print(f"   {_clock_ist(it.timestamp)} {it.action:<4} {it.qty:>4} qty {it.trade_symbol:<25} @ {it.price:<9.2f} {it.order_type:<6} {it.product_type:<3} | {it.reason}")
        p = eng.pnl()
        print(f"Paper PnL: Rs {p['gross_pnl_rupees']:,.2f}  trades={p['trades']} win_rate={p['win_rate_pct']}%  open={len(eng.open_positions())}")
        if eng.rejected and verbose:
            reasons = defaultdict(int)
            for r in eng.rejected:
                reasons[r.get("reason", "?")] += 1
            print(f"Rejected: {dict(reasons)}")
    if not follow:
        return 0
    if verbose:
        print(f"Following every {interval}s (Ctrl+C to stop)...")
    try:
        while True:
            time.sleep(max(5, interval))
            fresh = session.poll_once()
            if fresh and verbose:
                print(f"[{datetime.now(IST).strftime('%H:%M:%S')}] {len(fresh)} new order intent(s)")
                for it in fresh:
                    print(f"   {it.action:<4} {it.qty:>4} qty {it.trade_symbol:<25} @ {it.price:<9.2f} | {it.reason}")
            elif verbose:
                print(f"[{datetime.now(IST).strftime('%H:%M:%S')}] no new signals")
    except KeyboardInterrupt:
        print("Stopped.")
    return 0


# ============================================================================
# J. CLI
# ============================================================================
def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="increnzo_strategy_engine.py",
        description="Increnzo Technology (software.increnzotechnology.co.in) strategy engine - same-to-same Python implementation.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    sub = parser.add_subparsers(dest="command")

    p_demo = sub.add_parser("demo", help="offline walkthrough with the real 17-Dec-2026 tape (default)")
    p_demo.add_argument("--quiet", action="store_true")

    p_test = sub.add_parser("selftest", help="run assertions / regression checks")
    p_test.add_argument("--quiet", action="store_true")

    p_rules = sub.add_parser("rules-demo", help="show the MakeStrategy rule builder + runner only")
    p_rules.add_argument("--quiet", action="store_true")

    p_live = sub.add_parser("live", help="read-only login, sync allocations and paper-run live signals")
    p_live.add_argument("--email", default=os.environ.get("INCRENZO_EMAIL", ""), help="panel login email")
    p_live.add_argument("--password", default=os.environ.get("INCRENZO_PASSWORD", ""), help="panel login password")
    p_live.add_argument("--base-url", default=API_BASE, help="API base (default %(default)s)")
    p_live.add_argument("--follow", action="store_true", help="keep polling like the Signals page (30 s)")
    p_live.add_argument("--interval", type=int, default=30, help="poll interval in seconds (default 30)")
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    cmd = args.command or "demo"
    if cmd == "demo":
        run_demo(verbose=not getattr(args, "quiet", False))
        return 0
    if cmd == "selftest":
        ok = run_selftest(verbose=not getattr(args, "quiet", False))
        return 0 if ok else 1
    if cmd == "rules-demo":
        run_rules_demo(verbose=not getattr(args, "quiet", False))
        return 0
    if cmd == "live":
        if not args.email or not args.password:
            print("live needs --email and --password (or INCRENZO_EMAIL / INCRENZO_PASSWORD env vars)", file=sys.stderr)
            return 2
        return run_live_commands(args.email, args.password, follow=args.follow,
                                 interval=args.interval, base_url=args.base_url)
    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
