#!/usr/bin/env python3
"""Offline MR200 research-signal replay and gross-P&L calculator.

What this program models (observed in the Master Research client app):
- MR200 is an assigned product whose entries/exits arrive as research signals.
- LE/LX are long entry/exit and SE/SX are short entry/exit.
- Quantity = configured lots × instrument lot size, capped by max quantity.
- Closed-trade gross P&L excludes brokerage, taxes, slippage, and other charges.

What this program deliberately does NOT do:
- It does not claim to reproduce MR200's undisclosed signal-generation algorithm.
- It does not fetch market data, call the Master Research API, or use credentials.
- It does not place, modify, square off, or submit any broker order.

Python 3.10+; standard library only.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

ENTRY_TYPES = {"LE", "SE"}
EXIT_TYPES = {"LX", "SX"}
SIGNAL_TYPES = ENTRY_TYPES | EXIT_TYPES
ORDER_TYPES = {"1": "MARKET", "2": "LIMIT"}
PRODUCT_TYPES = {"1": "CNC", "2": "MIS", "3": "BO", "4": "CO"}
MONEY_QUANTUM = Decimal("0.01")
PERCENT_QUANTUM = Decimal("0.01")
ZERO = Decimal("0")
HUNDRED = Decimal("100")


class ValidationError(ValueError):
    """Raised when input service or signal data is invalid."""


def _decimal(value: Any, field: str, *, allow_empty: bool = False) -> Decimal | None:
    if value is None or (isinstance(value, str) and not value.strip()):
        if allow_empty:
            return None
        raise ValidationError(f"{field} is required")
    try:
        result = Decimal(str(value).strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValidationError(f"{field} must be numeric; got {value!r}") from exc
    if not result.is_finite():
        raise ValidationError(f"{field} must be finite")
    return result


def _positive_int(value: Any, field: str) -> int:
    number = _decimal(value, field)
    assert number is not None
    integer = int(number)
    if number != integer or integer <= 0:
        raise ValidationError(f"{field} must be a positive whole number; got {value!r}")
    return integer


def _money(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANTUM, rounding=ROUND_HALF_UP)


def _number_text(value: Decimal) -> str:
    return format(value, "f")


def _parse_timestamp(value: Any, fallback: Any = None) -> datetime:
    raw = value if value not in (None, "") else fallback
    if raw in (None, ""):
        raise ValidationError("signal createdAt, dt_date, or dt timestamp is required")
    if isinstance(raw, (int, float)) or (isinstance(raw, str) and raw.strip().isdigit()):
        return datetime.fromtimestamp(float(raw), tz=timezone.utc)
    text = str(raw).strip().replace("/", "-")
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise ValidationError(f"unsupported signal timestamp {raw!r}") from exc
    # Naive values are normalized only for deterministic sorting. The app uses
    # both UTC ISO timestamps and local display timestamps; no timezone conversion
    # or market-time claim is made here.
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


@dataclass(frozen=True)
class ServiceConfig:
    """Normalized dashboard service configuration for one underlying symbol."""

    symbol: str
    lot_size: int
    max_qty: int
    lots: int = 1
    exchange: str = ""
    segment: str = ""
    product: str = "MR200"
    order_type: str = "LIMIT"
    product_type: str = "MIS"
    active: bool = True

    def __post_init__(self) -> None:
        if not self.symbol.strip():
            raise ValidationError("service symbol is required")
        for field_name in ("lot_size", "max_qty", "lots"):
            _positive_int(getattr(self, field_name), field_name)
        if self.quantity > self.max_qty:
            raise ValidationError(
                f"{self.symbol}: quantity {self.quantity} exceeds max_qty {self.max_qty}"
            )

    @property
    def quantity(self) -> int:
        return self.lot_size * self.lots

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "ServiceConfig":
        """Accept normalized data or the app's clientServices service shape."""
        nested = data.get("service")
        if isinstance(nested, Mapping):
            categories = data.get("categories") or {}
            group = data.get("servicegroup_services_ids") or {}
            order_key = str(data.get("order_type", "2"))
            product_key = str(data.get("product_type", "2"))
            return cls(
                symbol=str(nested.get("name") or "").upper(),
                exchange=str(nested.get("exch_seg") or ""),
                lot_size=_positive_int(nested.get("lotsize"), "service.lotsize"),
                max_qty=_positive_int(group.get("group_qty"), "servicegroup_services_ids.group_qty"),
                lots=_positive_int(data.get("lots", data.get("lot_size", 1)), "lot_size/lots"),
                segment=str(categories.get("segment") or ""),
                product=str(data.get("product") or "MR200").upper(),
                order_type=ORDER_TYPES.get(order_key, order_key),
                product_type=PRODUCT_TYPES.get(product_key, product_key),
                active=str(data.get("active_status", "1")) == "1",
            )
        return cls(
            symbol=str(data.get("symbol") or "").upper(),
            exchange=str(data.get("exchange") or ""),
            lot_size=_positive_int(data.get("lot_size"), "lot_size"),
            max_qty=_positive_int(data.get("max_qty"), "max_qty"),
            lots=_positive_int(data.get("lots", 1), "lots"),
            segment=str(data.get("segment") or ""),
            product=str(data.get("product") or "MR200").upper(),
            order_type=str(data.get("order_type") or "LIMIT").upper(),
            product_type=str(data.get("product_type") or "MIS").upper(),
            active=bool(data.get("active", True)),
        )


@dataclass(frozen=True)
class ResearchSignal:
    signal_id: str
    type: str
    symbol: str
    trade_symbol: str
    price: Decimal
    timestamp: datetime
    strategy: str = "MR200"
    option_type: str = ""
    exchange: str = ""
    segment: str = ""
    qty_percent: Decimal = HUNDRED
    mt_4_price: Decimal | None = None
    target: Decimal | None = None
    stop_loss: Decimal | None = None
    trailing_sl: Decimal | None = None
    exit_time: str = ""

    @classmethod
    def from_dict(cls, data: Mapping[str, Any], index: int = 0) -> "ResearchSignal":
        signal_type = str(data.get("type") or "").upper()
        if signal_type not in SIGNAL_TYPES:
            raise ValidationError(f"signal {index}: type must be one of {sorted(SIGNAL_TYPES)}")
        price = _decimal(data.get("price"), f"signal {index} price")
        assert price is not None
        if price <= ZERO:
            raise ValidationError(f"signal {index}: price must be greater than zero")
        qty_percent = _decimal(
            data.get("qty_percent", HUNDRED), f"signal {index} qty_percent"
        )
        assert qty_percent is not None
        if qty_percent <= ZERO or qty_percent > HUNDRED:
            raise ValidationError(f"signal {index}: qty_percent must be in (0, 100]")
        symbol = str(data.get("symbol") or "").upper()
        if not symbol:
            raise ValidationError(f"signal {index}: symbol is required")
        return cls(
            signal_id=str(data.get("signal_id") or data.get("_id") or f"signal-{index + 1}"),
            type=signal_type,
            symbol=symbol,
            trade_symbol=str(data.get("trade_symbol") or symbol),
            price=price,
            timestamp=_parse_timestamp(data.get("createdAt"), data.get("dt_date") or data.get("dt")),
            strategy=str(data.get("strategy") or "MR200").upper(),
            option_type=str(data.get("option_type") or "").upper(),
            exchange=str(data.get("exchange") or ""),
            segment=str(data.get("segment") or ""),
            qty_percent=qty_percent,
            mt_4_price=_decimal(data.get("mt_4_price"), "mt_4_price", allow_empty=True),
            target=_decimal(data.get("target"), "target", allow_empty=True),
            stop_loss=_decimal(data.get("stop_loss"), "stop_loss", allow_empty=True),
            trailing_sl=_decimal(data.get("tsl"), "tsl", allow_empty=True),
            exit_time=str(data.get("exit_time") or ""),
        )


@dataclass
class Position:
    direction: str
    entry: ResearchSignal
    quantity: int

    @property
    def key(self) -> str:
        return self.entry.trade_symbol.upper()


@dataclass(frozen=True)
class CompletedTrade:
    direction: str
    entry: ResearchSignal
    exit: ResearchSignal
    quantity: int
    gross_pnl: Decimal
    reference_pnl: Decimal | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "entry_signal_id": self.entry.signal_id,
            "exit_signal_id": self.exit.signal_id,
            "strategy": self.entry.strategy,
            "symbol": self.entry.symbol,
            "trade_symbol": self.entry.trade_symbol,
            "direction": self.direction,
            "entry_type": self.entry.type,
            "exit_type": self.exit.type,
            "entry_time": self.entry.timestamp.isoformat(),
            "exit_time": self.exit.timestamp.isoformat(),
            "entry_price": _number_text(self.entry.price),
            "exit_price": _number_text(self.exit.price),
            "quantity": self.quantity,
            "gross_pnl": _number_text(self.gross_pnl),
            "reference_pnl": (
                _number_text(self.reference_pnl) if self.reference_pnl is not None else None
            ),
            "charges_included": False,
        }


@dataclass(frozen=True)
class OpenPositionView:
    position: Position

    def to_dict(self) -> dict[str, Any]:
        entry = self.position.entry
        return {
            "entry_signal_id": entry.signal_id,
            "trade_symbol": entry.trade_symbol,
            "direction": self.position.direction,
            "entry_time": entry.timestamp.isoformat(),
            "entry_price": _number_text(entry.price),
            "quantity": self.position.quantity,
        }


class MR200SignalReplayer:
    """Replay independent research entries and match exits FIFO by contract.

    A new LE or SE creates an independent position. LX closes the oldest long
    position in that contract; SX closes the oldest short position. This models
    the overlapping entries observed in the supplied MR200 history without
    netting separate research calls together.
    """

    def __init__(self, services: Iterable[ServiceConfig]) -> None:
        self.services = {service.symbol.upper(): service for service in services}
        if not self.services:
            raise ValidationError("at least one service configuration is required")
        self.completed: list[CompletedTrade] = []
        self.skipped: list[dict[str, str]] = []
        self.counts: Counter[str] = Counter()
        self._open: dict[str, deque[Position]] = defaultdict(deque)
        self._seen_ids: set[str] = set()

    def replay(self, signals: Iterable[ResearchSignal]) -> "MR200SignalReplayer":
        for signal in sorted(signals, key=lambda item: (item.timestamp, item.signal_id)):
            self._apply(signal)
        return self

    @property
    def open_positions(self) -> list[Position]:
        positions = [position for queue in self._open.values() for position in queue]
        return sorted(positions, key=lambda item: (item.entry.timestamp, item.entry.signal_id))

    def _skip(self, signal: ResearchSignal, reason: str) -> None:
        self.skipped.append({"signal_id": signal.signal_id, "type": signal.type, "reason": reason})
        self.counts["skipped"] += 1

    @staticmethod
    def _signal_quantity(service: ServiceConfig, percent: Decimal) -> int:
        exact = Decimal(service.quantity) * percent / HUNDRED
        quantity = int(exact)
        if exact != quantity or quantity <= 0:
            raise ValidationError(
                f"qty_percent {percent} does not produce a positive whole quantity "
                f"from configured quantity {service.quantity}"
            )
        return quantity

    def _apply(self, signal: ResearchSignal) -> None:
        self.counts["received"] += 1
        if signal.signal_id in self._seen_ids:
            self._skip(signal, "duplicate signal id")
            return
        self._seen_ids.add(signal.signal_id)

        service = self.services.get(signal.symbol)
        if service is None:
            self._skip(signal, f"no dashboard service configured for {signal.symbol}")
            return
        if service.product and signal.strategy != service.product:
            self._skip(signal, f"signal product {signal.strategy} does not match {service.product}")
            return

        if signal.type in ENTRY_TYPES:
            if not service.active:
                self._skip(signal, "service trading toggle is inactive")
                return
            try:
                quantity = self._signal_quantity(service, signal.qty_percent)
            except ValidationError as exc:
                self._skip(signal, str(exc))
                return
            direction = "LONG" if signal.type == "LE" else "SHORT"
            self._open[signal.trade_symbol.upper()].append(Position(direction, signal, quantity))
            self.counts["entries"] += 1
            return

        # Risk-safe behavior: exits are still considered when a service is inactive.
        queue = self._open[signal.trade_symbol.upper()]
        required_direction = "LONG" if signal.type == "LX" else "SHORT"
        position_index = next(
            (index for index, position in enumerate(queue) if position.direction == required_direction),
            None,
        )
        if position_index is None:
            self._skip(signal, f"no open {required_direction.lower()} position for exit")
            return
        if signal.qty_percent != HUNDRED:
            self._skip(signal, "partial exits are not modeled; expected qty_percent 100")
            return

        position = queue[position_index]
        del queue[position_index]
        if position.direction == "LONG":
            gross = (signal.price - position.entry.price) * position.quantity
        else:
            gross = (position.entry.price - signal.price) * position.quantity

        reference_pnl: Decimal | None = None
        if signal.mt_4_price is not None and position.entry.mt_4_price is not None:
            if position.direction == "LONG":
                reference_pnl = (signal.mt_4_price - position.entry.mt_4_price) * position.quantity
            else:
                reference_pnl = (position.entry.mt_4_price - signal.mt_4_price) * position.quantity

        self.completed.append(
            CompletedTrade(
                direction=position.direction,
                entry=position.entry,
                exit=signal,
                quantity=position.quantity,
                gross_pnl=_money(gross),
                reference_pnl=_money(reference_pnl) if reference_pnl is not None else None,
            )
        )
        self.counts["exits"] += 1

    def summary(self) -> dict[str, Any]:
        gross = sum((trade.gross_pnl for trade in self.completed), ZERO)
        reference_values = [
            trade.reference_pnl for trade in self.completed if trade.reference_pnl is not None
        ]
        reference = sum(reference_values, ZERO) if reference_values else None
        wins = sum(1 for trade in self.completed if trade.gross_pnl > ZERO)
        losses = sum(1 for trade in self.completed if trade.gross_pnl < ZERO)
        breakeven = len(self.completed) - wins - losses
        win_rate = (
            (Decimal(wins) * HUNDRED / Decimal(len(self.completed))).quantize(
                PERCENT_QUANTUM, rounding=ROUND_HALF_UP
            )
            if self.completed
            else ZERO.quantize(PERCENT_QUANTUM)
        )
        return {
            "model": "offline research-signal replay; not MR200 signal generation",
            "signals_received": self.counts["received"],
            "entries_applied": self.counts["entries"],
            "exits_applied": self.counts["exits"],
            "completed_trades": len(self.completed),
            "open_positions": len(self.open_positions),
            "skipped_signals": self.counts["skipped"],
            "wins": wins,
            "losses": losses,
            "breakeven": breakeven,
            "win_rate_percent": _number_text(win_rate),
            "gross_pnl": _number_text(_money(gross)),
            "reference_pnl": _number_text(_money(reference)) if reference is not None else None,
            "charges_included": False,
            "live_orders_enabled": False,
        }

    def report(self) -> dict[str, Any]:
        return {
            "summary": self.summary(),
            "trades": [trade.to_dict() for trade in self.completed],
            "open_positions": [OpenPositionView(position).to_dict() for position in self.open_positions],
            "skipped": self.skipped,
        }


def run_payload(payload: Mapping[str, Any]) -> dict[str, Any]:
    services = [ServiceConfig.from_dict(item) for item in payload.get("services", [])]
    signals = [
        ResearchSignal.from_dict(item, index)
        for index, item in enumerate(payload.get("signals", []))
    ]
    if not signals:
        raise ValidationError("at least one research signal is required")
    return MR200SignalReplayer(services).replay(signals).report()


def write_trade_csv(path: Path, trades: Sequence[CompletedTrade]) -> None:
    fieldnames = [
        "entry_signal_id",
        "exit_signal_id",
        "strategy",
        "symbol",
        "trade_symbol",
        "direction",
        "entry_type",
        "exit_type",
        "entry_time",
        "exit_time",
        "entry_price",
        "exit_price",
        "quantity",
        "gross_pnl",
        "reference_pnl",
        "charges_included",
    ]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for trade in trades:
            writer.writerow(trade.to_dict())


def demo_payload() -> dict[str, Any]:
    """An anonymized MR200 CALL sample observed on 30 December 2026."""
    services = [
        {
            "symbol": "NIFTY",
            "exchange": "NFO",
            "segment": "O",
            "lot_size": 65,
            "max_qty": 650,
            "lots": 1,
            "product": "MR200",
            "order_type": "LIMIT",
            "product_type": "MIS",
            "active": True,
        }
    ]
    # id, type, price, MT4/reference price, UTC ISO timestamp
    rows = [
        ("demo-1", "LE", "112.85", "113.35", "2026-12-30T03:46:14.250Z"),
        ("demo-2", "LX", "122.40", "122.40", "2026-12-30T03:46:53.002Z"),
        ("demo-3", "LE", "122.95", "124.60", "2026-12-30T03:47:01.321Z"),
        ("demo-4", "LX", "125.90", "126.10", "2026-12-30T03:48:29.811Z"),
        ("demo-5", "LE", "167.70", "167.65", "2026-12-30T03:56:41.613Z"),
        ("demo-6", "LE", "159.05", "158.85", "2026-12-30T03:59:36.735Z"),
        ("demo-7", "LX", "166.00", "164.80", "2026-12-30T04:04:30.025Z"),
        ("demo-8", "LX", "166.30", "167.00", "2026-12-30T04:04:34.031Z"),
    ]
    signals = [
        {
            "_id": signal_id,
            "type": signal_type,
            "symbol": "NIFTY",
            "trade_symbol": "NIFTY05JAN2725500CE",
            "price": price,
            "mt_4_price": reference,
            "qty_percent": "100",
            "exchange": "NFO",
            "strategy": "MR200",
            "option_type": "CALL",
            "strike": "25500",
            "expiry": "05012027",
            "segment": "O",
            "createdAt": timestamp,
            "target": "0",
            "stop_loss": "0",
            "tsl": "0",
            "exit_time": "0",
        }
        for signal_id, signal_type, price, reference, timestamp in rows
    ]
    return {"services": services, "signals": signals}


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--demo", action="store_true", help="replay the built-in anonymized MR200 sample")
    source.add_argument("--input", type=Path, help="JSON file containing services[] and signals[]")
    parser.add_argument("--json-output", type=Path, help="write the complete report as JSON")
    parser.add_argument("--csv-output", type=Path, help="write completed trades as CSV")
    args = parser.parse_args(argv)

    try:
        if args.demo:
            payload = demo_payload()
            services = [ServiceConfig.from_dict(item) for item in payload["services"]]
            signals = [ResearchSignal.from_dict(item, index) for index, item in enumerate(payload["signals"])]
            replayer = MR200SignalReplayer(services).replay(signals)
        else:
            assert args.input is not None
            with args.input.open("r", encoding="utf-8") as handle:
                payload = json.load(handle)
            if not isinstance(payload, Mapping):
                raise ValidationError("input JSON must be an object with services[] and signals[]")
            services = [ServiceConfig.from_dict(item) for item in payload.get("services", [])]
            signals = [
                ResearchSignal.from_dict(item, index)
                for index, item in enumerate(payload.get("signals", []))
            ]
            if not signals:
                raise ValidationError("at least one research signal is required")
            replayer = MR200SignalReplayer(services).replay(signals)
    except (OSError, json.JSONDecodeError, ValidationError, KeyError, TypeError) as exc:
        parser.exit(2, f"error: {exc}\n")

    report = replayer.report()
    if args.json_output:
        args.json_output.parent.mkdir(parents=True, exist_ok=True)
        args.json_output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    if args.csv_output:
        write_trade_csv(args.csv_output, replayer.completed)
    print(json.dumps(report["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
