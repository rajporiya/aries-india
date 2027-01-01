#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Aries India Research - clone panel backend (Admin / SubAdmin / User)
Pure Python standard library: http.server + sqlite3. No external packages needed.

Run (from the project root):
    python backend/server.py                 # http://localhost:8000
    python backend/server.py --reset         # wipe aries.db and reseed demo data
    python backend/server.py --port 8080

Initial panel accounts are created with random passwords on first run
(or read from ADMIN_PASSWORD / SUBADMIN_PASSWORD / SUPERADMIN_PASSWORD).
"""
from __future__ import annotations

import json
import math
import os
import random
import re
import secrets
import sys
import urllib.parse
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from sqlite3 import connect

try:
    import increnzo_engine as _inc
except Exception:
    _inc = None

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.dirname(BACKEND_DIR)  # project root (frontend/, public/, run.bat)
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
FRONTEND_DIST = os.path.join(BASE_DIR, "frontend", "dist")
DB_PATH = os.path.join(BACKEND_DIR, "aries.db")
DEFAULT_PORT = 8000
COMPANY = "Aries India Research"
TODAY = (datetime.utcnow() + timedelta(hours=5, minutes=30)).strftime("%Y-%m-%d")  # real IST date (no demo clock)

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
SCALPING_STRATEGIES = ["One Directional", "Multi Directional", "Multi_Conditional", "Fixed Price"]
OPTION_STRATEGIES = [
    "LongStrangle", "ShortStrangle", "LongStraddle", "ShortStraddle",
    "LongIronButterfly", "ShortIronButterfly", "LongIronCondor", "ShortIronCondor",
    "BearCallSpread", "BearPutSpread", "BullCallSpread", "BullPutSpread",
    "BullCallLadder", "BearPutLadder", "CoveredCall", "CoveredPut",
    "LongCollar", "ShortCollar", "RatioCallSpread", "RatioPutSpread",
    "ShortShifting", "LongShifting", "ShortFourLegStretegy", "LongFourLegStretegy",
]
PATTERN_STRATEGIES = ["CandlestickPattern", "ChartingPattern"]

OPTION_PLAYBOOK = {
    "BearCallSpread": dict(outlook="Moderately Bearish – Expect stock to decline or stay below a level.",
                           strategy="Sell ATM Call & Buy OTM Call with the same expiry.",
                           risk="Limited to (Strike Difference - Net Premium Received) (if stock rises above higher strike).",
                           reward="Limited to Net Premium Received (if stock stays below lower strike).",
                           breakeven="Lower Strike + Net Premium Received"),
    "BullCallSpread": dict(outlook="Moderately Bullish – Expect stock to rise above a level.",
                           strategy="Buy ATM Call & Sell OTM Call with the same expiry.",
                           risk="Limited to net debit paid.", reward="Limited to (Strike Difference - net debit).",
                           breakeven="Lower Strike + net debit"),
    "ShortStraddle": dict(outlook="Neutral – Expect the index to stay near the ATM strike.",
                          strategy="Sell ATM Call & ATM Put with the same strike & expiry.",
                          risk="Unlimited on a strong move either side.", reward="Limited to net premium received.",
                          breakeven="ATM +/- net premium"),
    "LongStraddle": dict(outlook="Volatile – Expect a big move either side of ATM.",
                         strategy="Buy ATM Call & ATM Put with the same strike & expiry.",
                         risk="Limited to net premium paid.", reward="Unlimited on a large move.",
                         breakeven="ATM +/- net premium"),
    "ShortStrangle": dict(outlook="Neutral / range-bound.", strategy="Sell OTM Call & OTM Put same expiry.",
                          risk="Unlimited beyond either strike.", reward="Limited to net premium received.",
                          breakeven="Upper strike + premium; lower strike - premium"),
    "LongStrangle": dict(outlook="Volatile – large move expected.", strategy="Buy OTM Call & OTM Put same expiry.",
                         risk="Limited to net premium paid.", reward="Unlimited on a large move.",
                         breakeven="Upper strike + premium; lower strike - premium"),
    "ShortIronCondor": dict(outlook="Neutral / range-bound.", strategy="Sell OTM Call & OTM Put, buy further OTM wings.",
                            risk="Limited to (wing width - net credit).", reward="Limited to net credit.",
                            breakeven="Inner strikes adjusted by net credit."),
    "LongIronCondor": dict(outlook="Volatile – breakout expected.", strategy="Buy inner OTM options, sell outer wings.",
                           risk="Limited to net debit.", reward="Limited to (wing width - net debit).",
                           breakeven="Inner strikes +/- net debit."),
    "ShortIronButterfly": dict(outlook="Neutral – pinning near ATM.", strategy="Sell ATM straddle, buy OTM wings.",
                               risk="Limited to (wing width - net credit).", reward="Limited to net credit.",
                               breakeven="ATM +/- net credit."),
    "LongIronButterfly": dict(outlook="Volatile – reverse iron butterfly.", strategy="Buy ATM straddle, sell OTM wings.",
                              risk="Limited to net debit.", reward="Limited to (wing width - net debit).",
                              breakeven="ATM +/- net debit."),
    "BearPutSpread": dict(outlook="Moderately Bearish.", strategy="Buy ATM Put & Sell OTM Put.",
                          risk="Limited to net debit.", reward="Limited to (Strike Difference - net debit).",
                          breakeven="Higher strike - net debit."),
    "BullPutSpread": dict(outlook="Bullish / Neutral.", strategy="Sell OTM Put & Buy further OTM Put.",
                          risk="Limited to (Strike Difference - net credit).", reward="Limited to net credit.",
                          breakeven="Short put strike - net credit."),
}


# ============================================================================
# Database
# ============================================================================
def db():
    conn = connect(DB_PATH)
    conn.row_factory = __import__("sqlite3").Row
    return conn


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, name TEXT, role TEXT NOT NULL,
    email TEXT, phone TEXT, subadmin_id INTEGER, plan_id INTEGER, account_type TEXT DEFAULT 'live',
    service_end TEXT, live_trading INTEGER DEFAULT 0, live_trading_date TEXT, ip_address TEXT, wallet REAL DEFAULT 0, created_at TEXT,
    auto_deactivate INTEGER DEFAULT 1, validity_cycle TEXT DEFAULT 'Custom', must_change_password INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY, count INTEGER DEFAULT 0, start REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, price REAL DEFAULT 0, duration_days INTEGER DEFAULT 30,
    categories TEXT DEFAULT '[]', description TEXT
);
CREATE TABLE IF NOT EXISTS strategy_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, created_by TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS user_tags (user_id INTEGER, tag_id INTEGER, PRIMARY KEY(user_id, tag_id));
CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, group_name TEXT UNIQUE, strategy_type TEXT,
    fund_requirement TEXT, risk TEXT, time_origin TEXT, product_type TEXT, message TEXT,
    created_by TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS scripts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER, main_strategy TEXT, strategy TEXT,
    symbol TEXT, exchange TEXT, config TEXT DEFAULT '{}', trading INTEGER DEFAULT 0,
    task_status TEXT DEFAULT 'AddScript', task_time TEXT, owner TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS client_scripts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, script_id INTEGER, active INTEGER DEFAULT 1, allotted_at TEXT
);
CREATE TABLE IF NOT EXISTS signals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, segment TEXT DEFAULT 'NFO', tsymbol TEXT, strategy_tag TEXT,
    ttype TEXT, entry_time TEXT, entry_price REAL, status TEXT, sl REAL, target REAL, username TEXT,
    exit_time TEXT, expirydate TEXT, optiontype TEXT, price REAL, data_source TEXT,
    contract_symbol TEXT, index_name TEXT, trade_mode TEXT, lots REAL, lot_size REAL
);
CREATE TABLE IF NOT EXISTS trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, strategy_family TEXT, strategy_name TEXT,
    symbol TEXT, token TEXT, exchange TEXT, trade_type TEXT, entry_time TEXT, entry_price REAL,
    exit_time TEXT, exit_price REAL, quantity REAL, pnl REAL, target REAL, sl REAL,
    exit_reason TEXT, execution_mode TEXT, group_name TEXT, created_at TEXT, is_test INTEGER DEFAULT 0,
    contract_symbol TEXT, lots REAL, lot_size REAL, segment TEXT, index_name TEXT, data_source TEXT,
    strategy_tag TEXT, entry_spot REAL, signal_id INTEGER
);
CREATE TABLE IF NOT EXISTS trade_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, strategy TEXT, symbol TEXT, order_no TEXT,
    status_text TEXT, status_code INTEGER, order_type TEXT, product TEXT, exchange TEXT,
    price REAL, qty REAL, message TEXT, matched INTEGER DEFAULT 1, created_at TEXT,
    broker_name TEXT, nord_no TEXT, stat TEXT, st_code TEXT, order_detail TEXT, response_json TEXT,
    exit_response_json TEXT, side TEXT, source TEXT
);
CREATE TABLE IF NOT EXISTS admin_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT, symbol TEXT, exchange TEXT, instrument TEXT, option_type TEXT,
    strike REAL, expiry TEXT, contract TEXT, side TEXT, lots REAL, lot_size REAL, qty REAL, entry_price REAL,
    target REAL, sl REAL, note TEXT, strategy_name TEXT DEFAULT 'Admin Signal', status TEXT DEFAULT 'OPEN',
    exit_reason TEXT, close_price REAL, created_by TEXT, created_at TEXT, closed_by TEXT, closed_at TEXT
);
CREATE TABLE IF NOT EXISTS admin_trade_recipients (
    id INTEGER PRIMARY KEY AUTOINCREMENT, admin_trade_id INTEGER NOT NULL, username TEXT NOT NULL,
    status TEXT NOT NULL, skip_reason TEXT, position_id INTEGER, order_id TEXT, broker_name TEXT, mode TEXT,
    qty REAL, entry_price REAL, exit_price REAL, pnl REAL, created_at TEXT, closed_at TEXT, exit_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_atr_trade ON admin_trade_recipients(admin_trade_id);
CREATE INDEX IF NOT EXISTS idx_atr_user ON admin_trade_recipients(username);
CREATE TABLE IF NOT EXISTS panels (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, plan TEXT, trading_status TEXT,
    admin_status TEXT, running_trade INTEGER DEFAULT 0, trade_per_day INTEGER, max_profit REAL,
    max_loss REAL, notes TEXT, updated_at TEXT,
    cash_fund REAL DEFAULT 100000, lot INTEGER DEFAULT 1, trade_count INTEGER DEFAULT 5,
    exit_day TEXT DEFAULT '15:15:00', as_status TEXT DEFAULT 'On', strategy_tag TEXT DEFAULT '',
    segment TEXT DEFAULT 'NIFTY', running_trade_limit INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS admin_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, code TEXT UNIQUE, discount_pct REAL DEFAULT 0,
    plan_id INTEGER, applies_to TEXT DEFAULT 'All Plans', valid_till TEXT, status TEXT DEFAULT 'Active',
    notes TEXT, created_by TEXT, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS admin_permissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, module TEXT, can_view INTEGER DEFAULT 1,
    can_edit INTEGER DEFAULT 1, updated_at TEXT, UNIQUE(user_id, module)
);
CREATE TABLE IF NOT EXISTS admin_api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT, label TEXT, api_key TEXT UNIQUE,
    status TEXT DEFAULT 'Active', created_at TEXT, last_used TEXT
);
CREATE TABLE IF NOT EXISTS qa_threads (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, subject TEXT, category TEXT, message TEXT,
    status TEXT DEFAULT 'Open', answer TEXT, answered_by TEXT, created_at TEXT, answered_at TEXT
);
CREATE TABLE IF NOT EXISTS bug_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, title TEXT, module TEXT, severity TEXT,
    description TEXT, steps TEXT, status TEXT DEFAULT 'Open', resolution TEXT, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS email_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, to_addr TEXT, subject TEXT, body TEXT, status TEXT,
    error TEXT, kind TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, subject TEXT, message TEXT,
    status TEXT DEFAULT 'Open', reply TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, version TEXT, description TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, role TEXT, action TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER, plan_name TEXT, code TEXT UNIQUE,
    discount REAL DEFAULT 0, username TEXT, status TEXT DEFAULT 'Active', expiry TEXT,
    created_by TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS ai_research (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, symbol TEXT, skill TEXT, question TEXT,
    status TEXT DEFAULT 'RUNNING', model TEXT, provider TEXT, answer TEXT, sources TEXT, events TEXT,
    error TEXT, exit_code INTEGER, duration_ms INTEGER, input_tokens INTEGER, output_tokens INTEGER,
    created_at TEXT, completed_at TEXT
);
CREATE TABLE IF NOT EXISTS vibe_trading_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, prompt TEXT,
    status TEXT DEFAULT 'RUNNING', provider TEXT, model TEXT, answer TEXT, tools TEXT, usage TEXT,
    error TEXT, run_id TEXT, session_id TEXT, run_dir TEXT, exit_code INTEGER, duration_ms INTEGER,
    input_tokens INTEGER, output_tokens INTEGER, created_at TEXT, completed_at TEXT
);
CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, plan_id INTEGER, plan_name TEXT, amount REAL DEFAULT 0,
    gateway TEXT DEFAULT 'razorpay', gateway_order_id TEXT, gateway_payment_id TEXT, status TEXT DEFAULT 'CREATED',
    note TEXT, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS broker_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, broker_name TEXT, userid TEXT, api_key TEXT,
    pwd TEXT, dob TEXT, mobileno TEXT, api_password TEXT, auth_key TEXT, connected INTEGER DEFAULT 0,
    connected_at TEXT, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, script_id INTEGER, strategy_family TEXT, strategy_name TEXT,
    symbol TEXT, exchange TEXT, trade_type TEXT, qty REAL, entry_price REAL, entry_time TEXT, exit_time_plan TEXT,
    target REAL, sl REAL, status TEXT DEFAULT 'OPEN', exit_price REAL, exit_time TEXT, pnl REAL DEFAULT 0,
    exit_reason TEXT, execution_mode TEXT, group_name TEXT, broker_order_id TEXT, broker_name TEXT, notes TEXT,
    last_price REAL, last_pnl REAL DEFAULT 0, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, position_id INTEGER, broker_name TEXT, broker_order_id TEXT,
    symbol TEXT, trading_symbol TEXT, exchange TEXT, transaction_type TEXT, quantity REAL, order_type TEXT,
    product TEXT, price REAL, filled_price REAL, status TEXT, mode TEXT, message TEXT, fallback_reason TEXT,
    raw TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER, created_at TEXT, expires_at TEXT, last_seen TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, code_hash TEXT, expires_at TEXT, used INTEGER DEFAULT 0,
    attempts INTEGER DEFAULT 0, created_at TEXT, ip TEXT, code_enc TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS transaction_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, request_type TEXT, amount REAL DEFAULT 0, note TEXT,
    status TEXT DEFAULT 'Pending', review_note TEXT, reviewed_by TEXT, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS broker_advice_cache (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    payload TEXT NOT NULL,
    fetched_at TEXT,
    fetched_ts REAL DEFAULT 0,
    source_url TEXT,
    etag TEXT DEFAULT '',
    fingerprint TEXT DEFAULT '',
    data_updated_at TEXT DEFAULT '',
    last_checked_at TEXT DEFAULT '',
    revision INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS wallet_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT, amount REAL, note TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS plan_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, plan_id INTEGER, status TEXT DEFAULT 'Pending',
    note TEXT, review_note TEXT, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS backtests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, strategy_name TEXT, symbol TEXT,
    status TEXT DEFAULT 'COMPLETED', config TEXT, result TEXT, saved_name TEXT, created_at TEXT, completed_at TEXT
);
CREATE TABLE IF NOT EXISTS backtest_strategies (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, name TEXT, logic_json TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS charting_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, segment TEXT NOT NULL,
    exchange TEXT DEFAULT '', instrument TEXT DEFAULT '', status TEXT DEFAULT 'Off', admin_status TEXT DEFAULT 'Off',
    lots REAL DEFAULT 1, trade_count INTEGER DEFAULT 0, max_profit REAL DEFAULT 0, max_loss REAL DEFAULT 0,
    running_trade INTEGER DEFAULT 0, strategy_tags TEXT DEFAULT '[]', symbols TEXT DEFAULT '[]',
    symbol_lots TEXT DEFAULT '{}', exit_day TEXT DEFAULT 'Intraday', fund REAL DEFAULT 0,
    created_at TEXT, updated_at TEXT, UNIQUE(username, segment)
);
CREATE TABLE IF NOT EXISTS inc_strategies (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, segment TEXT DEFAULT 'O',
    description TEXT DEFAULT '', max_lots INTEGER DEFAULT 0, amount REAL DEFAULT 0, amount_month REAL DEFAULT 0,
    amount_quarterly REAL DEFAULT 0, amount_half_yearly REAL DEFAULT 0, amount_yearly REAL DEFAULT 0,
    active INTEGER DEFAULT 1, created_at TEXT
);
CREATE TABLE IF NOT EXISTS inc_services (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, instrument_token TEXT DEFAULT '',
    exch_seg TEXT DEFAULT 'NFO', lotsize INTEGER DEFAULT 1, segment TEXT DEFAULT 'O', active INTEGER DEFAULT 1,
    created_at TEXT
);
CREATE TABLE IF NOT EXISTS inc_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, service_name TEXT NOT NULL,
    strategy_names TEXT DEFAULT '[]', lot_size INTEGER DEFAULT 1, order_type TEXT DEFAULT '2', product_type TEXT DEFAULT '2',
    active_status TEXT DEFAULT '1', group_qty INTEGER DEFAULT 0, segment TEXT DEFAULT 'O',
    created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS inc_signals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, sig_uid TEXT UNIQUE, strategy TEXT, symbol TEXT, trade_symbol TEXT,
    type TEXT, price REAL DEFAULT 0, mt4_price REAL DEFAULT 0, qty_percent REAL DEFAULT 100,
    exchange TEXT DEFAULT 'NFO', option_type TEXT DEFAULT '', strike TEXT DEFAULT '', expiry TEXT DEFAULT '',
    segment TEXT DEFAULT 'O', token TEXT DEFAULT '', lot_size INTEGER DEFAULT 1, exit_status TEXT DEFAULT '-',
    target REAL DEFAULT 0, stop_loss REAL DEFAULT 0, tsl REAL DEFAULT 0, price_type TEXT DEFAULT 'Manual',
    username TEXT DEFAULT 'admin', created_at TEXT, dt_epoch INTEGER DEFAULT 0, source TEXT DEFAULT 'Desk',
    rule_name TEXT DEFAULT '', processed INTEGER DEFAULT 0, note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS inc_signal_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT, signal_uid TEXT, signal_id INTEGER, username TEXT, strategy TEXT,
    trade_symbol TEXT, signal_type TEXT, action TEXT, qty INTEGER DEFAULT 0, lots INTEGER DEFAULT 0,
    price REAL DEFAULT 0, order_type TEXT DEFAULT '', product_type TEXT DEFAULT '', reason TEXT DEFAULT '',
    status TEXT DEFAULT 'PAPER', created_at TEXT
);
CREATE TABLE IF NOT EXISTS inc_tranches (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, strategy TEXT, trade_symbol TEXT, symbol TEXT,
    side TEXT, qty INTEGER DEFAULT 0, qty_remaining INTEGER DEFAULT 0, price REAL DEFAULT 0,
    entry_time TEXT, signal_id TEXT, signal_type TEXT, target REAL DEFAULT 0, stop_loss REAL DEFAULT 0,
    tsl REAL DEFAULT 0, lotsize INTEGER DEFAULT 1, lots INTEGER DEFAULT 1, status TEXT DEFAULT 'OPEN',
    exit_price REAL, exit_time TEXT, exit_status TEXT DEFAULT '', pnl_points REAL DEFAULT 0, pnl REAL DEFAULT 0,
    created_at TEXT
);
CREATE TABLE IF NOT EXISTS inc_rule_strategies (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, strategy_name TEXT DEFAULT '', symbol TEXT DEFAULT 'NIFTY',
    exchange TEXT DEFAULT 'NFO', timeframe TEXT DEFAULT '5M', side TEXT DEFAULT 'BUY', condition TEXT DEFAULT '',
    condition_array TEXT DEFAULT '[]', indicator TEXT DEFAULT 'MA', price_source TEXT DEFAULT 'close',
    period TEXT DEFAULT '1', inside_indicator TEXT DEFAULT 'EMA', buffer_value TEXT DEFAULT '2', offset TEXT DEFAULT '0',
    target REAL DEFAULT 0, stoploss REAL DEFAULT 0, tsl REAL DEFAULT 0, entry_time TEXT DEFAULT '', exit_time TEXT DEFAULT '',
    notrade_time TEXT DEFAULT '', number_of_trade INTEGER DEFAULT 0, max_profit REAL DEFAULT 0, max_loss REAL DEFAULT 0,
    active INTEGER DEFAULT 1, state_json TEXT DEFAULT '{}', created_by TEXT, created_at TEXT, updated_at TEXT,
    last_candle_ts TEXT DEFAULT '', last_signal_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS inc_candles (
    id INTEGER PRIMARY KEY AUTOINCREMENT, rule_id INTEGER, symbol TEXT, timeframe TEXT, bucket_ts INTEGER,
    open REAL DEFAULT 0, high REAL DEFAULT 0, low REAL DEFAULT 0, close REAL DEFAULT 0, volume REAL DEFAULT 0,
    updated_at TEXT, UNIQUE(rule_id, symbol, timeframe, bucket_ts)
);
"""


def _now(days_ago=0, hours_ago=0):
    # Real current IST time (used by audit logs and runtime activity records).
    base = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
    base = base - timedelta(days=days_ago, hours=hours_ago)
    return base.strftime("%Y-%m-%d %H:%M:%S")


# Strategy Tags shown in the panel (Edit Client / Strategy Tag / ChartingPlatform / Signals / Trade History).
# Order matches the Aries India client panel list; the original defaults are kept for existing rows.
DEFAULT_STRATEGY_TAGS = [
    "Breakout", "Momentum", "Trend Following", "Reversal", "Option Flow", "Scalping Pro",
    "PivotAI", "MomentumWave", "SupertrendSwing", "Scalpsniper", "CrossWaveStrategy", "SUPEREMA",
    "ARIESOPTION(Stock)", "MCXTrendForce", "EMAX", "BankNiftyScalper", "Scalping-Synex",
    "Priceactionscalping", "StockPulse", "TRENDINGSCALP", "TradeReactor", "StrikeZoneAI",
    "BNOPTIONHUNTER", "Thewheel", "ADIndex", "ABPHOENIX", "Alphasignal", "brahmashtra",
    "ARIESPLUS", "AREISMARVO", "ARIESFBO", "ARIESRETESTPRO", "Increnzo_Strategy",
    "HNI OPTION", "MR100", "PREMIUM OPTION", "MR200",
]

# Complete built-in strategy catalog shown on Admin -> Strategy Today even when no bot
# script is configured and no trade exists for the selected date.
STRATEGY_CATALOG = [
    ("One Directional", "Scalping"), ("Multi Directional", "Scalping"),
    ("Multi_Conditional", "Scalping"), ("Fixed Price", "Scalping"),
    ("LongStrangle", "Option Strategy"), ("ShortStrangle", "Option Strategy"),
    ("LongStraddle", "Option Strategy"), ("ShortStraddle", "Option Strategy"),
    ("LongIronButterfly", "Option Strategy"), ("ShortIronButterfly", "Option Strategy"),
    ("LongIronCondor", "Option Strategy"), ("ShortIronCondor", "Option Strategy"),
    ("BearCallSpread", "Option Strategy"), ("BearPutSpread", "Option Strategy"),
    ("BullCallSpread", "Option Strategy"), ("BullPutSpread", "Option Strategy"),
    ("BullCallLadder", "Option Strategy"), ("BearPutLadder", "Option Strategy"),
    ("CoveredCall", "Option Strategy"), ("CoveredPut", "Option Strategy"),
    ("LongCollar", "Option Strategy"), ("ShortCollar", "Option Strategy"),
    ("RatioCallSpread", "Option Strategy"), ("RatioPutSpread", "Option Strategy"),
    ("ShortShifting", "Option Strategy"), ("LongShifting", "Option Strategy"),
    ("ShortFourLegStretegy", "Option Strategy"), ("LongFourLegStretegy", "Option Strategy"),
    ("CandlestickPattern", "Pattern"), ("ChartingPattern", "Pattern"),
    ("MomentumPicker", "Golden Strategy"), ("Super MACD DMI", "Golden Strategy"),
    ("Jobbing", "Golden Strategy"), ("Indicator", "Golden Strategy"),
    ("Golden Crossover", "Golden Strategy"), ("EMA Crossover", "Golden Strategy"),
    ("SuperTrend", "Golden Strategy"), ("RSI Divergence", "Golden Strategy"),
    ("One_Minute_Tick_Strategy", "Golden Strategy"),
    ("Claude One Minute Tick", "Golden Strategy"), ("Claude Indicator", "Golden Strategy"),
    ("ChartingPlatform", "ChartingPlatform"), ("Cash", "ChartingPlatform"),
    ("Charting Signal", "ChartingPlatform"), ("Option Chain Signal", "ChartingPlatform"),
    ("HNI OPTION", "Option Strategy"), ("MR100", "Option Strategy"),
    ("PREMIUM OPTION", "Option Strategy"), ("MR200", "Option Strategy"),
]

# Master Research product names observed on software.masterresearch.co.in.
# They are grouped under the existing Option Strategy family so current UI tabs,
# engine workers, client allotment, Strategy Today and Win Rate all support them.
# Only product names/descriptions/symbol coverage are mirrored; the proprietary
# upstream signal formula was not exposed and is not claimed to be cloned here.
MASTER_RESEARCH_PRODUCTS = [
    {"name": "HNI OPTION", "symbols": ["NIFTY", "BANKNIFTY"],
     "description": "BANKNIFTY OPTION NIFTY OPTION"},
    {"name": "MR100", "symbols": ["NIFTY", "BANKNIFTY"],
     "description": "NIFTY BANKNIFTY"},
    {"name": "PREMIUM OPTION", "symbols": ["NIFTY", "BANKNIFTY"],
     "description": "NIFTY OPTION BANKNIFTY OPTION"},
    {"name": "MR200", "symbols": ["NIFTY", "BANKNIFTY", "SENSEX"],
     "description": "NIFTY BANKNIFTY SenSex"},
]
MASTER_RESEARCH_PRODUCT_VERSION = 1

# New improved "Pro" strategy variants — applied as NEW strategies (old strategies stay
# unchanged). Pro variants use momentum-confirmed entries, higher profit exit targets
# (1.6x), tighter protective stops (0.75x) and breakeven / trailing profit locking.
PRO_SUFFIX = " Pro"
_BASE_STRATEGY_CATALOG = list(STRATEGY_CATALOG)
STRATEGY_CATALOG = (
    list(_BASE_STRATEGY_CATALOG)
    + [(name + PRO_SUFFIX, fam) for (name, fam) in _BASE_STRATEGY_CATALOG]
    + [("EMA-20 + RSI Momentum" + PRO_SUFFIX, "Increnzo_Strategy"),
       ("EMA-20 + RSI Momentum (Modified)" + PRO_SUFFIX, "Increnzo_Strategy")]
)


def seed():
    conn = db()
    conn.executescript(SCHEMA)

    plans = [
        ("Live Account", 4999, 30, ["Scalping", "Option Strategy", "Pattern", "Golden Strategy"],
         "Full live trading access with all core strategy families for 30 days."),
        ("Free Demo Account", 0, 7, ["Scalping", "Option Strategy", "Pattern"],
         "Paper trading demo account to explore the strategy builders."),
        ("Three Days Live Account", 999, 3, ["Scalping", "Option Strategy", "Pattern", "ChartingPlatform"],
         "Short 3-day live trial of the algo trading engine."),
        ("Premium Pro", 9999, 90, ["Scalping", "Option Strategy", "Pattern", "Golden Strategy", "ChartingPlatform"],
         "All strategy families including Golden / Indicator engine and charting terminal."),
        ("Basic Plan", 1999, 15, ["Scalping", "Pattern"],
         "Starter plan with scalping and pattern scripts."),
    ]
    for p in plans:
        conn.execute("INSERT INTO plans (name, price, duration_days, categories, description) VALUES (?,?,?,?,?)",
                     (p[0], p[1], p[2], json.dumps(p[3]), p[4]))

    # admin + subadmin login accounts (SuperAdmin is created by ensure_migrations).
    # No demo clients or extra demo subadmins are seeded — create them dynamically from the panel.
    # No static passwords: each seeded account gets a random (or env-provided) initial password.
    users = [
        ("admin", bootstrap_password("admin", "ADMIN_PASSWORD"), "Admin User", "admin", "admin@ariesindia.in", "9000000001", None, None, None, None, 0, None, 124500, _now(90)),
        ("subadmin", bootstrap_password("subadmin", "SUBADMIN_PASSWORD"), "Rahul Sharma", "subadmin", "rahul@ariesindia.in", "9000000002", None, None, None, None, 0, None, 45000, _now(80)),
    ]  # seeded accounts are forced to change password on first login (must_change_password=1)
    for u in users:
        conn.execute("""INSERT INTO users (username,password,name,role,email,phone,subadmin_id,plan_id,account_type,service_end,live_trading,ip_address,wallet,created_at,must_change_password)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)""", u)

    tags = list(DEFAULT_STRATEGY_TAGS)
    for t in tags:
        conn.execute("INSERT INTO strategy_tags (name, created_by, created_at) VALUES (?,?,?)", (t, "admin", _now(60)))
    # allot tags to clients (only for clients that actually exist — none are seeded)
    client_ids = [r["id"] for r in conn.execute("SELECT id FROM users WHERE role='user'").fetchall()]
    for uid in client_ids:
        for tid in random.sample(range(1, 7), 3):
            conn.execute("INSERT OR IGNORE INTO user_tags (user_id, tag_id) VALUES (?,?)", (uid, tid))

    # ---------------- groups + scripts ----------------
    groups = [
        ("brahmashtra", "Option Strategy", "5000", "10", "Weekly", "Intraday",
         "working for call and put in the market earning way", "admin", _now(34)),
        ("NIFTY Scalper", "Scalping", "25000", "12", "Weekly", "Intraday",
         "High-frequency algorithmic scalping with automated order slicing, real-time volume breakout, and dynamic trailing stop.",
         "admin", _now(28)),
        ("Breakout Hunter", "Pattern", "15000", "18", "Monthly", "Intraday",
         "Algorithmic chart pattern recognition with automated Fibonacci retracement entry and zero-lag confirmation.",
         "admin", _now(25)),
        ("Momentum Quant", "Indicator", "20000", "15", "Monthly", "Delivery",
         "Institutional quantitative trading engine with real-time volatility filtering and systematic risk mitigation.",
         "admin", _now(21)),
        ("Charting Edge", "ChartingPlatform", "10000", "9", "Weekly", "Intraday",
         "Charting signal engine with live option-chain terminal and strategy tags.", "admin", _now(18)),
    ]
    for g in groups:
        conn.execute("""INSERT INTO groups (group_name,strategy_type,fund_requirement,risk,time_origin,product_type,message,created_by,created_at)
                        VALUES (?,?,?,?,?,?,?,?,?)""", g)

    base_cfg = {
        "username": "admin", "entry_time": "09:20:00", "exit_time": "15:15:00", "exit_day": "Intraday",
        "trade_execution": "Mock Trade", "ts_type": "Point", "working_days": WEEKDAYS,
    }
    scripts = [
        (1, "Option Strategy", "BearCallSpread", "NIFTY", "NFO",
         {**base_cfg, "strategy": "BearCallSpread", "username": "brahmashtra", "symbol": "NIFTY",
          "exchange": "NFO", "instrument": "FUTIDX", "capital_label": "Fund Required", "fund": "5000",
          "etpattern": "Future", "strategytype": "Point", "target": 20, "sl": 20, "qty": 1, "lot": 65,
          "trade_execution": "Mock Trade", "product_type": "Intraday", "entry_time": "09:15:00",
          "exit_time": "15:25:00", "lower_range": 0, "higher_range": 0, "expiry": "2026-12-29",
          "expiry_type": "Weekly", "token": "58875", "trading_symbol": "NIFTY29DEC26F", "depth": 1,
          "deep": 0, "strike_type": "Depth_of_Strike", "instrument_type": "FUTIDX", "group": "brahmashtra"},
         0, "AddScript", _now(34), "brahmashtra", _now(34)),
        (2, "Scalping", "Multi_Conditional", "NIFTY", "NFO",
         {**base_cfg, "strategy": "Multi_Conditional", "symbol": "NIFTY", "exchange": "NFO",
          "instrument": "FUTIDX", "trade_type": "BUY", "entry_price": 25400, "entry_range": 25450,
          "lower_range": 25200, "higher_range": 25600, "target": 20, "sl": 10, "qty": 1,
          "trade_count": 5, "fixed_sm": "Single", "target_selection": "Fixed Target",
          "entry_time": "09:15:00", "exit_time": "15:14:00", "order_type": "Pending",
          "group": "Adm_NIFTY_sig_FixedTarget_101500"},
         1, "Running", _now(28), "NIFTY Scalper", _now(28)),
        (3, "Pattern", "CandlestickPattern", "NIFTY", "NFO",
         {**base_cfg, "strategy": "CandlestickPattern", "timeframe": "5", "marketwise": "All",
          "pattern": "Bullish Engulfing", "trade_type": "BUY", "explicit_pattern_type": "CandlestickPattern",
          "target": 25, "sl": 15, "qty": 1, "trade_count": 3, "exchange": "NFO", "instrument": "FUTIDX",
          "symbol": "NIFTY", "entry_time": "09:20:00", "exit_time": "15:15:00", "exit_day": "Intraday",
          "trade_execution": "Mock Trade", "reversal_exit": True},
         0, "AddScript", _now(25), "Breakout Hunter", _now(25)),
        (4, "Golden Strategy", "MomentumPicker", "NIFTY", "NFO",
         {**base_cfg, "strategy": "MomentumPicker", "exchange": "NFO", "instrument": "FUTIDX",
          "symbol": "NIFTY", "first_option_type": "CE", "call_exit_target_type": "CE",
          "call_exit_sl_type": "PE", "put_exit_target_type": "PE", "put_exit_sl_type": "CE",
          "qty": 1, "qty1": 1, "qty2": 1, "target": 20, "sl": 10, "target1": 40, "sl1": 15,
          "target2": 60, "sl2": 20, "trade_count": 5, "strike_type": "Depth_of_Strike", "depth": 1,
          "strike_type_label": "Depth_of_Strike", "group": "Adm_NIFTY_MP_DOS_101500"},
         1, "Running", _now(21), "Momentum Quant", _now(21)),
        (5, "ChartingPlatform", "Cash", "NIFTY", "NSE",
         {**base_cfg, "strategy": "Cash", "segment": "Cash", "exchange": "NSE", "symbol": "NIFTY",
          "data_source": "Option Chain", "index": "NIFTY", "lot_multiplier": 1,
          "strategy_tags": ["All"], "group": "Adm_NIFTY_CHART_101500", "trade_mode": "PaperTrade"},
         1, "Running", _now(18), "Charting Edge", _now(18)),
    ]
    for s in scripts:
        conn.execute("""INSERT INTO scripts (group_id,main_strategy,strategy,symbol,exchange,config,trading,task_status,task_time,owner,created_at)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                     (s[0], s[1], s[2], s[3], s[4], json.dumps(s[5]), s[6], s[7], s[8], s[9], s[10]))

    # allot scripts to clients (only for clients that actually exist — none are seeded)
    for uid in client_ids:
        picks = random.sample([1, 2, 3, 4, 5], 3)
        for sid in picks:
            active = 1 if random.random() > 0.25 else 0
            conn.execute("INSERT INTO client_scripts (user_id, script_id, active, allotted_at) VALUES (?,?,?,?)",
                         (uid, sid, active, _now(10)))

    # ---------------- signals / trades / trade responses ----------------
    # No demo signals, trades, charting feed or broker responses are seeded.
    # They are created dynamically by Admin (Signals, Strategy Today, Option Chain,
    # Admin Trades, Strategy Engine Worker) once real clients exist.

    # ---------------- panels ----------------
    # ---------------- panels ----------------
    conn.execute("SELECT * FROM plans").fetchall()
    plan_names = {r["id"]: r["name"] for r in conn.execute("SELECT id, name FROM plans").fetchall()}
    client_rows = conn.execute("SELECT * FROM users WHERE role='user'").fetchall()
    for c in client_rows:
        p = conn.execute("SELECT * FROM panels WHERE username=?", (c["username"],)).fetchone()
        if p:
            continue
        conn.execute("""INSERT INTO panels (username,plan,trading_status,admin_status,running_trade,trade_per_day,max_profit,max_loss,notes,updated_at)
                        VALUES (?,?,?,?,?,?,?,?,?,?)""",
                     (c["username"], plan_names.get(c["plan_id"], "Live Account"),
                      "On" if c["live_trading"] else "Off", "Off" if c["username"] == "user" else "On",
                      random.randint(0, 3), random.choice([3, 5, 10]), 2500, 1500,
                      "Panel configured", _now(random.randint(1, 8))))

    # ---------------- tickets & updates ----------------
    updates = [
        ("New Option Strategy templates released", "v2.4.0", "Added Shifting and Four-Leg option templates with custom strike ranges.", _now(1)),
        ("Backtest engine upgrade - ClickHouse speed boost", "v2.3.0", "Faster 1-minute option chain backtests and incremental result runs.", _now(4)),
        ("Strategy Tags for ChartingPlatform signals", "v2.2.0", "Tag all charting signals and filter them in Trade History.", _now(9)),
        ("Live price WebSocket stability improvements", "v2.1.0", "Reconnect improvements and option-chain volume / OI updates.", _now(15)),
    ]
    for u in updates:
        conn.execute("INSERT INTO updates (title, version, description, created_at) VALUES (?,?,?,?)", u)

    for i in range(4):
        u = random.choice(["Admin", "Rahul Sharma"])
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (u, "Admin", "Login", _now(0, i)))

    # ---------------- settings / wallet / plan requests ----------------
    settings = {
        "company_name": COMPANY,
        "data_start_time": "2026-12-17 09:15:00",
        "data_feed": "Active",
        "auto_login": "Off",
        "ip_price": "199",
        "disclaimer": "Trading in securities and derivatives involves substantial risk of loss. Past performance of any strategy does not guarantee future results. Clients are responsible for their own trading decisions and for complying with applicable exchange and SEBI regulations.",
    }
    for k, v in settings.items():
        conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)", (k, v))
    for r in conn.execute("SELECT * FROM users").fetchall():
        w = r["wallet"] or 0
        if w:
            conn.execute("INSERT INTO wallet_transactions (user_id, username, amount, note, created_at) VALUES (?,?,?,?,?)",
                         (r["id"], r["username"], w, "Wallet opening balance", _now(25)))
    # sample saved backtests + strategy presets
    for uname, nm, bt_cfg in [
        ("admin", "Short Straddle Quarterly", {**bt_default_cfg(), "strategy": "ShortStraddle", "symbol": "NIFTY", "from_date": "2026-07-01", "to_date": "2026-09-30"}),
    ]:
        res = simulate_backtest(bt_cfg)
        conn.execute("INSERT INTO backtests (username, strategy_name, symbol, status, config, result, saved_name, created_at, completed_at) VALUES (?,?,?,?,?,?,?,?,?)",
                     (uname, bt_cfg["strategy"], bt_cfg["symbol"], "COMPLETED", json.dumps(bt_cfg), json.dumps(res), nm, _now(5), _now(5)))
    conn.execute("INSERT INTO backtest_strategies (username, name, logic_json, created_at) VALUES (?,?,?,?)",
                 ("admin", "NIFTY Short Straddle Preset", json.dumps({"is_options_strategy": True, "backtest_config": {**bt_default_cfg(), "strategy": "ShortStraddle"}, "rules": ["Base: ShortStraddle", "Asset: NIFTY", "Interval: 09:20 -> 15:15"]}), _now(6)))
    conn.commit()
    conn.close()


# ============================================================================
# Helpers
# ============================================================================
def client_status(service_end: str) -> str:
    if not service_end:
        return "expired"
    return "active" if service_end >= TODAY else "expired"


VALIDITY_DAYS = {"Monthly": 30, "Quarterly": 90, "Yearly": 365}


def _user_auto_deactivate(u):
    try:
        v = u["auto_deactivate"]
        return 0 if (v is not None and int(v) == 0) else 1
    except Exception:
        return 1


def effective_client_status(u):
    """Account status: auto-deactivates on service_end expiry only when the switch is ON."""
    try:
        role = u["role"]
    except Exception:
        role = "user"
    if role != "user":
        return "active"
    if _user_auto_deactivate(u) == 0:
        return "active"
    try:
        se = u["service_end"]
    except Exception:
        se = None
    return client_status(se)


def validity_end_date(cycle, base=None):
    days = VALIDITY_DAYS.get(str(cycle or ""), None)
    if not days:
        return None
    try:
        b = datetime.strptime(base or TODAY, "%Y-%m-%d")
    except Exception:
        b = datetime.strptime(TODAY, "%Y-%m-%d")
    return (b + timedelta(days=days)).strftime("%Y-%m-%d")


USERNAME_RE = re.compile(r"^[a-z0-9_.-]{3,30}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
ACCOUNT_TYPES = ("live", "demo", "trial3")


def password_problem(pw):
    """Return an error message if the password is too weak, else ''."""
    pw = str(pw or "")
    if len(pw) < 8:
        return "Password must be at least 8 characters"
    if not re.search(r"[A-Za-z]", pw) or not re.search(r"[0-9]", pw):
        return "Password must include both letters and numbers"
    return ""


def generate_temp_password(length=12):
    """Cryptographically random temporary password containing letters and digits."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    while True:
        pw = "".join(secrets.choice(alphabet) for _ in range(length))
        if re.search(r"[A-Za-z]", pw) and re.search(r"[0-9]", pw):
            return pw


def bootstrap_password(username, env_var):
    """Initial password for a seeded account: env var if set, else a random one."""
    env_pw = str(os.environ.get(env_var) or "").strip()
    if env_pw:
        return env_pw
    pw = generate_temp_password(12)
    print("  Generated initial password for %s: %s  (must be changed on first login)" % (username, pw))
    return pw


def valid_date_str(s):
    s = str(s or "").strip()
    if not re.match(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$", s):
        return False
    try:
        return datetime.strptime(s, "%Y-%m-%d").strftime("%Y-%m-%d") == s
    except Exception:
        return False


def account_type_for_plan(plan):
    """Derive account_type from plan (free/demo -> demo, short trial -> trial3, else live)."""
    if not plan:
        return "live"
    try:
        price = float(plan["price"] or 0)
    except Exception:
        price = 0.0
    name = str(plan["name"] or "").lower()
    try:
        days = int(plan["duration_days"] or 0)
    except Exception:
        days = 0
    if price <= 0 or "demo" in name or "free" in name:
        return "demo"
    if "three day" in name or "3 day" in name or "trial" in name or (0 < days <= 3):
        return "trial3"
    return "live"


def row_dict(r):
    return {k: r[k] for k in r.keys()} if r is not None else None


def log_activity(user, role, action):
    conn = db()
    conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                 (user, role, action, _now(0)))
    conn.commit()
    conn.close()


def normalize_date(s: str) -> str:
    t = (s or "").strip().replace(".", "-").replace("/", "-")[:10]
    # Accept DD-MM-YYYY (frontend Trade History sends 25.12.2026) and convert to ISO.
    m = re.match(r"^(\d{2})-(\d{2})-(\d{4})$", t)
    if m:
        t = "%s-%s-%s" % (m.group(3), m.group(2), m.group(1))
    return t


def parse_dt(s: str):
    try:
        return datetime.strptime((s or "")[:19], "%Y-%m-%d %H:%M:%S")
    except Exception:
        try:
            return datetime.strptime((s or "")[:10], "%Y-%m-%d")
        except Exception:
            return datetime(2026, 12, 17)


def user_public(u):
    return {
        "id": u["id"], "username": u["username"], "name": u["name"], "role": u["role"],
        "email": u["email"], "phone": u["phone"], "subadmin_id": u["subadmin_id"],
        "plan_id": u["plan_id"], "account_type": u["account_type"],
        "service_end": u["service_end"], "live_trading": _live_trading_active(u),
        "service_end_date": u["service_end"], "wallet": u["wallet"] if "wallet" in u.keys() else 0,
    }


import base64 as _base64
import hashlib as _hashlib
import hmac as _hmac
import urllib.error as _urllib_error


def get_setting(key, default=""):
    try:
        conn = db()
        r = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
        conn.close()
        return r["value"] if r and r["value"] is not None else default
    except Exception:
        return default


def _client_lot(conn, username):
    """Admin-set per-client lot count (panels.lot). Different clients can have different lots."""
    try:
        r = conn.execute("SELECT lot FROM panels WHERE lower(username)=lower(?)",
                         (str(username or "").strip(),)).fetchone()
        if r is not None and r["lot"] is not None:
            return max(1, min(100, int(round(float(r["lot"])))))
    except Exception:
        pass
    return 1


def _primary_admin_username(conn):
    """Username of the primary admin account used for 'admin runs all strategies' execution."""
    try:
        r = conn.execute(
            "SELECT username FROM users WHERE role IN ('admin','superadmin') "
            "ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END, id LIMIT 1").fetchone()
        if r and r["username"]:
            return r["username"]
    except Exception:
        pass
    return "admin"


def _sync_client_lot(conn, username, lot, old_lot=None, charting=True, sync_symbols=True):
    """Save the per-client lot on the client panel and keep ChartingPlatform settings in sync."""
    uname = str(username or "").strip()
    if not uname:
        return 1
    try:
        new_lot = max(1, min(100, int(round(float(lot or 1)))))
    except Exception:
        new_lot = 1
    now_str = ist_now().strftime("%Y-%m-%d %H:%M:%S")
    row = conn.execute("SELECT id, lot FROM panels WHERE lower(username)=lower(?)", (uname,)).fetchone()
    prev = None
    if row is not None:
        try:
            prev = max(1, min(100, int(round(float(row["lot"] or 1)))))
        except Exception:
            prev = 1
        conn.execute("UPDATE panels SET lot=?, updated_at=? WHERE id=?", (new_lot, now_str, row["id"]))
    else:
        try:
            conn.execute("""INSERT INTO panels (username, plan, trading_status, admin_status, running_trade, trade_per_day,
                                                max_profit, max_loss, notes, updated_at, lot)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                         (uname, "-", "Off", "Off", 0, 5, 2500, 1500, "Panel created", now_str, new_lot))
        except Exception:
            pass
    if charting:
        try:
            old_base = old_lot if old_lot is not None else prev
            rows = conn.execute("SELECT * FROM charting_settings WHERE lower(username)=lower(?)", (uname,)).fetchall()
            for cr in rows:
                try:
                    sl = json.loads(cr["symbol_lots"] or "{}")
                    if not isinstance(sl, dict):
                        sl = {}
                except Exception:
                    sl = {}
                if sync_symbols and old_base is not None:
                    for k, v in list(sl.items()):
                        try:
                            if int(round(float(v))) == int(old_base):
                                sl[k] = new_lot
                        except Exception:
                            pass
                conn.execute("UPDATE charting_settings SET lots=?, symbol_lots=?, updated_at=? WHERE id=?",
                             (float(new_lot), json.dumps(sl), now_str, cr["id"]))
        except Exception:
            pass
    return new_lot


def sync_client_lots_from_charting(conn):
    """One-time migration: carry existing ChartingPlatform saved lots into panels.lot
    so users who already had a saved ChartingPlatform Lot are not reset to 1."""
    try:
        ver = conn.execute("SELECT value FROM settings WHERE key='client_lot_sync_version'").fetchone()
        if ver and str(ver[0]) == "1":
            return
        rows = conn.execute("""SELECT username, lots FROM charting_settings
                               ORDER BY CASE WHEN segment='NSE_Option' THEN 0 ELSE 1 END, id""").fetchall()
        seen = set()
        for r in rows:
            uname = str(r["username"] or "").strip()
            if not uname or uname.lower() in seen:
                continue
            seen.add(uname.lower())
            try:
                lot = max(1, min(100, int(round(float(r["lots"] or 1)))))
            except Exception:
                lot = 1
            if lot <= 1:
                continue
            prow = conn.execute("SELECT lot FROM panels WHERE lower(username)=lower(?)", (uname,)).fetchone()
            cur_lot = 1
            if prow is not None and prow["lot"] is not None:
                try:
                    cur_lot = int(round(float(prow["lot"])))
                except Exception:
                    cur_lot = 1
            if cur_lot <= 1:
                _sync_client_lot(conn, uname, lot, old_lot=cur_lot, sync_symbols=False)
        conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('client_lot_sync_version','1')")
        conn.commit()
    except Exception:
        pass


def subscription_active(u):
    if u["role"] != "user":
        return True
    return effective_client_status(u) == "active"


def user_public_full(u):
    d = user_public(u)
    d["subscription_active"] = subscription_active(u)
    d["subscription_required"] = (u["role"] == "user" and not subscription_active(u))
    d["status"] = effective_client_status(u) if u["role"] == "user" else "active"
    try:
        d["auto_deactivate"] = bool(_user_auto_deactivate(u))
    except Exception:
        d["auto_deactivate"] = True
    try:
        d["validity_cycle"] = u["validity_cycle"] or "Custom"
    except Exception:
        d["validity_cycle"] = "Custom"
    try:
        d["must_change_password"] = bool(u["must_change_password"])
    except Exception:
        d["must_change_password"] = False
    return d


def activate_subscription(conn, u, plan, note="", by="System"):
    """Activate or extend a client's subscription by plan.duration_days. Returns new service_end (YYYY-MM-DD)."""
    base = max((u["service_end"] or TODAY), TODAY)
    try:
        new_end = (datetime.strptime(base, "%Y-%m-%d") + timedelta(days=int(plan["duration_days"] or 30))).strftime("%Y-%m-%d")
    except Exception:
        new_end = TODAY
    conn.execute("UPDATE users SET plan_id=?, service_end=?, account_type=? WHERE id=?", (plan["id"], new_end, account_type_for_plan(plan), u["id"]))
    panel = conn.execute("SELECT id FROM panels WHERE username=?", (u["username"],)).fetchone()
    if panel:
        conn.execute("UPDATE panels SET plan=?, admin_status='On' WHERE username=?", (plan["name"], u["username"]))
    else:
        conn.execute("INSERT INTO panels (username,plan,trading_status,admin_status,running_trade,trade_per_day,max_profit,max_loss,notes,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                     (u["username"], plan["name"], "Off", "On", 0, 5, 2500, 1500, "Panel created on subscription", _now(0)))
    try:
        conn.execute("INSERT INTO wallet_transactions (user_id, username, amount, note, created_at) VALUES (?,?,?,?,?)",
                     (u["id"], u["username"], 0, "Subscription activated: " + plan["name"] + " (valid till " + new_end + ")", _now(0)))
    except Exception:
        pass
    conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                 (by, "System", "Activated " + plan["name"] + " for " + u["username"] + " till " + new_end + ((" — " + note) if note else ""), _now(0)))
    return new_end


# ============================================================================
# Backtest / Quant engine (simplified deterministic simulator)
# ============================================================================
import statistics as _statistics

BT_LEGS = {
    "ShortStraddle": [("CE", "ATM", "SELL", 1), ("PE", "ATM", "SELL", 1)],
    "LongStraddle": [("CE", "ATM", "BUY", 1), ("PE", "ATM", "BUY", 1)],
    "ShortStrangle": [("CE", "ATM+D", "SELL", 1), ("PE", "ATM-D", "SELL", 1)],
    "LongStrangle": [("CE", "ATM+D", "BUY", 1), ("PE", "ATM-D", "BUY", 1)],
    "ShortIronCondor": [("CE", "ATM+D", "SELL", 1), ("CE", "ATM+DEEP", "BUY", 1), ("PE", "ATM-D", "SELL", 1), ("PE", "ATM-DEEP", "BUY", 1)],
    "LongIronCondor": [("CE", "ATM+D", "BUY", 1), ("CE", "ATM+DEEP", "SELL", 1), ("PE", "ATM-D", "BUY", 1), ("PE", "ATM-DEEP", "SELL", 1)],
    "ShortIronButterfly": [("CE", "ATM", "SELL", 1), ("CE", "ATM+D", "BUY", 1), ("PE", "ATM", "SELL", 1), ("PE", "ATM-D", "BUY", 1)],
    "LongIronButterfly": [("CE", "ATM", "BUY", 1), ("CE", "ATM+D", "SELL", 1), ("PE", "ATM", "BUY", 1), ("PE", "ATM-D", "SELL", 1)],
    "BullCallSpread": [("CE", "ATM", "BUY", 1), ("CE", "ATM+D", "SELL", 1)],
    "BearPutSpread": [("PE", "ATM", "BUY", 1), ("PE", "ATM-D", "SELL", 1)],
    "BullPutSpread": [("PE", "ATM-D", "SELL", 1), ("PE", "ATM-DEEP", "BUY", 1)],
    "BearCallSpread": [("CE", "ATM+D", "SELL", 1), ("CE", "ATM+DEEP", "BUY", 1)],
    "BullCallLadder": [("CE", "ATM", "BUY", 1), ("CE", "ATM+D", "SELL", 1), ("CE", "ATM+DEEP", "SELL", 1)],
    "BearPutLadder": [("PE", "ATM", "BUY", 1), ("PE", "ATM-D", "SELL", 1), ("PE", "ATM-DEEP", "SELL", 1)],
    "CalendarSpreadCall": [("CE", "ATM|NEAR", "SELL", 1), ("CE", "ATM|FAR", "BUY", 1)],
    "CalendarSpreadPut": [("PE", "ATM|NEAR", "SELL", 1), ("PE", "ATM|FAR", "BUY", 1)],
    "CallRatioSpread": [("CE", "ATM", "BUY", 1), ("CE", "ATM+D", "SELL", 2)],
    "PutRatioSpread": [("PE", "ATM", "BUY", 1), ("PE", "ATM-D", "SELL", 2)],
}
BT_PRESETS = {
    "ShortStraddle": (20, 60), "LongStraddle": (30, 120), "ShortStrangle": (20, 60), "LongStrangle": (30, 120),
    "ShortIronCondor": (25, 50), "LongIronCondor": (25, 50), "ShortIronButterfly": (25, 50), "LongIronButterfly": (25, 50),
    "BullCallSpread": (25, 50), "BullPutSpread": (25, 50), "BearCallSpread": (25, 50), "BearPutSpread": (25, 50),
    "CalendarSpreadCall": (20, 50), "CalendarSpreadPut": (20, 50), "CallRatioSpread": (30, 80), "PutRatioSpread": (30, 80),
    "BullCallLadder": (25, 50), "BearPutLadder": (25, 50),
}


def bt_default_cfg():
    return {
        "strategy": "ShortStraddle", "symbol": "NIFTY",
        "from_date": "2026-07-01", "to_date": "2026-12-01",
        "entry_time": "09:20", "exit_time": "15:15",
        "sl_type": "pct", "target_type": "pct", "sl_pct": 20, "target_pct": 60,
        "sl_points": 30, "target_points": 60,
        "lotsize": 65, "lot": 1, "capital": 100000,
        "strike_type": "Depth_of_Strike", "depth_of_strike": 1, "deep_strike": 2,
        "expiry_type": "weekly", "time_origin": "Weekly",
        "target_type_mode": "Premium Addition", "trade_count": 1,
    }


def _bt_opt_premium(spot, strike, opt, decay=1.0, far=False):
    intrinsic = max(spot - strike, 0.0) if opt == "CE" else max(strike - spot, 0.0)
    dist = abs(spot - strike)
    tv = max(6.0, 95.0 - dist * 0.25) * (1.25 if far else 1.0) * decay
    return round(intrinsic + tv, 2)


def simulate_backtest(cfg):
    cfg = {**bt_default_cfg(), **(cfg or {})}
    strategy = cfg.get("strategy") or "ShortStraddle"
    if strategy not in BT_LEGS:
        return {"error": "Unsupported strategy template"}
    symbol = str(cfg.get("symbol") or "NIFTY").upper()
    try:
        d0 = datetime.strptime(normalize_date(cfg.get("from_date")), "%Y-%m-%d").date()
        d1 = datetime.strptime(normalize_date(cfg.get("to_date")), "%Y-%m-%d").date()
    except Exception:
        return {"error": "Invalid from_date / to_date"}
    if d1 < d0:
        return {"error": "End date must be after start date"}
    if (d1 - d0).days > 190:
        return {"error": "Date range cannot be more than 6 months"}
    try:
        capital = float(cfg.get("capital") or 100000)
        lotsize = float(cfg.get("lotsize") or 65)
        lot = float(cfg.get("lot") or 1)
        qty = lotsize * lot
        depth = float(cfg.get("depth_of_strike") or 1)
        deep = float(cfg.get("deep_strike") or 2)
        trade_count = max(1, int(float(cfg.get("trade_count") or 1)))
    except Exception:
        return {"error": "Invalid numeric fields"}
    if capital <= 0:
        return {"error": "Capital must be greater than 0"}
    if qty <= 0:
        return {"error": "Lot size must be at least 1"}
    sl_type = str(cfg.get("sl_type") or "points").lower()
    target_type = str(cfg.get("target_type") or "points").lower()
    sl_val = float(cfg.get("sl_points") if sl_type == "points" else cfg.get("sl_pct") or 10)
    target_val = float(cfg.get("target_points") if target_type == "points" else cfg.get("target_pct") or 10)
    if sl_val <= 0 or target_val <= 0:
        return {"error": "Stop loss and Target values must be greater than 0"}

    base_spot = 25000.0
    if "BANK" in symbol:
        base_spot = 63000.0
    elif symbol == "FINNIFTY":
        base_spot = 28700.0
    elif symbol == "SENSEX":
        base_spot = 81200.0
    elif symbol not in ("NIFTY",):
        base_spot = 2450.0
    step = 50.0 if base_spot >= 10000 and symbol != "BANKNIFTY" else (100.0 if base_spot >= 10000 else 20.0)
    seed_str = f"{strategy}|{symbol}|{d0}|{d1}|{cfg.get('entry_time')}"
    rnd = random.Random(sum(ord(ch) * (i + 7) for i, ch in enumerate(seed_str)))
    legs = BT_LEGS[strategy]
    n_struct = 0.0
    for _, _, side, mult in legs:
        n_struct += (mult if side == "BUY" else -mult)
    direction = "BUY" if n_struct >= 0 else "SELL"

    equity = capital
    peak = capital
    max_dd = 0.0
    max_dd_pct = 0.0
    trades = []
    equity_curve = []
    drawdown_curve = []
    monthly = {}
    rets = []
    prev_eq = capital
    spot = base_spot * (1 + rnd.uniform(-0.025, 0.025))
    first_spot = None
    last_spot = spot
    day = d0
    day_count = 0
    while day <= d1 and day_count < 135:
        if day.weekday() < 5:
            day_count += 1
            gap = rnd.gauss(0, 0.0022)
            open_spot = last_spot * (1 + gap)
            drift_bias = 0.0004
            move = rnd.gauss(drift_bias, 0.0058)
            close_spot = open_spot * (1 + move)
            if first_spot is None:
                first_spot = open_spot
            atm = round(open_spot / step) * step
            leg_entry = 0.0
            leg_exit = 0.0
            for opt, rule, side, mult in legs:
                tag = None
                if rule == "ATM":
                    strike = atm
                elif rule == "ATM+D":
                    strike = atm + depth * step
                elif rule == "ATM-D":
                    strike = atm - depth * step
                elif rule == "ATM+DEEP":
                    strike = atm + deep * step
                elif rule == "ATM-DEEP":
                    strike = atm - deep * step
                elif "|" in rule:
                    strike = atm
                    tag = rule.split("|")[1]
                else:
                    strike = atm
                far = (tag == "FAR")
                entry_px = _bt_opt_premium(open_spot, strike, opt, 1.0, far)
                if tag == "NEAR":
                    exit_px = _bt_opt_premium(close_spot, strike, opt, 0.28, False)
                elif tag == "FAR":
                    exit_px = _bt_opt_premium(close_spot, strike, opt, 0.88, True)
                else:
                    exit_px = _bt_opt_premium(close_spot, strike, opt, 0.55, False)
                if side == "BUY":
                    leg_entry += mult * entry_px
                    leg_exit += mult * exit_px
                else:
                    leg_entry -= mult * entry_px
                    leg_exit -= mult * exit_px
            net_entry = leg_entry
            entry_premium = abs(net_entry) if abs(net_entry) > 1e-6 else 1.0
            pnl_points = leg_exit - leg_entry
            target_pts = target_val if target_type == "points" else entry_premium * target_val / 100.0
            sl_pts = sl_val if sl_type == "points" else entry_premium * sl_val / 100.0
            target_pts = max(1.0, target_pts)
            sl_pts = max(1.0, sl_pts)
            reason = "EXPIRY"
            if pnl_points >= target_pts:
                pnl_points = target_pts
                reason = "TARGET"
            elif pnl_points <= -sl_pts:
                pnl_points = -sl_pts
                reason = "STOPLOSS"
            day_pnl = round(pnl_points * qty * trade_count, 2)
            exit_premium = round(entry_premium + pnl_points if direction == "BUY" else entry_premium - pnl_points, 2)
            exit_premium = max(0.0, exit_premium)
            trade = {
                "date": day.strftime("%Y-%m-%d"), "symbol": symbol, "strategy": strategy,
                "direction": direction, "underlying_price": round(close_spot, 2),
                "entry_price": round(entry_premium, 2), "exit_price": exit_premium,
                "pnl": day_pnl, "pnl_pct": round(pnl_points / entry_premium * 100.0, 2),
                "duration": "05:55:00", "reason": reason, "exit_time": cfg.get("exit_time", "15:15"),
            }
            trades.append(trade)
            equity = round(equity + day_pnl, 2)
            ret = (equity / prev_eq - 1) if prev_eq else 0.0
            rets.append(ret)
            prev_eq = equity
            if equity > peak:
                peak = equity
            dd = round(peak - equity, 2)
            dd_pct = (dd / peak * 100.0) if peak else 0.0
            if dd > max_dd:
                max_dd = dd
            if dd_pct > max_dd_pct:
                max_dd_pct = dd_pct
            equity_curve.append({"time": day.strftime("%Y-%m-%d"), "value": equity})
            drawdown_curve.append({"time": day.strftime("%Y-%m-%d"), "value": round(-dd, 2)})
            mkey = day.strftime("%Y-%m")
            monthly[mkey] = round(monthly.get(mkey, 0.0) + day_pnl, 2)
            last_spot = close_spot
        day += timedelta(days=1)

    if not trades:
        return {"error": "No trading days in the selected range"}
    pnls = [t["pnl"] for t in trades]
    wins = [p for p in pnls if p > 0]
    net = round(sum(pnls), 2)
    roi = round(net / capital * 100.0, 2)
    mean_r = _statistics.mean(rets) if rets else 0.0
    std_r = _statistics.pstdev(rets) if len(rets) > 1 else 0.0
    sharpe = round((mean_r / std_r * (252 ** 0.5)), 2) if std_r > 0 else 0.0
    vol = round(std_r * (252 ** 0.5) * 100.0, 2)
    calmar = round(roi / max_dd_pct, 2) if max_dd_pct > 0 else 0.0
    bench = round((last_spot / first_spot - 1) * 100.0, 2) if first_spot else 0.0
    summary = {
        "capital": round(capital, 2), "net_profit": net, "roi_pct": roi,
        "win_rate": round(len(wins) / len(trades) * 100.0, 2),
        "avg_profit_per_trade": round(net / len(trades), 2),
        "max_drawdown": round(max_dd, 2), "max_drawdown_pct": round(max_dd_pct, 2),
        "sharpe_ratio": sharpe, "calmar_ratio": calmar, "volatility": vol,
        "total_trades": len(trades), "benchmark_roi_pct": bench,
    }
    monthly_data = [{"label": k, "value": v} for k, v in sorted(monthly.items())]
    return {
        "config": {k: v for k, v in cfg.items() if k != "saved_name"},
        "summary": summary, "trades": trades, "equity_curve": equity_curve,
        "drawdown_curve": drawdown_curve, "monthly_data": monthly_data,
        "meta": {"engine": "quant-sim", "rows": len(trades), "generated_at": _now(0)},
    }


# ============================================================================
# NSE live market feed (official nseindia.com endpoints, in-memory cache)
# ============================================================================
import threading as _threading
import time as _time
import urllib.request as _urllib_request

NSE_BASE = "https://www.nseindia.com"
NSE_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.nseindia.com/market-data/live-market-indices",
    "Origin": "https://www.nseindia.com",
    "Connection": "close",
}
NSE_INDEX_TTL = 1.5
NSE_STATUS_TTL = 10.0
NSE_CACHE = {"indices_raw": None, "indices_at": 0.0, "status_raw": None, "status_at": 0.0, "last_error": None}
_NSE_LOCK = _threading.Lock()

NSE_TICKER_NAMES = [
    "NIFTY 50", "NIFTY BANK", "NIFTY FINANCIAL SERVICES", "NIFTY MIDCAP SELECT", "NIFTY NEXT 50",
    "INDIA VIX", "NIFTY IT", "NIFTY AUTO", "NIFTY PHARMA", "NIFTY METAL", "NIFTY FMCG",
    "NIFTY ENERGY", "NIFTY PSU BANK", "NIFTY REALTY", "NIFTY MEDIA", "NIFTY 100", "NIFTY MIDCAP 100",
    "NIFTY SMALLCAP 100", "NIFTY 500", "NIFTY HEALTHCARE INDEX",
]
NSE_SHORT_NAMES = {
    "NIFTY 50": "NIFTY 50",
    "NIFTY BANK": "BANKNIFTY",
    "NIFTY FINANCIAL SERVICES": "FINNIFTY",
    "NIFTY MIDCAP SELECT": "MIDCAP SELECT",
    "NIFTY NEXT 50": "NIFTY NEXT 50",
    "NIFTY 100": "NIFTY 100",
    "NIFTY MIDCAP 100": "MIDCAP 100",
    "NIFTY SMALLCAP 100": "SMALLCAP 100",
    "NIFTY HEALTHCARE INDEX": "NIFTY HEALTHCARE",
}


def _nse_fetch_json(path, timeout=9):
    req = _urllib_request.Request(NSE_BASE + path, headers=NSE_HEADERS)
    with _urllib_request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def _to_float(v):
    try:
        if v is None or v == "":
            return None
        return float(v)
    except Exception:
        return None


def get_nse_market(force=False):
    now = _time.time()
    with _NSE_LOCK:
        fresh = NSE_CACHE["indices_raw"] is not None and (now - NSE_CACHE["indices_at"]) < NSE_INDEX_TTL
        if (not fresh or force):
            try:
                data = _nse_fetch_json("/api/allIndices")
                if isinstance(data, dict) and data.get("data"):
                    NSE_CACHE["indices_raw"] = data
                    NSE_CACHE["indices_at"] = _time.time()
                    NSE_CACHE["last_error"] = None
            except Exception as e:  # network / timeout / HTTP error
                NSE_CACHE["last_error"] = f"{type(e).__name__}: {e}"
        status_fresh = NSE_CACHE["status_raw"] is not None and (_time.time() - NSE_CACHE["status_at"]) < NSE_STATUS_TTL
        if not status_fresh:
            try:
                st = _nse_fetch_json("/api/marketStatus", timeout=6)
                if isinstance(st, dict):
                    NSE_CACHE["status_raw"] = st
                    NSE_CACHE["status_at"] = _time.time()
            except Exception as e:
                if not NSE_CACHE["last_error"]:
                    NSE_CACHE["last_error"] = f"{type(e).__name__}: {e}"
        now2 = _time.time()
        return {
            "indices_raw": NSE_CACHE["indices_raw"],
            "indices_at": NSE_CACHE["indices_at"],
            "status_raw": NSE_CACHE["status_raw"],
            "error": NSE_CACHE["last_error"],
            "age": (now2 - NSE_CACHE["indices_at"]) if NSE_CACHE["indices_raw"] else None,
            "live": NSE_CACHE["indices_raw"] is not None and (now2 - NSE_CACHE["indices_at"]) < 30,
        }


def _norm_nse_index(d):
    name = (d.get("index") or "").strip()
    price = _to_float(d.get("last"))
    prev_close = _to_float(d.get("previousClose"))
    change = _to_float(d.get("variation"))
    if change is None and price is not None and prev_close is not None:
        change = round(price - prev_close, 2)
    change_pct = _to_float(d.get("percentChange"))
    if change_pct is None and change is not None and prev_close:
        change_pct = round(change / prev_close * 100.0, 2)
    return {
        "symbol": name,
        "index_symbol": d.get("indexSymbol") or name,
        "short": NSE_SHORT_NAMES.get(name, name),
        "category": d.get("key") or "OTHER",
        "price": price,
        "change": change,
        "change_pct": change_pct,
        "open": _to_float(d.get("open")),
        "high": _to_float(d.get("high")),
        "low": _to_float(d.get("low")),
        "prev_close": prev_close,
        "year_high": _to_float(d.get("yearHigh")),
        "year_low": _to_float(d.get("yearLow")),
        "pe": _to_float(d.get("pe")),
        "pb": _to_float(d.get("pb")),
        "dy": _to_float(d.get("dy")),
        "advances": int(_to_float(d.get("advances"))) if _to_float(d.get("advances")) is not None else None,
        "declines": int(_to_float(d.get("declines"))) if _to_float(d.get("declines")) is not None else None,
        "unchanged": int(_to_float(d.get("unchanged"))) if _to_float(d.get("unchanged")) is not None else None,
        "per_change_30d": _to_float(d.get("perChange30d")),
        "per_change_365d": _to_float(d.get("perChange365d")),
    }


def simulated_live_payload():
    base = [("NIFTY 50", "NIFTY 50", 25734.10, 0.42), ("NIFTY BANK", "BANKNIFTY", 63499.80, 0.68),
            ("NIFTY FINANCIAL SERVICES", "FINNIFTY", 28709.50, -0.15)]
    out = []
    for name, short, price, pct in base:
        jitter = round(random.uniform(-4, 4), 2)
        out.append({"symbol": name, "short": short, "price": round(price + jitter, 2),
                    "change": round(price * pct / 100, 2), "change_pct": round(pct + random.uniform(-0.08, 0.08), 2),
                    "category": "SIMULATED"})
    return {"Status": True, "status": True, "source": "simulated", "live": False, "simulated": True,
            "timestamp": datetime.now().strftime("%d-%b-%Y %H:%M"), "fetched_at": "", "prices": out,
            "all_count": len(out), "indices": out, "advances": None, "declines": None, "unchanged": None,
            "market_state": [], "gift_nifty": None,
            "message": "NSE feed unreachable - showing simulated fallback prices"}


# ---- Fast tick overlay: near real-time (1-3s) ticks for headline NSE indices ----
# NSE allIndices updates every ~5s during market hours; this overlay refreshes the
# most-watched indices every 2s (and the rest every ~6s) so digits tick like a broker terminal.
import concurrent.futures as _futures

YAHOO_HEADERS = {
    "User-Agent": NSE_HEADERS["User-Agent"],
    "Accept": "application/json,text/plain,*/*",
    "Accept-Language": "en-US,en;q=0.9",
}
YAHOO_INDEX_MAP = {
    "^NSEI": "NIFTY 50",
    "^NSEBANK": "NIFTY BANK",
    "NIFTY_FIN_SERVICE.NS": "NIFTY FINANCIAL SERVICES",
    "^INDIAVIX": "INDIA VIX",
    "^CNXIT": "NIFTY IT",
    "^CNXAUTO": "NIFTY AUTO",
    "^CNXPHARMA": "NIFTY PHARMA",
    "^CNXMETAL": "NIFTY METAL",
    "^CNXFMCG": "NIFTY FMCG",
    "^CNXENERGY": "NIFTY ENERGY",
    "^CNXPSUBANK": "NIFTY PSU BANK",
    "^CNXREALTY": "NIFTY REALTY",
    "^CNXMEDIA": "NIFTY MEDIA",
    "^CNX100": "NIFTY 100",
    "^CRSLDX": "NIFTY 500",
    "NIFTY_MIDCAP_100.NS": "NIFTY MIDCAP 100",
    "^NSEMDCP50": "NIFTY MIDCAP 50",
    "NIFTY_HEALTHCARE.NS": "NIFTY HEALTHCARE INDEX",
    "^CNXFIN": "NIFTY FINANCIAL SERVICES 25/50",
}
YAHOO_FAST_TIER = ["^NSEI", "^NSEBANK", "NIFTY_FIN_SERVICE.NS", "^INDIAVIX", "^CNXIT", "^CNXAUTO"]
YAHOO_SLOW_TIER = [s for s in YAHOO_INDEX_MAP if s not in YAHOO_FAST_TIER]
YAHOO_STATE = {"quotes": {}, "at": 0.0, "cycles": 0, "last_error": None, "updated_at": ""}
_YAHOO_LOCK = _threading.Lock()


def ist_now():
    return datetime.utcnow() + timedelta(hours=5, minutes=30)


def nse_market_open_now():
    n = ist_now()
    if n.weekday() >= 5:
        return False
    mins = n.hour * 60 + n.minute
    return 9 * 60 + 15 <= mins <= 15 * 60 + 30


# ---------------------------------------------------------------------------
# Daily Live Trading toggle (top-bar "Broker · Live ON")
# - A user must turn Live Trading ON every day.
# - It turns OFF automatically at 11:30 PM IST (MCX close; NSE closes 3:30 PM).
# - Admin trades / automated strategy bots are skipped for any user whose
#   daily Live Trading toggle is not ON for today.
# ---------------------------------------------------------------------------
LIVE_TRADING_AUTO_OFF_MIN = 23 * 60 + 30  # 11:30 PM IST (MCX session close; NSE ends 3:30 PM)
LIVE_TRADING_AUTO_OFF_LABEL = "11:30 PM IST"


def _live_trading_today(now=None):
    return (now or ist_now()).strftime("%Y-%m-%d")


def live_trading_window_open(now=None):
    now = now or ist_now()
    return (now.hour * 60 + now.minute) < LIVE_TRADING_AUTO_OFF_MIN


def _live_trading_active(u, now=None):
    """True only when the user's daily Live Trading toggle is ON for today and
    still within today's trading day (before 3:30 PM IST auto-OFF)."""
    if u is None:
        return False
    try:
        keys = u.keys()
        if "live_trading" not in keys or not u["live_trading"]:
            return False
        d = str((u["live_trading_date"] if "live_trading_date" in keys else "") or "")
    except Exception:
        return False
    now = now or ist_now()
    if d != now.strftime("%Y-%m-%d"):
        return False
    return (now.hour * 60 + now.minute) < LIVE_TRADING_AUTO_OFF_MIN


def auto_off_live_trading(conn=None, now=None, reason="Day complete"):
    """Automatically switch Live Trading OFF for every user whose enabled date is
    not today or when today's 3:30 PM IST cut-off has passed. Also clears the
    broker connected flag and panel trading status so no further trades are pushed."""
    now = now or ist_now()
    today = now.strftime("%Y-%m-%d")
    cutoff = not live_trading_window_open(now)
    own = conn is None
    if own:
        conn = db()
    off = []
    try:
        rows = conn.execute("SELECT id, username, live_trading, live_trading_date FROM users WHERE live_trading=1").fetchall()
        for r in rows:
            d = str(r["live_trading_date"] or "")
            if d == today and not cutoff:
                continue
            off.append((r["id"], r["username"]))
        for uid, uname in off:
            now_str = now.strftime("%Y-%m-%d %H:%M:%S")
            conn.execute("UPDATE users SET live_trading=0, live_trading_date=NULL WHERE id=?", (uid,))
            conn.execute("UPDATE broker_accounts SET connected=0, updated_at=? WHERE lower(username)=lower(?) AND connected=1",
                         (now_str, uname))
            conn.execute("UPDATE panels SET trading_status='Off' WHERE lower(username)=lower(?)", (uname,))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (uname, "System", "Live Trading auto-OFF — " + reason + " (daily reset; turn ON again tomorrow)", now_str))
        if off:
            conn.commit()
        return [x[1] for x in off]
    finally:
        if own:
            conn.close()


AUTO_ARM_SETTING_KEY = "auto_trade_arm_date"


def auto_arm_daily_trading(conn=None, now=None):
    """Automatically arm daily trading for every active client once per trading day
    during market hours, so strategy trades are punched automatically all day
    without anyone turning the Live Trading toggle ON manually.

    Runs once per IST date (guarded by settings.auto_trade_arm_date). A client or
    admin can still switch trading OFF later the same day; it will not be re-armed
    until the next trading day. Live broker orders still only leave the system when
    a broker account is connected (otherwise the order is paper/mock)."""
    now = now or ist_now()
    today = now.strftime("%Y-%m-%d")
    if not (nse_market_open_now() or commodity_market_open_now()):
        return []
    if not live_trading_window_open(now):
        return []
    own = conn is None
    if own:
        conn = db()
    armed = []
    try:
        row = conn.execute("SELECT value FROM settings WHERE key=?", (AUTO_ARM_SETTING_KEY,)).fetchone()
        if row and str(row["value"] or "") == today:
            return []
        now_s = now.strftime("%Y-%m-%d %H:%M:%S")
        for u in conn.execute("SELECT * FROM users WHERE role='user'").fetchall():
            try:
                if not subscription_active(u):
                    continue
            except Exception:
                continue
            uname = u["username"]
            conn.execute("UPDATE users SET live_trading=1, live_trading_date=? WHERE id=?", (today, u["id"]))
            conn.execute("UPDATE panels SET trading_status='On', updated_at=? WHERE lower(username)=lower(?)",
                         (now_s, uname))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (uname, "System", "Trading auto-armed for " + today + " (market hours)", now_s))
            armed.append(uname)
        conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (AUTO_ARM_SETTING_KEY, today))
        conn.commit()
        return armed
    finally:
        if own:
            conn.close()


def _live_trading_reset_loop():
    """Background worker: turns the daily Live Trading toggle OFF after day close
    and automatically re-arms it for active clients when the market opens."""
    while True:
        try:
            auto_off_live_trading()
        except Exception:
            pass
        try:
            auto_arm_daily_trading()
        except Exception:
            pass
        _time.sleep(20.0)


def _yahoo_fetch_quote(ysym, timeout=5):
    url = "https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(ysym) + "?interval=1m&range=1d"
    req = _urllib_request.Request(url, headers=YAHOO_HEADERS)
    with _urllib_request.urlopen(req, timeout=timeout) as r:
        j = json.loads(r.read().decode("utf-8", "replace"))
    res = (j.get("chart") or {}).get("result") or []
    if not res:
        return None
    meta = res[0].get("meta") or {}
    px = meta.get("regularMarketPrice")
    if px is None:
        return None
    prev = meta.get("chartPreviousClose")
    if prev is None:
        prev = meta.get("previousClose")
    op = meta.get("regularMarketOpen")
    if op is None:
        try:
            q = (res[0].get("indicators") or {}).get("quote") or []
            opens = (q[0].get("open") if q else None) or []
            op = next((v for v in opens if v is not None), None)
        except Exception:
            op = None
    return {
        "price": float(px),
        "prev_close": float(prev) if prev is not None else None,
        "open": float(op) if op is not None else None,
        "high": float(meta["regularMarketDayHigh"]) if meta.get("regularMarketDayHigh") is not None else None,
        "low": float(meta["regularMarketDayLow"]) if meta.get("regularMarketDayLow") is not None else None,
        "tick_time": int(meta.get("regularMarketTime") or 0),
        "name": meta.get("shortName") or meta.get("longName") or "",
    }


def _yahoo_fetch_batch(symbols):
    fetched = {}
    if not symbols:
        return fetched
    with _futures.ThreadPoolExecutor(max_workers=min(8, len(symbols))) as ex:
        futs = {ex.submit(_yahoo_fetch_quote, sym): sym for sym in symbols}
        for f in _futures.as_completed(futs):
            sym = futs[f]
            try:
                q = f.result()
                if q and q.get("price") is not None:
                    fetched[YAHOO_INDEX_MAP[sym]] = q
            except Exception:
                pass
    return fetched


def _yahoo_worker_loop():
    _time.sleep(0.1)
    while True:
        is_open = nse_market_open_now()
        try:
            if is_open:
                YAHOO_STATE["cycles"] += 1
                symbols = list(YAHOO_FAST_TIER)
                if YAHOO_STATE["cycles"] % 3 == 1:
                    symbols += YAHOO_SLOW_TIER
            else:
                symbols = list(YAHOO_INDEX_MAP.keys())
            fetched = _yahoo_fetch_batch(symbols)
            if fetched:
                with _YAHOO_LOCK:
                    q = dict(YAHOO_STATE["quotes"])
                    q.update(fetched)
                    YAHOO_STATE["quotes"] = q
                    YAHOO_STATE["at"] = _time.time()
                    YAHOO_STATE["last_error"] = None
                    YAHOO_STATE["updated_at"] = ist_now().strftime("%H:%M:%S")
        except Exception as e:
            with _YAHOO_LOCK:
                YAHOO_STATE["last_error"] = f"{type(e).__name__}: {e}"
        _time.sleep(2.0 if is_open else 20.0)


def _apply_fast_ticks(indices):
    with _YAHOO_LOCK:
        fast = dict(YAHOO_STATE["quotes"])
        updated_at = YAHOO_STATE["updated_at"]
        last_error = YAHOO_STATE["last_error"]
    matched = 0
    for x in indices:
        q = fast.get(x.get("symbol"))
        if not q:
            continue
        px = q.get("price")
        if px is None:
            continue
        px = round(float(px), 2)
        prev = q.get("prev_close")
        if prev in (None, 0):
            prev = x.get("prev_close")
        if prev:
            prev = float(prev)
            x["price"] = px
            x["prev_close"] = round(prev, 2)
            x["change"] = round(px - prev, 2)
            x["change_pct"] = round((px - prev) / prev * 100.0, 2)
        else:
            x["price"] = px
        if q.get("open") is not None:
            x["open"] = round(float(q["open"]), 2)
        if q.get("high") is not None:
            x["high"] = round(float(q["high"]), 2)
        if q.get("low") is not None:
            x["low"] = round(float(q["low"]), 2)
        x["fast"] = True
        x["tick_source"] = "NSE+FAST"
        x["tick_time"] = q.get("tick_time") or 0
        matched += 1
    return {"active": matched, "symbols": len(YAHOO_INDEX_MAP), "updated_at": updated_at,
            "last_error": last_error, "tick_ms": 2000}


def build_nse_market_payload():
    m = get_nse_market()
    raw = m["indices_raw"]
    if not raw:
        return None
    indices = []
    seen = set()
    for d in raw.get("data", []):
        if not isinstance(d, dict) or not d.get("index"):
            continue
        item = _norm_nse_index(d)
        if item["symbol"] in seen:
            continue
        seen.add(item["symbol"])
        indices.append(item)
    # Official NSE /api/allIndices values (last, variation, percentChange, previousClose)
    # are the single source of truth. Never overlay them with third-party feeds such as
    # Yahoo Finance: their previous-close / change values can disagree with NSE (e.g.
    # NIFTY 50 +68.30 on NSE vs +61.85 from Yahoo), which makes the displayed change wrong.
    fast_meta = {"active": 0, "symbols": 0, "updated_at": ist_now().strftime("%H:%M:%S"),
                 "last_error": None, "tick_ms": 2000, "source": "NSE"}
    by_name = {x["symbol"]: x for x in indices}
    ticker = [by_name[n] for n in NSE_TICKER_NAMES if n in by_name]
    st = m["status_raw"] if isinstance(m["status_raw"], dict) else {}
    ms = st.get("marketState")
    payload = {
        "Status": True, "status": True, "source": "NSE", "live": bool(m["live"]),
        "timestamp": raw.get("timestamp") or "",
        "advances": raw.get("advances"), "declines": raw.get("declines"), "unchanged": raw.get("unchanged"),
        "fetched_at": datetime.fromtimestamp(m["indices_at"]).strftime("%Y-%m-%d %H:%M:%S") if m["indices_at"] else "",
        "age_seconds": round(m["age"], 1) if m["age"] is not None else None,
        "prices": ticker,
        "all_count": len(indices),
        "market_state": ms if isinstance(ms, list) else [],
        "gift_nifty": st.get("giftnifty"),
        "indicator": st.get("indicativenifty50"),
        "indices": indices,
        "dates": raw.get("dates") or {},
        "fast_feed": fast_meta,
        "market_open": nse_market_open_now(),
        "ist_time": ist_now().strftime("%Y-%m-%d %H:%M:%S"),
    }
    if not m["live"]:
        payload["stale"] = True
        payload["message"] = "Showing last cached NSE data (" + (m["error"] or "refresh pending") + ")"
    return payload


# ============================================================================
# Commodity market feed — MCX India futures (real INR prices via Moneycontrol
# price API: pricefeed/mcx/commodityfutures + commodity expiry list)
# ============================================================================
COMMODITY_QUOTE_INTERVAL = 4.0
COMMODITY_HISTORY_TTL = 900.0
MCX_PRICE_BASE = "https://priceapi.moneycontrol.com"
MCX_PRICE_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "Origin": "https://www.moneycontrol.com",
    "Referer": "https://www.moneycontrol.com/",
}
COMMODITY_SYMBOLS = [
    {"symbol": "GOLD", "short": "GOLD", "mcx": "GOLD", "category": "PRECIOUS METALS", "exchange": "MCX", "unit": "₹ / 10 g", "base": 125600.0, "prev": 124272.0},
    {"symbol": "GOLD MINI", "short": "GOLD MINI", "mcx": "GOLDM", "category": "PRECIOUS METALS", "exchange": "MCX", "unit": "₹ / 10 g", "base": 124699.0, "prev": 123484.0},
    {"symbol": "GOLD PETAL", "short": "GOLD PETAL", "mcx": "GOLDPETAL", "category": "PRECIOUS METALS", "exchange": "MCX", "unit": "₹ / 1 g", "base": 12549.0, "prev": 12437.0},
    {"symbol": "GOLD GUINEA", "short": "GOLD GUINEA", "mcx": "GOLDGUINEA", "category": "PRECIOUS METALS", "exchange": "MCX", "unit": "₹ / 8 g", "base": 100342.0, "prev": 99443.0},
    {"symbol": "SILVER", "short": "SILVER", "mcx": "SILVER", "category": "PRECIOUS METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 149945.0, "prev": 147671.0},
    {"symbol": "SILVER MINI", "short": "SILVER MINI", "mcx": "SILVERM", "category": "PRECIOUS METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 151466.0, "prev": 149201.0},
    {"symbol": "SILVER MICRO", "short": "SILVER MICRO", "mcx": "SILVERMIC", "category": "PRECIOUS METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 151465.0, "prev": 149178.0},
    {"symbol": "CRUDE OIL", "short": "CRUDE OIL", "mcx": "CRUDEOIL", "category": "ENERGY", "exchange": "MCX", "unit": "₹ / bbl", "base": 7544.0, "prev": 7569.0},
    {"symbol": "CRUDE OIL MINI", "short": "CRUDE MINI", "mcx": "CRUDEOILM", "category": "ENERGY", "exchange": "MCX", "unit": "₹ / bbl", "base": 7542.0, "prev": 7570.0},
    {"symbol": "NATURAL GAS", "short": "NAT GAS", "mcx": "NATURALGAS", "category": "ENERGY", "exchange": "MCX", "unit": "₹ / MMBtu", "base": 320.40, "prev": 327.0},
    {"symbol": "NATURAL GAS MINI", "short": "NAT GAS MINI", "mcx": "NATGASMINI", "category": "ENERGY", "exchange": "MCX", "unit": "₹ / MMBtu", "base": 320.50, "prev": 327.0},
    {"symbol": "ELECTRICITY", "short": "ELECTRICITY", "mcx": "ELECDMBL", "category": "ENERGY", "exchange": "MCX", "unit": "₹ / MWh", "base": 5965.0, "prev": 6037.0},
    {"symbol": "COPPER", "short": "COPPER", "mcx": "COPPER", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 1153.80, "prev": 1149.60},
    {"symbol": "ALUMINIUM", "short": "ALUMINIUM", "mcx": "ALUMINIUM", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 285.20, "prev": 288.05},
    {"symbol": "ALUMINIUM MINI", "short": "ALUMINIUM MINI", "mcx": "ALUMINI", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 286.60, "prev": 289.70},
    {"symbol": "ZINC", "short": "ZINC", "mcx": "ZINC", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 361.80, "prev": 356.05},
    {"symbol": "ZINC MINI", "short": "ZINC MINI", "mcx": "ZINCMINI", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 358.75, "prev": 352.10},
    {"symbol": "LEAD", "short": "LEAD", "mcx": "LEAD", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 191.85, "prev": 191.55},
    {"symbol": "LEAD MINI", "short": "LEAD MINI", "mcx": "LEADMINI", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 196.00, "prev": 196.85},
    {"symbol": "NICKEL", "short": "NICKEL", "mcx": "NICKEL", "category": "BASE METALS", "exchange": "MCX", "unit": "₹ / kg", "base": 1424.40, "prev": 1418.50},
    {"symbol": "MENTHA OIL", "short": "MENTHA OIL", "mcx": "MENTHAOIL", "category": "AGRICULTURE", "exchange": "MCX", "unit": "₹ / kg", "base": 1285.00, "prev": 1283.50},
]
COMMODITY_SYMBOL_BY_MCX = {c["mcx"]: c for c in COMMODITY_SYMBOLS}
COMMODITY_SYMBOL_BY_NAME = {c["symbol"]: c["mcx"] for c in COMMODITY_SYMBOLS}
COMMODITY_SYMBOL_BY_SHORT = {c["short"]: c["mcx"] for c in COMMODITY_SYMBOLS}
_COMMODITY_LOCK = _threading.Lock()
COMMODITY_STATE = {"quotes": {}, "history": {}, "expiries": {}, "at": 0.0, "updated_at": "", "last_error": None, "cycles": 0, "history_at": 0.0}


def _mcx_code(symbol):
    """Normalise an MCX code / display name / alias (e.g. 'GOLD MINI' -> 'GOLDM')."""
    txt = " ".join(str(symbol or "").upper().split())
    if not txt:
        return None
    if txt in COMMODITY_SYMBOL_BY_MCX:
        return txt
    if txt in COMMODITY_SYMBOL_BY_NAME:
        return COMMODITY_SYMBOL_BY_NAME[txt]
    if txt in COMMODITY_SYMBOL_BY_SHORT:
        return COMMODITY_SYMBOL_BY_SHORT[txt]
    compact = re.sub(r"[^A-Z0-9]", "", txt)
    for cfg in COMMODITY_SYMBOLS:
        if compact and compact in (re.sub(r"[^A-Z0-9]", "", cfg["mcx"]), re.sub(r"[^A-Z0-9]", "", cfg["symbol"]), re.sub(r"[^A-Z0-9]", "", cfg["short"])):
            return cfg["mcx"]
    return None


def _is_mcx_symbol(symbol):
    return _mcx_code(symbol) is not None


def _mcx_live_price(code):
    """Live MCX LTP from the commodity feed cache; fetches the quote once if the cache is cold."""
    code = _mcx_code(code)
    if not code:
        return None, False
    with _COMMODITY_LOCK:
        q = COMMODITY_STATE["quotes"].get(code)
    if isinstance(q, dict):
        px = _num_or_none(q.get("lastPrice"))
        if px:
            return round(float(px), 2), True
    cfg = COMMODITY_SYMBOL_BY_MCX.get(code)
    if not cfg:
        return None, False
    try:
        d = _mcx_fetch_quote(cfg)
        if isinstance(d, dict):
            px = _num_or_none(d.get("lastPrice"))
            if px:
                now = _time.time()
                with _COMMODITY_LOCK:
                    qmap = dict(COMMODITY_STATE["quotes"])
                    qmap[code] = d
                    COMMODITY_STATE["quotes"] = qmap
                    COMMODITY_STATE["at"] = now
                    COMMODITY_STATE["updated_at"] = ist_now().strftime("%H:%M:%S")
                return round(float(px), 2), True
    except Exception:
        pass
    base = cfg.get("base")
    return (round(float(base), 2), False) if base else (None, False)


def commodity_market_open_now():
    """MCX India trading session: Monday-Friday 09:00-23:30 IST."""
    n = ist_now()
    if n.weekday() >= 5:
        return False
    mins = n.hour * 60 + n.minute
    return 9 * 60 <= mins <= 23 * 60 + 30


def _num_or_none(v):
    try:
        if v is None or v == "":
            return None
        return float(v)
    except Exception:
        return None


def _mcx_get_json(url, timeout=8):
    req = _urllib_request.Request(url, headers=MCX_PRICE_HEADERS)
    with _urllib_request.urlopen(req, timeout=timeout) as r:
        raw = r.read().decode("utf-8", "replace")
    return json.loads(raw)


def _mcx_fetch_expiry(code):
    url = (MCX_PRICE_BASE + "/technicalCompanyData/commodity/getExpiryDates?symbol=" + urllib.parse.quote(code)
           + "&exchange=MCX&type=futures&deviceType=W")
    j = _mcx_get_json(url, timeout=8)
    de = j.get("default_expiry") if isinstance(j, dict) else None
    exp = ""
    if isinstance(de, list) and de:
        exp = str(de[0] or "")
    elif isinstance(de, str):
        exp = de
    if not exp:
        dl = (j.get("dataList") if isinstance(j, dict) else None) or []
        if dl and isinstance(dl[0], list) and dl[0]:
            exp = str(dl[0][0] or "")
    return exp or None


def _mcx_expiry_for(code, force=False):
    now = _time.time()
    with _COMMODITY_LOCK:
        hit = COMMODITY_STATE["expiries"].get(code)
    if hit and not force and now - float(hit[0]) < 21600 and hit[1]:
        return hit[1]
    try:
        exp = _mcx_fetch_expiry(code)
    except Exception:
        exp = None
    if exp:
        with _COMMODITY_LOCK:
            COMMODITY_STATE["expiries"][code] = (now, exp)
        return exp
    return hit[1] if hit else None


def _mcx_fetch_quote(cfg):
    code = cfg["mcx"]
    exp = _mcx_expiry_for(code)
    if not exp:
        return None
    url = (MCX_PRICE_BASE + "/pricefeed/mcx/commodityfutures/" + urllib.parse.quote(code)
           + "?expiry=" + urllib.parse.quote(exp))
    try:
        j = _mcx_get_json(url, timeout=8)
    except Exception:
        j = None
    d = j.get("data") if isinstance(j, dict) else None
    if (not isinstance(d, dict)) or d.get("lastPrice") in (None, ""):
        # Contract may have rolled — refresh the expiry list once.
        exp2 = _mcx_expiry_for(code, force=True)
        if not exp2 or exp2 == exp:
            return None
        url = (MCX_PRICE_BASE + "/pricefeed/mcx/commodityfutures/" + urllib.parse.quote(code)
               + "?expiry=" + urllib.parse.quote(exp2))
        try:
            j = _mcx_get_json(url, timeout=8)
        except Exception:
            return None
        d = j.get("data") if isinstance(j, dict) else None
        if (not isinstance(d, dict)) or d.get("lastPrice") in (None, ""):
            return None
    d = dict(d)
    d["_expiry"] = d.get("EXPIRY") or exp
    return d


def _mcx_fetch_quotes():
    fetched = {}
    with _futures.ThreadPoolExecutor(max_workers=min(8, len(COMMODITY_SYMBOLS))) as ex:
        futs = {ex.submit(_mcx_fetch_quote, c): c for c in COMMODITY_SYMBOLS}
        for f in _futures.as_completed(futs):
            cfg = futs[f]
            try:
                d = f.result()
                if d:
                    fetched[cfg["mcx"]] = d
            except Exception:
                pass
    return fetched


def _mcx_fetch_history(cfg, expiry):
    symbol = "%s_%s_mcx" % (cfg["mcx"], expiry)
    now = int(_time.time())
    frm = now - 365 * 86400
    url = (MCX_PRICE_BASE + "/techCharts/commodity/history?symbol=" + urllib.parse.quote(symbol)
           + "&resolution=1D&from=%d&to=%d&countback=365&currencyCode=INR" % (frm, now))
    j = _mcx_get_json(url, timeout=10)
    ts = j.get("t") or []
    cs = j.get("c") or []
    pairs = [(int(t), float(cl)) for t, cl in zip(ts, cs) if cl is not None]
    if not pairs:
        return None
    last_ts, last_px = pairs[-1]
    cutoff = last_ts - 30 * 86400
    base30 = None
    for t, cl in pairs:
        if t >= cutoff:
            base30 = cl
            break
    p30 = round((last_px - base30) / base30 * 100.0, 2) if base30 else None
    base1y = pairs[0][1]
    p1y = round((last_px - base1y) / base1y * 100.0, 2) if base1y else None
    return {"per_change_30d": p30, "per_change_365d": p1y}


def _mcx_fetch_histories(quotes):
    fetched = {}
    jobs = []
    for cfg in COMMODITY_SYMBOLS:
        q = quotes.get(cfg["mcx"]) or {}
        exp = str(q.get("_expiry") or q.get("EXPIRY") or "")
        if not exp:
            exp = _mcx_expiry_for(cfg["mcx"]) or ""
        if exp:
            jobs.append((cfg, exp))
    if not jobs:
        return fetched
    with _futures.ThreadPoolExecutor(max_workers=min(6, len(jobs))) as ex:
        futs = {ex.submit(_mcx_fetch_history, cfg, exp): cfg for cfg, exp in jobs}
        for f in _futures.as_completed(futs):
            cfg = futs[f]
            try:
                r = f.result()
                if r:
                    fetched[cfg["mcx"]] = r
            except Exception:
                pass
    return fetched


def _commodity_worker_loop():
    _time.sleep(0.25)
    while True:
        is_open = commodity_market_open_now()
        try:
            fetched = _mcx_fetch_quotes()
            now = _time.time()
            qsnap = {}
            with _COMMODITY_LOCK:
                if fetched:
                    qmap = dict(COMMODITY_STATE["quotes"])
                    qmap.update(fetched)
                    COMMODITY_STATE["quotes"] = qmap
                    COMMODITY_STATE["at"] = now
                    COMMODITY_STATE["updated_at"] = ist_now().strftime("%H:%M:%S")
                    COMMODITY_STATE["last_error"] = None
                    COMMODITY_STATE["cycles"] = int(COMMODITY_STATE.get("cycles") or 0) + 1
                else:
                    COMMODITY_STATE["last_error"] = "MCX price feed returned no quotes"
                need_hist = (not COMMODITY_STATE.get("history")) or (now - float(COMMODITY_STATE.get("history_at") or 0) > COMMODITY_HISTORY_TTL)
                qsnap = {k: dict(v) for k, v in COMMODITY_STATE["quotes"].items() if isinstance(v, dict)}
            if need_hist:
                hist = _mcx_fetch_histories(qsnap)
                if hist:
                    with _COMMODITY_LOCK:
                        hmap = dict(COMMODITY_STATE["history"])
                        hmap.update(hist)
                        COMMODITY_STATE["history"] = hmap
                        COMMODITY_STATE["history_at"] = now
        except Exception as e:
            with _COMMODITY_LOCK:
                COMMODITY_STATE["last_error"] = "%s: %s" % (type(e).__name__, e)
        _time.sleep(COMMODITY_QUOTE_INTERVAL if is_open else 15.0)


def build_commodity_market_payload():
    now = _time.time()
    with _COMMODITY_LOCK:
        quotes = {k: dict(v) for k, v in COMMODITY_STATE["quotes"].items() if isinstance(v, dict)}
        history = dict(COMMODITY_STATE["history"])
        at = float(COMMODITY_STATE.get("at") or 0)
        updated_at = str(COMMODITY_STATE.get("updated_at") or "")
        last_error = COMMODITY_STATE.get("last_error")
    if not quotes:
        try:
            fetched = _mcx_fetch_quotes()
            if fetched:
                now2 = _time.time()
                with _COMMODITY_LOCK:
                    qmap = dict(COMMODITY_STATE["quotes"])
                    qmap.update(fetched)
                    COMMODITY_STATE["quotes"] = qmap
                    COMMODITY_STATE["at"] = now2
                    COMMODITY_STATE["updated_at"] = ist_now().strftime("%H:%M:%S")
                    COMMODITY_STATE["cycles"] = int(COMMODITY_STATE.get("cycles") or 0) + 1
                    COMMODITY_STATE["last_error"] = None
                    quotes = {k: dict(v) for k, v in qmap.items()}
                    at = now2
                    updated_at = COMMODITY_STATE["updated_at"]
        except Exception as e:
            last_error = "%s: %s" % (type(e).__name__, e)
    live_any = bool(quotes)
    items = []
    adv = dec = unch = 0
    max_tick = 0
    max_upd = ""
    for c in COMMODITY_SYMBOLS:
        q = quotes.get(c["mcx"]) or {}
        price_raw = _num_or_none(q.get("lastPrice"))
        row_live = price_raw is not None
        price = round(price_raw, 2) if row_live else round(float(c["base"]), 2)
        prev_raw = _num_or_none(q.get("prevClose"))
        prev = round(prev_raw, 2) if prev_raw not in (None, 0) else round(float(c.get("prev") or price), 2)
        change_raw = _num_or_none(q.get("change"))
        change = round(change_raw, 2) if change_raw is not None else round(price - prev, 2)
        pct_raw = _num_or_none(q.get("perChange"))
        pct = round(pct_raw, 2) if pct_raw is not None else (round(change / prev * 100.0, 2) if prev else 0.0)
        if pct > 0:
            adv += 1
        elif pct < 0:
            dec += 1
        else:
            unch += 1
        hs = history.get(c["mcx"]) or {}
        tick = int(_num_or_none(q.get("lastupdEpoch")) or 0)
        if tick > max_tick:
            max_tick = tick
        if str(q.get("lastupdTime") or "") > max_upd:
            max_upd = str(q.get("lastupdTime") or "")
        exp = str(q.get("_expiry") or q.get("EXPIRY") or "")
        month = str(q.get("contractMonth") or "").strip()
        contract_bits = []
        if month:
            contract_bits.append(month)
        if exp:
            contract_bits.append("Exp " + exp)
        contract = " · ".join(contract_bits) if contract_bits else c["mcx"]
        o = _num_or_none(q.get("openPrice"))
        h = _num_or_none(q.get("highPrice"))
        l = _num_or_none(q.get("lowPrice"))
        items.append({
            "symbol": c["symbol"], "short": c["short"], "index_symbol": "MCX · " + c["mcx"],
            "mcx_symbol": c["mcx"], "category": c["category"], "exchange": "MCX", "unit": c["unit"],
            "decimals": 2, "contract": contract, "expiry": exp, "contract_month": month,
            "price": price, "change": change, "change_pct": pct,
            "open": round(o, 2) if o is not None else None,
            "high": round(h, 2) if h is not None else None,
            "low": round(l, 2) if l is not None else None,
            "prev_close": prev,
            "per_change_30d": hs.get("per_change_30d"),
            "per_change_365d": hs.get("per_change_365d"),
            "open_interest": _num_or_none(q.get("openInt")),
            "volume": _num_or_none(q.get("tradedVol")),
            "tick_time": tick, "last_upd": str(q.get("lastupdTime") or ""), "live": row_live,
        })
    ts = ist_now().strftime("%d-%b-%Y %H:%M:%S")
    if max_tick:
        try:
            ts = (datetime.utcfromtimestamp(max_tick / 1000.0) + timedelta(hours=5, minutes=30)).strftime("%d-%b-%Y %H:%M:%S")
        except Exception:
            pass
    market_open = commodity_market_open_now()
    stale = bool(at and (now - at > 45))
    payload = {
        "Status": True, "status": True, "source": "MCX" if live_any else "SIMULATED",
        "live": bool(live_any and not stale), "timestamp": ts,
        "advances": adv, "declines": dec, "unchanged": unch,
        "fetched_at": datetime.fromtimestamp(at).strftime("%Y-%m-%d %H:%M:%S") if at else "",
        "age_seconds": round(now - at, 1) if at else None,
        "all_count": len(items),
        "market_state": [{"market": "MCX India", "marketStatus": "Open" if market_open else "Closed"}],
        "indices": items,
        "fast_feed": {"active": sum(1 for x in items if x.get("live")), "symbols": len(COMMODITY_SYMBOLS),
                      "updated_at": updated_at, "tick_ms": int(COMMODITY_QUOTE_INTERVAL * 1000),
                      "source": "Moneycontrol price API — MCX India futures"},
        "market_open": market_open, "ist_time": ist_now().strftime("%Y-%m-%d %H:%M:%S"),
    }
    if not live_any:
        payload["stale"] = True
        payload["message"] = "Live MCX commodity feed unavailable — showing fallback prices" + ((" (" + str(last_error) + ")") if last_error else "")
    elif stale:
        payload["stale"] = True
        payload["message"] = "Showing last cached MCX prices (" + (str(last_error) if last_error else "refresh pending") + ")"
    return payload


# ============================================================================
# Increnzo-style Signal Copy & Rule Strategy engine (ported as-is)
#  - inc_* tables persist strategies, services, allocations, signals, tranches,
#    order intents and rule strategies.
#  - Signal Copy: desk LE/SE/LX/SX signals are matched to active client
#    allocations; FIFO tranche entries/exits create paper order intents and
#    closed trades in the normal Trade History.
#  - Rule Builder: condition strategies (EMA/SMA/RSI/ATR + OHLCV, comparators,
#    AND/OR) evaluate live candles, target/SL/TSL and time limits, and emit
#    LE/SE/LX/SX signals into the same engine.
# ============================================================================
_INC_TIMEFRAME_SECS = {"1M": 60, "1m": 60, "3M": 180, "5M": 300, "15M": 900, "30M": 1800, "1H": 3600, "1D": 86400,
                       "1MIN": 60, "5MIN": 300, "15MIN": 900, "30MIN": 1800, "60MIN": 3600, "D": 86400, "DAY": 86400}
_INC_LOT_FALLBACK = {"NIFTY": 65, "BANKNIFTY": 30, "FINNIFTY": 60, "MIDCPNIFTY": 120, "SENSEX": 20, "BANKEX": 30}


def _inc_segment_compatible(a, b):
    a = str(a or "").strip().upper()
    b = str(b or "").strip().upper()
    if not a or not b or a == b:
        return True
    opt = {"O", "OPTION", "NSE_OPTION", "BSE_OPTION", "MCX_OPTION"}
    fut = {"F", "FUT", "FUTURE", "NSE_FUTURE", "BSE_FUTURE", "MCX_FUTURE"}
    if a in opt and b in opt:
        return True
    if a in fut and b in fut:
        return True
    return False


def _inc_seed_data(conn=None):
    own = conn is None
    if own:
        conn = db()
    now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
    tiers = [
        ("INDEX PLUS", "BASIC SERVICES FOR NIFTY AND BANKNIFTY MAX 2 LOT .", 2),
        ("INDEX PRIME", "PRIMIUM SERVICES FOR MODERATE-RISK CLIENTS NIFTY BANKNIFTY AND SENSEX MAXIMUM CAPICITY 5 LOT", 5),
        ("INDEX ELITE", "HNI SERVICES FOR HIGH-RISK CLIENTS NIFTY BANKNIFTY FIN NIFTY AND SENSEX MAXIMUM CAPICITY 10 LOT .", 10),
    ]
    for name, desc, max_lots in tiers:
        if not conn.execute("SELECT id FROM inc_strategies WHERE name=?", (name,)).fetchone():
            conn.execute("INSERT INTO inc_strategies (name,segment,description,max_lots,active,created_at) VALUES (?,?,?,?,?,?)",
                         (name, "O", desc, max_lots, 1, now_s))
    services = [
        ("NIFTY", "58335", "NFO", 65), ("BANKNIFTY", "35003", "NFO", 30), ("FINNIFTY", "35004", "NFO", 60),
        ("MIDCPNIFTY", "35005", "NFO", 120), ("SENSEX", "BFO", "BFO", 20), ("BANKEX", "BFO", "BFO", 30),
        ("CRUDEOIL", "MCX", "MCX", 100), ("GOLD", "MCX", "MCX", 100), ("SILVER", "MCX", "MCX", 30),
        ("NATURALGAS", "MCX", "MCX", 1250), ("COPPER", "MCX", "MCX", 2500), ("ZINC", "MCX", "MCX", 5000),
    ]
    for nm, tok, exch, lots in services:
        if not conn.execute("SELECT id FROM inc_services WHERE name=?", (nm,)).fetchone():
            conn.execute("INSERT INTO inc_services (name,instrument_token,exch_seg,lotsize,segment,active,created_at) VALUES (?,?,?,?,?,?,?)",
                         (nm, tok, exch, lots, "O", 1, now_s))
    if _inc is not None:
        if not conn.execute("SELECT id FROM inc_rule_strategies WHERE name=?", ("EMA-20 + RSI Momentum",)).fetchone():
            items = [
                {"start_bracket": [], "first_element": {"source": "close", "offset": "0"}, "comparators": ">",
                 "second_element": {"source": "ema20", "offset": "0"}, "and_or_operator": "and", "end_bracket": []},
                {"start_bracket": [], "first_element": {"source": "rsi14", "offset": "0"}, "comparators": ">",
                 "second_element": {"source": "number", "offset": "52"}, "and_or_operator": "", "end_bracket": []},
            ]
            condition = _inc.build_condition_text([_inc.ConditionItem.from_dict(x) for x in items], "data.", False)
            conn.execute("""INSERT INTO inc_rule_strategies
                (name,strategy_name,symbol,exchange,timeframe,side,condition,condition_array,indicator,price_source,period,
                 inside_indicator,buffer_value,offset,target,stoploss,tsl,entry_time,exit_time,notrade_time,number_of_trade,
                 max_profit,max_loss,active,state_json,created_by,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                         ("EMA-20 + RSI Momentum", "INDEX PLUS", "NIFTY", "NFO", "5M", "BUY", condition,
                          json.dumps(items), "EMA", "close", "20", "EMA", "2", "0", 24, 12, 8, "09:15", "15:15", "14:45",
                          3, 800, 400, 0, "{}", "system", now_s, now_s))
    try:
        _sync_increnzo_scripts(conn)
    except Exception:
        pass
    if own:
        conn.commit()
        conn.close()


INCRENZO_FAMILY = "Increnzo_Strategy"


def _sync_increnzo_scripts(conn):
    """Mirror Increnzo rule strategies into the scripts table so they appear in
    Strategy Today / Strategy Win Rate under the Increnzo_Strategy family and can
    be allotted to clients from Add / Edit Client."""
    now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
    rules = conn.execute("SELECT * FROM inc_rule_strategies ORDER BY id").fetchall()
    keep_ids = []
    for rule in rules:
        rid = rule["id"]
        cfg = {
            "strategy": rule["name"],
            "strategy_tag": rule["strategy_name"] or "",
            "symbol": rule["symbol"] or "NIFTY",
            "exchange": rule["exchange"] or "NFO",
            "timeframe": rule["timeframe"] or "5M",
            "side": rule["side"] or "BUY",
            "target": rule["target"],
            "sl": rule["stoploss"],
            "tsl": rule["tsl"],
            "entry_time": rule["entry_time"] or "",
            "exit_time": rule["exit_time"] or "",
            "notrade_time": rule["notrade_time"] or "",
            "trade_count": rule["number_of_trade"],
            "max_profit": rule["max_profit"],
            "max_loss": rule["max_loss"],
            "increnzo_rule_id": rid,
            "rule_name": rule["name"],
        }
        existing = conn.execute("SELECT id FROM scripts WHERE inc_rule_id=?", (rid,)).fetchone()
        if not existing:
            existing = conn.execute(
                "SELECT id FROM scripts WHERE main_strategy=? AND strategy=? AND owner='Increnzo'",
                (INCRENZO_FAMILY, rule["name"])).fetchone()
        active = 1 if int(rule["active"] or 0) else 0
        status_txt = "Running" if active else "Paused"
        if existing:
            sid = existing["id"]
            conn.execute("""UPDATE scripts SET inc_rule_id=?, main_strategy=?, strategy=?, symbol=?, exchange=?,
                            config=?, trading=?, task_status=?, task_time=?, owner=? WHERE id=?""",
                         (rid, INCRENZO_FAMILY, rule["name"], rule["symbol"] or "NIFTY", rule["exchange"] or "NFO",
                          json.dumps(cfg), active, status_txt, now_s, "Increnzo", sid))
            keep_ids.append(sid)
        else:
            cur = conn.execute("""INSERT INTO scripts (group_id,main_strategy,strategy,symbol,exchange,config,trading,
                                  task_status,task_time,owner,created_at,inc_rule_id)
                                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                               (None, INCRENZO_FAMILY, rule["name"], rule["symbol"] or "NIFTY", rule["exchange"] or "NFO",
                                json.dumps(cfg), active, status_txt, now_s, "Increnzo", now_s, rid))
            keep_ids.append(cur.lastrowid)
    stale = conn.execute("SELECT id FROM scripts WHERE inc_rule_id IS NOT NULL").fetchall()
    for s in stale:
        if s["id"] not in keep_ids:
            conn.execute("DELETE FROM client_scripts WHERE script_id=?", (s["id"],))
            conn.execute("DELETE FROM scripts WHERE id=?", (s["id"],))
    return keep_ids


def _sync_master_research_products(conn):
    """Idempotently add the four Master Research product names to an existing DB.

    - Adds strategy tags used by filters/allotment.
    - Adds one bot group per product under the existing Option Strategy family.
    - Adds one active, Mock Trade NFO/BFO script per supported symbol.
    - On the first versioned rollout, allots those scripts to existing active clients.
    Existing scripts are never overwritten or re-enabled on later restarts, so an
    admin's pause/edit decisions remain intact.
    """
    now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
    script_ids = []
    for product in MASTER_RESEARCH_PRODUCTS:
        name = product["name"]
        if not conn.execute("SELECT 1 FROM strategy_tags WHERE lower(name)=lower(?)", (name,)).fetchone():
            conn.execute("INSERT INTO strategy_tags (name, created_by, created_at) VALUES (?,?,?)",
                         (name, "admin", now_s))

        group = conn.execute("SELECT id FROM groups WHERE lower(group_name)=lower(?)", (name,)).fetchone()
        group_message = product["description"] + " — Master Research product name; local paper-trading adaptation."
        if group:
            gid = group["id"]
        else:
            cur = conn.execute(
                """INSERT INTO groups
                   (group_name,strategy_type,fund_requirement,risk,time_origin,product_type,message,created_by,created_at)
                   VALUES (?,?,?,?,?,?,?,?,?)""",
                (name, "Option Strategy", "0", "10", "Weekly", "Intraday", group_message, "admin", now_s),
            )
            gid = cur.lastrowid

        for symbol in product["symbols"]:
            exists = conn.execute(
                """SELECT id FROM scripts
                   WHERE group_id=? AND strategy=? AND upper(symbol)=?""",
                (gid, name, symbol.upper()),
            ).fetchone()
            if exists:
                script_ids.append(exists["id"])
                continue
            exchange = "BFO" if symbol.upper() in ("SENSEX", "BANKEX") else "NFO"
            cfg = {
                "username": "admin",
                "strategy": name,
                "strategy_tag": name,
                "symbol": symbol.upper(),
                "exchange": exchange,
                "instrument": "OPTIDX",
                "instrument_type": "OPTIDX",
                "trade_type": "BUY",
                "ts_type": "Point",
                "qty": 1,
                "lot": TRADE_LOT_SIZES.get(symbol.upper(), 1),
                "target": 20,
                "sl": 10,
                "trade_count": 1,
                "max_profit": 0,
                "max_loss": 0,
                "momentum_threshold_points": 0.0,
                "entry_time": "09:15:00",
                "exit_time": "15:15:00",
                "exit_day": "Intraday",
                "trade_execution": "Mock Trade",
                "working_days": list(WEEKDAYS),
                "product_type": "Intraday",
                "group": name,
                "master_research_product": name,
                "strategy_mode": "local_option_momentum",
            }
            cur = conn.execute(
                """INSERT INTO scripts
                   (group_id,main_strategy,strategy,symbol,exchange,config,trading,
                    task_status,task_time,owner,created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (gid, "Option Strategy", name, symbol.upper(), exchange, json.dumps(cfg),
                 1, "Running", now_s, name, now_s),
            )
            script_ids.append(cur.lastrowid)

    version_row = conn.execute(
        "SELECT value FROM settings WHERE key='master_research_products_version'"
    ).fetchone()
    try:
        version = int(version_row["value"]) if version_row else 0
    except Exception:
        version = 0
    if version < MASTER_RESEARCH_PRODUCT_VERSION and script_ids:
        users = conn.execute(
            "SELECT id FROM users WHERE role='user' AND (service_end IS NULL OR service_end>=?)",
            (TODAY,),
        ).fetchall()
        for u in users:
            for sid in script_ids:
                if not conn.execute(
                    "SELECT 1 FROM client_scripts WHERE user_id=? AND script_id=?",
                    (u["id"], sid),
                ).fetchone():
                    conn.execute(
                        "INSERT INTO client_scripts (user_id,script_id,active,allotted_at) VALUES (?,?,?,?)",
                        (u["id"], sid, 1, now_s),
                    )
        conn.execute(
            "INSERT OR REPLACE INTO settings (key,value) VALUES ('master_research_products_version',?)",
            (str(MASTER_RESEARCH_PRODUCT_VERSION),),
        )
    return script_ids


def _inc_service_lotsize(conn, service_name, fallback=1):
    r = conn.execute("SELECT lotsize FROM inc_services WHERE upper(name)=upper(?)", (str(service_name or ""),)).fetchone()
    try:
        if r and int(r["lotsize"] or 0) > 0:
            return int(r["lotsize"])
    except Exception:
        pass
    return int(fallback or 1)


def _inc_infer_segment(symbol, exchange, seg_hint=""):
    s = str(seg_hint or "").strip()
    if s:
        return s
    sym = str(symbol or "").upper()
    if sym in ("SENSEX", "BANKEX"):
        return "BSE_Option"
    if _mcx_code(sym):
        return "MCX_Option"
    return "NSE_Option"


def _inc_default_lot_size(symbol):
    sym = str(symbol or "").upper()
    code = _mcx_code(sym)
    if code:
        return int(TRADE_LOT_SIZES.get(code, 1) or 1)
    return int(_INC_LOT_FALLBACK.get(sym, TRADE_LOT_SIZES.get(sym, 1)) or 1)


def _inc_classify_exit_status(exit_status, side, entry_price, exit_price, target=0.0, stop_loss=0.0):
    s = str(exit_status or "").strip().upper()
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


def _inc_result(conn, signal, username, strategy, trade_symbol, sig_type, action, qty=0, lots=0, price=0.0,
                order_type="", product_type="", reason="", status="PAPER", now_s=""):
    conn.execute("""INSERT INTO inc_signal_results
        (signal_uid,signal_id,username,strategy,trade_symbol,signal_type,action,qty,lots,price,order_type,product_type,
         reason,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                 (signal["sig_uid"], signal["id"], username, strategy, trade_symbol, sig_type, action, int(qty or 0),
                  int(lots or 0), float(price or 0), order_type, product_type, reason, status, now_s))


def inc_process_signal(conn, signal_id):
    """Process one inc_signals row through the same allocation/FIFO logic as IncrenzoStrategyEngine."""
    sig = conn.execute("SELECT * FROM inc_signals WHERE id=?", (signal_id,)).fetchone()
    if not sig:
        return []
    sig = dict(sig)
    if int(sig.get("processed") or 0):
        return []
    now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
    sig_type = str(sig.get("type") or "").upper()
    info = {"LE": ("BUY", "ENTRY", "LONG"), "SE": ("SELL", "ENTRY", "SHORT"),
            "LX": ("SELL", "EXIT", "LONG"), "SX": ("BUY", "EXIT", "SHORT")}.get(sig_type)
    if not info:
        _inc_result(conn, sig, "", sig.get("strategy") or "", sig.get("trade_symbol") or "", sig_type, "", reason="unknown signal type", status="REJECTED", now_s=now_s)
        conn.execute("UPDATE inc_signals SET processed=1 WHERE id=?", (signal_id,))
        return []
    action, leg, side = info
    sig_symbol = str(sig.get("symbol") or "").upper()
    sig_strategy = str(sig.get("strategy") or "")
    price = float(sig.get("price") or 0)
    total_results = []
    allocs = conn.execute("""SELECT a.*, s.lotsize AS svc_lotsize, s.exch_seg AS svc_exchange, s.segment AS svc_segment
                             FROM inc_allocations a LEFT JOIN inc_services s ON upper(s.name)=upper(a.service_name)
                             WHERE a.active_status='1'""").fetchall()
    matched = []
    for a in allocs:
        a = dict(a)
        if sig_symbol and str(a.get("service_name") or "").upper() != sig_symbol:
            continue
        try:
            names = json.loads(a.get("strategy_names") or "[]")
        except Exception:
            names = []
        if sig_strategy and names and sig_strategy not in names:
            continue
        if not _inc_segment_compatible(sig.get("segment") or "O", a.get("segment") or "O"):
            continue
        matched.append(a)
    # ADMIN runs ALL strategies: every signal (rule + desk, any symbol/strategy) is punched
    # for the primary admin account. Clients above only receive signals allowed by their
    # active inc_allocations (allotted strategies). Exit signals only punch for admin when
    # admin actually holds an open tranche to close.
    try:
        _adm_uname = _primary_admin_username(conn)
    except Exception:
        _adm_uname = ""
    if _adm_uname and not any(str(a.get("username") or "").lower() == _adm_uname.lower() for a in matched):
        _adm_trade_symbol = sig.get("trade_symbol") or (sig_symbol + (("-" + str(sig.get("strike"))) if sig.get("strike") else ""))
        _adm_ok = True
        if leg != "ENTRY":
            _adm_ok = bool(conn.execute(
                """SELECT id FROM inc_tranches WHERE lower(username)=lower(?) AND strategy=? AND trade_symbol=?
                   AND side=? AND qty_remaining>0 LIMIT 1""",
                (_adm_uname, sig_strategy, _adm_trade_symbol, side)).fetchone())
        if _adm_ok:
            matched.append({
                "id": None, "username": _adm_uname, "service_name": sig_symbol,
                "strategy_names": json.dumps([sig_strategy]) if sig_strategy else "[]",
                "lot_size": 1, "order_type": "1", "product_type": "2", "active_status": "1",
                "group_qty": 0, "segment": sig.get("segment") or "O",
                "svc_lotsize": _inc_service_lotsize(conn, sig_symbol, sig.get("lot_size") or _inc_default_lot_size(sig_symbol)),
                "svc_exchange": sig.get("exchange") or "NFO", "svc_segment": sig.get("segment") or "O",
            })
    if not matched:
        _inc_result(conn, sig, "", sig_strategy, sig.get("trade_symbol") or sig_symbol, sig_type, action, price=price,
                    reason="no active allocation matched", status="REJECTED", now_s=now_s)
    for a in matched:
        username = a.get("username") or ""
        lotsize = int(a.get("svc_lotsize") or _inc_service_lotsize(conn, sig_symbol) or sig.get("lot_size") or 1)
        alloc_lots = max(1, int(a.get("lot_size") or 1))
        group_qty = int(a.get("group_qty") or 0)
        qty_pct = float(sig.get("qty_percent") if sig.get("qty_percent") not in (None, "") else 100.0)
        sig_lots_default = int(sig.get("lot_size") or 0) or lotsize
        trade_symbol = sig.get("trade_symbol") or (sig_symbol + (("-" + str(sig.get("strike"))) if sig.get("strike") else ""))
        if leg == "ENTRY":
            lots = max(1, int(round(alloc_lots * qty_pct / 100.0)))
            lots = min(lots, alloc_lots)
            qty = lots * lotsize
            if group_qty > 0:
                qty = min(qty, group_qty)
            if qty <= 0:
                _inc_result(conn, sig, username, sig_strategy, trade_symbol, sig_type, action, reason="computed quantity is zero", status="REJECTED", now_s=now_s)
                continue
            conn.execute("""INSERT INTO inc_tranches
                (username,strategy,trade_symbol,symbol,side,qty,qty_remaining,price,entry_time,signal_id,signal_type,
                 target,stop_loss,tsl,lotsize,lots,status,created_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                         (username, sig_strategy, trade_symbol, sig_symbol, side, qty, qty, price, sig.get("created_at") or now_s,
                          sig.get("sig_uid") or "", sig_type, float(sig.get("target") or 0), float(sig.get("stop_loss") or 0),
                          float(sig.get("tsl") or 0), lotsize, lots, "OPEN", now_s))
            _inc_result(conn, sig, username, sig_strategy, trade_symbol, sig_type, action, qty, lots, price,
                        "MARKET" if str(a.get("order_type")) == "1" else "LIMIT",
                        {"1": "CNC", "2": "MIS", "3": "BO", "4": "CO"}.get(str(a.get("product_type")), str(a.get("product_type") or "MIS")),
                        "ENTRY %s %s" % (sig_strategy, trade_symbol), "PAPER", now_s)
            total_results.append({"username": username, "action": action, "leg": "ENTRY", "qty": qty, "lots": lots,
                                  "trade_symbol": trade_symbol, "price": price, "strategy": sig_strategy})
        else:
            tr = conn.execute("""SELECT * FROM inc_tranches WHERE username=? AND strategy=? AND trade_symbol=? AND side=?
                                 AND qty_remaining>0 ORDER BY id LIMIT 1""",
                              (username, sig_strategy, trade_symbol, side)).fetchone()
            if not tr:
                _inc_result(conn, sig, username, sig_strategy, trade_symbol, sig_type, action, price=price,
                            reason="no open %s position to exit" % side, status="REJECTED", now_s=now_s)
                continue
            tr = dict(tr)
            tr_lotsize = int(tr.get("lotsize") or lotsize) or 1
            rem = int(tr.get("qty_remaining") or 0)
            pct = max(0.0, min(100.0, qty_pct)) or 100.0
            if pct >= 100.0:
                close_qty = rem
            else:
                t_lots = max(1, int(math.ceil(max(1, int(tr.get("lots") or 1)) * pct / 100.0)))
                close_qty = min(rem, t_lots * tr_lotsize)
            close_qty = max(1, int(close_qty))
            entry_px = float(tr.get("price") or 0)
            pts = (price - entry_px) if side == "LONG" else (entry_px - price)
            pnl = round(pts * close_qty, 2)
            status_txt = _inc_classify_exit_status(sig.get("exit_status") or "", side, entry_px, price,
                                                   float(tr.get("target") or 0), float(tr.get("stop_loss") or 0))
            new_rem = rem - close_qty
            if new_rem <= 0:
                conn.execute("""UPDATE inc_tranches SET qty_remaining=0, status='CLOSED', exit_price=?, exit_time=?,
                                exit_status=?, pnl_points=?, pnl=? WHERE id=?""",
                             (price, now_s, status_txt, round(pts, 4), pnl, tr["id"]))
            else:
                conn.execute("UPDATE inc_tranches SET qty_remaining=? WHERE id=?", (new_rem, tr["id"]))
            closed_lots = max(1, int(round(close_qty / tr_lotsize))) if tr_lotsize else max(1, close_qty)
            seg = str(sig.get("segment") or "")
            if not seg or seg == "O":
                seg = _inc_infer_segment(sig_symbol, sig.get("exchange") or "NFO", "")
            is_rule_sig = str(sig.get("source") or "") == "Rule"
            trade_family = INCRENZO_FAMILY if is_rule_sig else "Signal Copy"
            trade_strategy = str(sig.get("rule_name") or sig_strategy) if is_rule_sig else sig_strategy
            trade_group = "Increnzo" if is_rule_sig else "Signal Copy"
            conn.execute("""INSERT INTO trades (username,strategy_family,strategy_name,symbol,token,exchange,trade_type,
                entry_time,entry_price,exit_time,exit_price,quantity,pnl,target,sl,exit_reason,execution_mode,group_name,
                created_at,is_test,contract_symbol,lots,lot_size,segment,index_name,data_source,strategy_tag,entry_spot,signal_id)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                         (username, trade_family, trade_strategy, sig_symbol, str(sig.get("token") or ""),
                          str(sig.get("exchange") or ("MCX" if _mcx_code(sig_symbol) else "NFO")),
                          "BUY" if side == "LONG" else "SELL", tr.get("entry_time") or now_s, entry_px, now_s, price,
                          float(close_qty), pnl, float(tr.get("target") or 0), float(tr.get("stop_loss") or 0), status_txt,
                          "Mock Trade", trade_group, now_s, 0, trade_symbol, float(close_qty), float(tr_lotsize), seg,
                          sig_symbol, "Signal Copy", trade_strategy, entry_px, sig.get("id")))
            _inc_result(conn, sig, username, sig_strategy, trade_symbol, sig_type, action, close_qty, closed_lots, price,
                        "MARKET" if str(a.get("order_type")) == "1" else "LIMIT",
                        {"1": "CNC", "2": "MIS", "3": "BO", "4": "CO"}.get(str(a.get("product_type")), str(a.get("product_type") or "MIS")),
                        "EXIT %s %s -> %s" % (sig_strategy, trade_symbol, status_txt), "PAPER", now_s)
            total_results.append({"username": username, "action": action, "leg": "EXIT", "qty": close_qty,
                                  "lots": closed_lots, "trade_symbol": trade_symbol, "price": price, "strategy": sig_strategy,
                                  "exit_status": status_txt, "pnl": pnl})
    conn.execute("UPDATE inc_signals SET processed=1 WHERE id=?", (signal_id,))
    return total_results


def _inc_parse_signal_payload(body, username="admin"):
    strategy = str(body.get("strategy") or body.get("Strategy") or "").strip()
    symbol = str(body.get("symbol") or body.get("Symbol") or "").strip().upper()
    sig_type = str(body.get("type") or body.get("Type") or "").strip().upper()
    if sig_type not in ("LE", "SE", "LX", "SX"):
        return None, "type must be LE, SE, LX or SX"
    if not strategy:
        return None, "strategy is required"
    if not symbol:
        return None, "symbol is required"
    price = _to_float_inc(body.get("price"))
    if price is None or price <= 0:
        return None, "price must be greater than 0"
    exchange = str(body.get("exchange") or ("BFO" if symbol in ("SENSEX", "BANKEX") else ("MCX" if _mcx_code(symbol) else "NFO"))).upper()
    option_type = str(body.get("option_type") or body.get("optionType") or "").upper()
    strike = str(body.get("strike") or "").strip()
    expiry = str(body.get("expiry") or "").strip()
    trade_symbol = str(body.get("trade_symbol") or body.get("tradeSymbol") or "").strip()
    if not trade_symbol:
        if option_type and strike:
            trade_symbol = "%s%s%s" % (symbol, expiry.replace("-", "").replace("20", "", 1) if expiry else "", strike)
        else:
            trade_symbol = symbol
    seg = str(body.get("segment") or "").strip() or "O"
    lot_size = int(_to_float_inc(body.get("lot_size")) or _inc_default_lot_size(symbol))
    now = ist_now()
    now_s = now.strftime("%Y-%m-%d %H:%M:%S")
    epoch = int(now.timestamp())
    uid = "sig-%s-%s" % (epoch, secrets.token_hex(3))
    return {
        "sig_uid": uid, "strategy": strategy, "symbol": symbol, "trade_symbol": trade_symbol, "type": sig_type,
        "price": price, "mt4_price": float(_to_float_inc(body.get("mt4_price")) or price),
        "qty_percent": float(_to_float_inc(body.get("qty_percent")) or 100.0), "exchange": exchange,
        "option_type": option_type, "strike": strike, "expiry": expiry, "segment": seg,
        "token": str(body.get("token") or ""), "lot_size": lot_size,
        "exit_status": str(body.get("exit_status") or "-"), "target": float(_to_float_inc(body.get("target")) or 0),
        "stop_loss": float(_to_float_inc(body.get("stop_loss") if body.get("stop_loss") is not None else body.get("sl")) or 0),
        "tsl": float(_to_float_inc(body.get("tsl")) or 0), "price_type": str(body.get("price_type") or "Manual"),
        "username": username, "created_at": now_s, "dt_epoch": epoch, "source": str(body.get("source") or "Desk"),
        "rule_name": str(body.get("rule_name") or ""), "note": str(body.get("note") or ""),
    }, None


def _to_float_inc(v, default=None):
    try:
        if v is None or v == "":
            return default
        return float(v)
    except Exception:
        return default


def _inc_signal_dict(row):
    d = dict(row)
    d["time"] = _fmt_inc_time(int(d.get("dt_epoch") or 0))
    return d


def _fmt_inc_time(epoch):
    try:
        if not epoch:
            return "-"
        return datetime.fromtimestamp(epoch, timezone.utc).astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%H:%M:%S")
    except Exception:
        return "-"


def _inc_price_for_symbol(symbol):
    try:
        px, live = _engine_spot(symbol)
        if px and px > 0:
            return float(px), bool(live)
    except Exception:
        pass
    return 0.0, False


def _inc_rule_payload_from_row(row):
    items = []
    try:
        raw = json.loads(row["condition_array"] or "[]")
        if _inc is not None:
            items = [_inc.ConditionItem.from_dict(x) for x in raw]
    except Exception:
        items = []
    cond = str(row["condition"] or "")
    if not cond and items and _inc is not None:
        cond = _inc.build_condition_text(items, "data.", False)
    if _inc is None:
        return None, cond, items
    time_cond = [{"entry": {"time": str(row["entry_time"] or "")}, "exit": {"time": str(row["exit_time"] or "")},
                  "notrade": {"time": str(row["notrade_time"] or "")}}]
    target = float(row["target"] or 0); sl = float(row["stoploss"] or 0); tsl = float(row["tsl"] or 0)
    rule = _inc.RuleStrategy(
        name=str(row["name"] or "Rule"), strategy_name=str(row["strategy_name"] or "INDEX PLUS"),
        scriptArray=[{"tradesymbol": str(row["symbol"] or "NIFTY"), "exch_seg": str(row["exchange"] or "NFO")}],
        timeframe=str(row["timeframe"] or "5M"), type=str(row["side"] or "BUY"), condition=cond,
        condition_array=items, target_stoploss={"target": str(target), "stoploss": str(sl), "tsl": str(tsl)},
        timeTradeConddition=time_cond, numberOfTrade=str(row["number_of_trade"] or ""),
        maxProfit=str(row["max_profit"] or ""), maxLoss=str(row["max_loss"] or ""),
    )
    return rule, cond, items


def _inc_rule_evaluate(conn, row, candles, emit_signals=True):
    """Replay candles through a RuleStrategyRunner; persist new rule signals and process them."""
    rule, cond, items = _inc_rule_payload_from_row(row)
    if _inc is None or rule is None or not str(rule.condition or "").strip():
        return []
    sym = str(row["symbol"] or "NIFTY").upper()
    lot_size = _inc_default_lot_size(sym)
    emitted = []
    runner = _inc.RuleStrategyRunner(rule, emit=emitted.append, symbol=sym, lot_size=lot_size,
                                     exchange=str(row["exchange"] or "NFO"), trade_symbol=sym)
    for c in candles:
        runner.on_candle(c)
    new_signals = []
    for s in emitted:
        sig_type = str(s.type_upper)
        dt_epoch = int(s.dt_int or 0)
        if not dt_epoch:
            continue
        exists = conn.execute("SELECT id FROM inc_signals WHERE rule_name=? AND dt_epoch=? AND type=?",
                              (row["name"], dt_epoch, sig_type)).fetchone()
        if exists:
            continue
        now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
        uid = "rule-%s-%s-%s" % (row["id"], sig_type, dt_epoch)
        cur = conn.execute("""INSERT OR IGNORE INTO inc_signals
            (sig_uid,strategy,symbol,trade_symbol,type,price,mt4_price,qty_percent,exchange,option_type,strike,expiry,
             segment,token,lot_size,exit_status,target,stop_loss,tsl,price_type,username,created_at,dt_epoch,source,
             rule_name,processed,note)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (uid, str(row["strategy_name"] or row["name"]), sym, sym, sig_type, float(s.price_f),
                            float(s.price_f), 100.0, str(row["exchange"] or "NFO"), "", "", "", "O", "",
                            int(lot_size), str(s.exit_status or "-"), float(s.target_f or 0),
                            float(s.stop_loss_f or 0), 0.0, "Candle Rule", str(row["created_by"] or "system"),
                            datetime.fromtimestamp(dt_epoch, timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
                            dt_epoch, "Rule", str(row["name"]), 0, str(cond)[:200]))
        if cur.lastrowid:
            new_signals.append(cur.lastrowid)
            if emit_signals:
                inc_process_signal(conn, cur.lastrowid)
    return new_signals


def _inc_build_candle_objects(rows):
    out = []
    if _inc is None:
        return out
    for r in rows:
        ts = int(r["bucket_ts"] or 0)
        try:
            t = datetime.fromtimestamp(ts, timezone(timedelta(hours=5, minutes=30))).isoformat()
        except Exception:
            t = str(ts)
        out.append(_inc.Candle(t, float(r["open"] or 0), float(r["high"] or 0), float(r["low"] or 0),
                               float(r["close"] or 0), float(r["volume"] or 0)))
    return out


def _inc_rule_worker_loop():
    _time.sleep(3.0)
    while True:
        try:
            if not (nse_market_open_now() or commodity_market_open_now()):
                _time.sleep(10.0)
                continue
            conn = db()
            try:
                _inc_seed_data(conn)
                rules = conn.execute("SELECT * FROM inc_rule_strategies WHERE active=1 ORDER BY id").fetchall()
                now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
                now_epoch = int(_time.time())
                for rrow in rules:
                    r = dict(rrow)
                    sym = str(r.get("symbol") or "NIFTY").upper()
                    px, _live = _inc_price_for_symbol(sym)
                    if not px or px <= 0:
                        continue
                    tf = _INC_TIMEFRAME_SECS.get(str(r.get("timeframe") or "5M").upper(), 300)
                    bucket = now_epoch - (now_epoch % tf)
                    row = conn.execute("SELECT * FROM inc_candles WHERE rule_id=? AND symbol=? AND timeframe=? AND bucket_ts=?",
                                       (r["id"], sym, r["timeframe"], bucket)).fetchone()
                    if not row:
                        conn.execute("""INSERT INTO inc_candles (rule_id,symbol,timeframe,bucket_ts,open,high,low,close,volume,updated_at)
                                        VALUES (?,?,?,?,?,?,?,?,?,?)""",
                                     (r["id"], sym, r["timeframe"], bucket, px, px, px, px, 1, now_s))
                    else:
                        conn.execute("""UPDATE inc_candles SET high=MAX(high,?), low=MIN(low,?), close=?, volume=volume+1, updated_at=?
                                        WHERE id=?""", (px, px, px, now_s, row["id"]))
                    # Evaluate finalized candles newer than last evaluated bucket.
                    last_eval = 0
                    try:
                        st = json.loads(r.get("state_json") or "{}")
                        last_eval = int(st.get("last_eval_ts") or 0)
                    except Exception:
                        last_eval = 0
                    new_final = conn.execute("""SELECT * FROM inc_candles WHERE rule_id=? AND bucket_ts>? AND bucket_ts<?
                                                ORDER BY bucket_ts LIMIT 1""",
                                             (r["id"], last_eval, bucket)).fetchall()
                    if new_final:
                        all_rows = conn.execute("""SELECT * FROM inc_candles WHERE rule_id=? AND bucket_ts<?
                                                   ORDER BY bucket_ts LIMIT 1500""",
                                                (r["id"], bucket)).fetchall()
                        candles = _inc_build_candle_objects(all_rows)
                        new_ids = _inc_rule_evaluate(conn, r, candles)
                        max_final = int(all_rows[-1]["bucket_ts"]) if all_rows else bucket
                        conn.execute("UPDATE inc_rule_strategies SET state_json=?, last_candle_ts=?, last_signal_at=? WHERE id=?",
                                     (json.dumps({"last_eval_ts": max_final}), str(max_final),
                                      now_s if new_ids else str(r.get("last_signal_at") or ""), r["id"]))
                    conn.commit()
            finally:
                conn.close()
        except Exception as e:
            try:
                print("[inc-rule-worker]", type(e).__name__, e, flush=True)
            except Exception:
                pass
        _time.sleep(5.0)


def inc_overview(conn, username=None):
    w = " WHERE username=?" if username else ""
    args = (username,) if username else ()
    trades = [dict(r) for r in conn.execute("SELECT * FROM trades WHERE data_source='Signal Copy'" + (w.replace("username", "username")), args).fetchall()]
    # win rate based on closed trades (all trades table rows are closed)
    wins = sum(1 for t in trades if float(t.get("pnl") or 0) > 0)
    losses = sum(1 for t in trades if float(t.get("pnl") or 0) < 0)
    be = len(trades) - wins - losses
    oq = conn.execute("SELECT COUNT(*) AS c, COALESCE(SUM(qty_remaining),0) AS q FROM inc_tranches WHERE status='OPEN'" +
                      (" AND username=?" if username else ""), args).fetchone()
    sig_n = conn.execute("SELECT COUNT(*) AS c FROM inc_signals" + ("" if not username else " WHERE username=?"), args if username else ()).fetchone()["c"]
    res_n = conn.execute("SELECT COUNT(*) AS c FROM inc_signal_results" + ("" if not username else " WHERE username=?"), args if username else ()).fetchone()["c"]
    by_strat = []
    groups = {}
    for t in trades:
        s = groups.setdefault(t.get("strategy_name") or "-", {"strategy": t.get("strategy_name") or "-", "trades": 0, "wins": 0, "losses": 0, "be": 0, "pnl": 0.0})
        p = float(t.get("pnl") or 0)
        s["trades"] += 1; s["pnl"] = round(s["pnl"] + p, 2)
        if p > 0: s["wins"] += 1
        elif p < 0: s["losses"] += 1
        else: s["be"] += 1
    for s in groups.values():
        denom = s["wins"] + s["losses"]
        s["win_rate"] = round(100.0 * s["wins"] / denom, 1) if denom else 0.0
        by_strat.append(s)
    by_strat.sort(key=lambda x: -x["pnl"])
    denom = wins + losses
    return {
        "trades": len(trades), "wins": wins, "losses": losses, "breakeven": be,
        "win_rate": round(100.0 * wins / denom, 1) if denom else 0.0,
        "win_rate_all": round(100.0 * wins / len(trades), 1) if trades else 0.0,
        "gross_pnl": round(sum(float(t.get("pnl") or 0) for t in trades), 2),
        "open_tranches": int(oq["c"] or 0), "open_qty": int(oq["q"] or 0),
        "signals": int(sig_n or 0), "results": int(res_n or 0), "by_strategy": by_strat,
    }



# ============================================================================
# AI Research — TradingAgents CLI integration (built from source in tools/tradingagents)
# ============================================================================
import shlex as _shlex
import subprocess as _subprocess

AI_DIR = os.path.join(BACKEND_DIR, "ai-data")
AI_ENV_PATH = os.path.join(BACKEND_DIR, ".env")
AI_CLI_DIR = os.path.join(BACKEND_DIR, "tools", "tradingagents")
AI_CLI_MAIN = os.path.join(AI_CLI_DIR, "dist", "cli", "main.js")
AI_PROVIDER_KEYS = {
    "openai": ("OPENAI_API_KEY", "OpenAI"),
    "anthropic": ("ANTHROPIC_API_KEY", "Anthropic"),
    "google": ("GEMINI_API_KEY", "Google Gemini"),
    "deepseek": ("DEEPSEEK_API_KEY", "DeepSeek"),
    "openrouter": ("OPENROUTER_API_KEY", "OpenRouter"),
    "tauric": ("TAURIC_API_KEY", "Tauric AI"),
    "openai-compatible": ("TRADINGAGENTS_MODEL_API_KEY", "OpenAI-compatible (Ollama / vLLM)"),
}
AI_MODEL_SUGGESTIONS = {
    "openai": ["openai/gpt-6-luna", "openai/gpt-6.1-terra", "openai/gpt-6.2-astra", "openai/gpt-6.2-sol"],
    "anthropic": ["anthropic/claude-haiku-5-5", "anthropic/claude-sonnet-5-5", "anthropic/claude-opus-5-5", "anthropic/claude-fable-5-2"],
    "google": ["google/gemini-4-carbon", "google/gemini-4-hydrogen", "google/gemini-4-neon"],
    "deepseek": ["deepseek/deepseek-flash", "deepseek/deepseek-v4-pro"],
    "openrouter": ["openrouter/anthropic/claude-haiku-5.5", "openrouter/anthropic/claude-sonnet-5.5", "openrouter/openai/gpt-6.2-sol", "openrouter/google/gemini-4-carbon"],
    "tauric": ["tauric/tauric"],
    "openai-compatible": [],
}
AI_SKILLS = {
    "full-analysis": ("Full analysis", "Full analysis of {symbol}: business, financials, valuation, technicals, risks and a clear BUY / SELL / HOLD view."),
    "technical-analysis": ("Technical analysis", "Technical analysis of {symbol}: trend, momentum, volatility, support and resistance levels."),
    "market-brief": ("Market brief", "Market brief: what moved the market in the latest session and why."),
    "risk-assessment": ("Risk assessment", "Risk assessment for {symbol}: what could make a position lose and what would show it early."),
    "company-snapshot": ("Company snapshot", "Company snapshot of {symbol}: a quick picture of the stock."),
    "sector-review": ("Sector review", "Sector review: {symbol} sector against the market, its leaders and laggards and valuations."),
    "performance-comparison": ("Performance comparison", "Compare the performance of {symbol} against NIFTY 50 (^NSEI) side by side."),
    "thesis-review": ("Thesis review", "Thesis review for {symbol}: the case against, a pre-mortem and what would break the view."),
    "custom": ("Custom question", "{question}"),
}
_AI_CLI_INFO = {"version": None}


def _read_env_file():
    out = {}
    if os.path.isfile(AI_ENV_PATH):
        try:
            for line in open(AI_ENV_PATH, encoding="utf-8"):
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip()
                if len(v) >= 2 and v[0] == v[-1] and v[0] in ('"', "'"):
                    v = v[1:-1]
                if k:
                    out[k] = v
        except Exception:
            pass
    return out


def _write_env_file(data):
    try:
        lines = ["# Aries AI Research settings (TradingAgents) - stored on your server only"]
        for k in sorted(data.keys()):
            v = str(data[k])
            if "\n" in v or "\r" in v:
                continue
            lines.append(k + "=" + v)
        open(AI_ENV_PATH, "w", encoding="utf-8", newline="\n").write("\n".join(lines) + "\n")
    except Exception:
        pass


def _ai_key_for_provider(provider, envf=None):
    """Saved or environment API key for one provider (never returned to the browser)."""
    if provider not in AI_PROVIDER_KEYS:
        return ""
    var = AI_PROVIDER_KEYS[provider][0]
    envf = envf if envf is not None else _read_env_file()
    return (envf.get(var) or os.environ.get(var) or "").strip()


def _ai_model_ref(provider, model):
    """CLI model reference ``provider/model`` for any provider.

    Blank model -> first curated suggestion (provider default). OpenAI-compatible
    servers keep their own model id (slashes included) after the provider prefix.
    """
    m = (model or "").strip()
    if not m and provider in AI_MODEL_SUGGESTIONS and AI_MODEL_SUGGESTIONS[provider]:
        m = AI_MODEL_SUGGESTIONS[provider][0]
    if not m:
        return ""
    if provider == "openai-compatible":
        if m.lower().startswith("openai-compatible/"):
            m = m[len("openai-compatible/"):]
        return "openai-compatible/" + m
    prefix = provider + "/"
    if m.startswith(prefix):
        return m
    return prefix + m


def _ai_config():
    envf = _read_env_file()
    provider = (envf.get("AI_PROVIDER") or "").strip().lower()
    key = ""
    key_var = ""
    if provider in AI_PROVIDER_KEYS:
        key_var = AI_PROVIDER_KEYS[provider][0]
        key = envf.get(key_var, "") or os.environ.get(key_var, "")
    else:
        provider = ""
        for p, (var, _lab) in AI_PROVIDER_KEYS.items():
            val = envf.get(var, "") or os.environ.get(var, "")
            if val:
                provider = p
                key_var = var
                key = val
                break
    model = (envf.get("TRADINGAGENTS_MODEL") or os.environ.get("TRADINGAGENTS_MODEL") or "").strip()
    base_url = (envf.get("TRADINGAGENTS_BASE_URL") or os.environ.get("TRADINGAGENTS_BASE_URL") or "").strip()
    reasoning = (envf.get("AI_REASONING") or "").strip().lower()
    time_limit = (envf.get("AI_TIME_LIMIT") or "5m").strip() or "5m"
    if provider == "openai-compatible":
        configured = bool(provider and base_url and model)
    else:
        configured = bool(provider and key)
    return {"provider": provider, "key_var": key_var, "key": key, "model": model, "base_url": base_url,
            "reasoning": reasoning, "time_limit": time_limit, "configured": configured}


def _ai_run_config(body):
    """Resolve the provider/model/key/base URL for ONE run.

    Per-run fields from the request win; anything omitted falls back to the saved
    Settings (.env) so a user can pick any AI + model for each research run.
    Returns (cfg, error_message).
    """
    saved = _ai_config()
    envf = _read_env_file()
    provider = str(body.get("provider") or saved.get("provider") or "").strip().lower()
    if provider not in AI_PROVIDER_KEYS:
        return None, "Please choose a valid AI provider"
    key = str(body.get("api_key") or "").strip()
    if not key:
        key = _ai_key_for_provider(provider, envf)
    model = str(body.get("model") or "").strip()
    if not model and provider == saved.get("provider"):
        model = saved.get("model") or ""
    model_ref = _ai_model_ref(provider, model)
    base_url = str(body.get("base_url") or "").strip().rstrip("/")
    if provider == "openai-compatible":
        if not base_url and saved.get("provider") == provider:
            base_url = saved.get("base_url") or ""
        if not base_url:
            return None, "Base URL is required for an OpenAI-compatible server (e.g. http://localhost:11434/v1)"
        if not model_ref:
            return None, "Model name is required for an OpenAI-compatible server"
    else:
        base_url = ""
        if not key:
            label = AI_PROVIDER_KEYS[provider][1]
            return None, "API key is required for " + label + " — enter it in the run form or save it in Settings"
    raw_reasoning = body.get("reasoning") if body.get("reasoning") is not None else saved.get("reasoning")
    reasoning = str(raw_reasoning or "").strip().lower()
    if reasoning not in ("", "none", "minimal", "low", "medium", "high", "xhigh", "max"):
        reasoning = ""
    prefix = provider + "/"
    model_display = model_ref[len(prefix):] if model_ref.startswith(prefix) else model_ref
    cfg = {
        "provider": provider,
        "key_var": AI_PROVIDER_KEYS[provider][0],
        "key": key,
        "model": model_ref,
        "model_display": model_display,
        "base_url": base_url,
        "reasoning": reasoning,
        "time_limit": saved.get("time_limit") or "5m",
        "configured": True,
    }
    return cfg, None


def _ai_cli_info():
    custom = os.environ.get("TRADINGAGENTS_CMD", "").strip()
    available = bool(custom) or os.path.isfile(AI_CLI_MAIN)
    version = ""
    if available:
        if _AI_CLI_INFO["version"] is not None:
            version = _AI_CLI_INFO["version"]
        else:
            try:
                cmd = (_shlex.split(custom, posix=False) if custom else ["node", AI_CLI_MAIN]) + ["--version"]
                flags = getattr(_subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
                env = dict(os.environ)
                env["TRADINGAGENTS_NO_UPDATE_CHECK"] = "1"
                r = _subprocess.run(cmd, cwd=AI_CLI_DIR if os.path.isdir(AI_CLI_DIR) else BASE_DIR, env=env,
                                    capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=12,
                                    creationflags=flags)
                raw = (r.stdout or r.stderr or "").strip()
                version = raw.splitlines()[0].strip() if raw else "1.0.3"
            except Exception:
                version = ""
                available = False
            _AI_CLI_INFO["version"] = version
    return {"available": available, "version": version, "path": custom or AI_CLI_MAIN,
            "dir": AI_CLI_DIR, "node": True}


def _ai_limit_seconds(s, default=300):
    m = re.match(r"^(\d+(?:\.\d+)?)\s*([smh]?)$", str(s or "").strip().lower())
    if not m:
        return default
    n = float(m.group(1))
    u = m.group(2) or "s"
    sec = n * (1 if u == "s" else 60 if u == "m" else 3600)
    return int(max(30, min(3600, sec)))


def _ai_build_prompt(skill, symbol, question):
    skill = skill if skill in AI_SKILLS else "full-analysis"
    sym = (symbol or "").strip()
    q = (question or "").strip()
    if skill == "custom":
        return q
    tpl = AI_SKILLS[skill][1]
    prompt = tpl.format(symbol=sym or "the market", question=q)
    if q and skill != "custom":
        prompt += " " + q
    return prompt


def _ai_number_citations(answer, sources):
    if not answer:
        return ""
    mapping = {}
    for src in sources or []:
        try:
            if isinstance(src, dict) and src.get("id") is not None and src.get("n") is not None:
                mapping[str(src.get("id"))] = src.get("n")
        except Exception:
            pass
    if not mapping:
        return answer

    def repl(m):
        parts = re.split(r"\s*[,;]\s*", m.group(1))
        out = []
        for part in parts:
            part = part.strip()
            if part in mapping:
                out.append(str(mapping[part]))
            elif not (part.startswith("e") and part[1:].isdigit()):
                out.append(part)
        return "[" + ", ".join(out) + "]" if out else ""

    return re.sub(r"\[\s*(e\d+(?:\s*[,;]\s*e\d+)*)\s*\]", repl, answer)


def _ai_subprocess_env(cfg):
    env = dict(os.environ)
    for k, v in _read_env_file().items():
        env[k] = v
    env["TRADINGAGENTS_NO_UPDATE_CHECK"] = "1"
    env["TRADINGAGENTS_HOME"] = AI_DIR
    try:
        os.makedirs(AI_DIR, exist_ok=True)
    except Exception:
        pass
    prov = cfg.get("provider") or ""
    if prov in AI_PROVIDER_KEYS:
        var = AI_PROVIDER_KEYS[prov][0]
        if cfg.get("key"):
            env[var] = cfg["key"]
        else:
            env.pop(var, None)
        if prov == "openai-compatible":
            if cfg.get("base_url"):
                env["TRADINGAGENTS_BASE_URL"] = cfg["base_url"]
        else:
            env.pop("TRADINGAGENTS_BASE_URL", None)
    if cfg.get("model"):
        env["TRADINGAGENTS_MODEL"] = cfg["model"]
    else:
        env.pop("TRADINGAGENTS_MODEL", None)
    return env


def _ai_run_job(job_id, prompt, cfg, time_limit):
    started = _time.time()
    answer, sources, events, error, exit_code = "", [], [], "", None
    status = "FAILED"
    usage, duration_cli = {}, 0
    try:
        custom = os.environ.get("TRADINGAGENTS_CMD", "").strip()
        base_cmd = _shlex.split(custom, posix=False) if custom else ["node", AI_CLI_MAIN]
        cmd = list(base_cmd) + ["-p", prompt, "--json"]
        if cfg.get("model"):
            cmd += ["--model", str(cfg["model"])]
        if cfg.get("reasoning"):
            cmd += ["--reasoning", cfg["reasoning"]]
        if time_limit:
            cmd += ["--limit", "question.time=" + time_limit]
        env = _ai_subprocess_env(cfg)
        flags = getattr(_subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
        timeout_s = _ai_limit_seconds(time_limit) + 120
        proc = _subprocess.run(cmd, cwd=AI_CLI_DIR if os.path.isdir(AI_CLI_DIR) else BASE_DIR, env=env,
                               capture_output=True, text=True, encoding="utf-8", errors="replace",
                               timeout=timeout_s, creationflags=flags)
        exit_code = proc.returncode
        stdout = proc.stdout or ""
        stderr = proc.stderr or ""
        for raw in stdout.splitlines():
            line = raw.strip()
            if not line.startswith("{"):
                continue
            try:
                envj = json.loads(line)
            except Exception:
                continue
            ev = envj.get("event") if isinstance(envj.get("event"), dict) else envj
            if not isinstance(ev, dict):
                continue
            t = ev.get("type")
            if t == "turn.completed":
                srcs = ev.get("sources") or []
                if isinstance(srcs, list):
                    sources = srcs
                answer = _ai_number_citations(ev.get("answer") or "", sources)
                usage = ev.get("usage") or {}
                try:
                    duration_cli = int(ev.get("durationMs") or 0)
                except Exception:
                    duration_cli = 0
                status = "COMPLETED"
            elif t == "turn.failed":
                er = ev.get("error") or {}
                error = str(er.get("message") or "Research run failed")
                if er.get("hint"):
                    error += " — " + str(er["hint"])
            elif t == "notice" and ev.get("level") == "error" and not error:
                error = str(ev.get("text") or "")
            events.append(ev)
        if exit_code == 3 and answer:
            status = "CAPPED"
        if status not in ("COMPLETED", "CAPPED"):
            err_lines = [l.strip() for l in stderr.splitlines()
                         if l.strip() and not l.strip().lower().startswith("warning:")
                         and "SKILL.md" not in l]
            if not error:
                if exit_code == 2:
                    error = "No model / API key configured. Open AI Settings and add your provider key"
                    if err_lines:
                        error += " — " + " ".join(err_lines[:3])
                elif err_lines:
                    error = " ".join(err_lines[-3:])
                else:
                    error = f"TradingAgents exited with code {exit_code}"
    except _subprocess.TimeoutExpired:
        exit_code = -1
        error = f"TradingAgents run timed out after {_ai_limit_seconds(time_limit) + 120}s"
    except FileNotFoundError:
        exit_code = -1
        error = "TradingAgents CLI (node / tools/tradingagents) not found on this server"
    except Exception as e:
        exit_code = -1
        error = f"{type(e).__name__}: {e}"
    duration_ms = duration_cli or int((_time.time() - started) * 1000)
    try:
        in_tok = int((usage or {}).get("inputTokens") or 0)
        out_tok = int((usage or {}).get("outputTokens") or 0)
    except Exception:
        in_tok = out_tok = 0
    try:
        conn = db()
        conn.execute("UPDATE ai_research SET status=?, answer=?, sources=?, events=?, error=?, exit_code=?, duration_ms=?, input_tokens=?, output_tokens=?, completed_at=? WHERE id=?",
                     (status, answer, json.dumps(sources), json.dumps(events[-250:]), error[:2000], exit_code,
                      int(duration_ms), in_tok, out_tok, _now(0), job_id))
        conn.commit()
        conn.close()
    except Exception:
        pass


# ============================================================================
# Vibe Trading — HKUDS/Vibe-Trading (GitHub repo) CLI integration
# Dynamic AI provider/model selection, saved jobs and reports.
# ============================================================================
import glob as _glob
import shutil as _shutil

VT_REPO_URL = "https://github.com/HKUDS/Vibe-Trading"
VT_HOME = os.path.join(BACKEND_DIR, "vibe-trading-data")
VT_ENV_PATH = os.path.join(BACKEND_DIR, "vibe-trading.env")
VT_VENV_DIR = os.path.join(BACKEND_DIR, "tools", "vibe-trading-venv")
VT_PROVIDER_JSON = os.path.join(BACKEND_DIR, "vibe_trading_providers.json")
VT_REASONING_CHOICES = ("", "none", "minimal", "low", "medium", "high", "xhigh", "max")
VT_SAMPLE_PROMPTS = [
    {"label": "Backtest BTC-USDT MA crossover", "prompt": "Backtest a BTC-USDT 20/50 moving-average crossover for 2024. Compare it with buy-and-hold and report maximum drawdown."},
    {"label": "Analyze AAPL momentum", "prompt": "Analyze AAPL momentum over the last 6 months and summarize trend, volatility and key risks."},
    {"label": "Compare AAPL vs MSFT", "prompt": "Compare AAPL and MSFT over 2024. Which month accounts for the largest gap in returns?"},
    {"label": "NIFTY market brief", "prompt": "Give me a concise market brief on NIFTY 50: trend, support/resistance and key risks."},
    {"label": "RSI mean-reversion backtest", "prompt": "Backtest a simple RSI mean-reversion strategy on RELIANCE.NS for 2024 and report returns, Sharpe and max drawdown."},
]
VT_FALLBACK_PROVIDERS = [
    {"name": "openai", "label": "OpenAI", "api_key_env": "OPENAI_API_KEY", "base_url_env": "OPENAI_BASE_URL",
     "default_model": "gpt-5.5", "default_base_url": "https://api.openai.com/v1", "api_key_required": True,
     "model_options": ["gpt-5.5", "gpt-5.5-pro", "gpt-5.5-instant"]},
    {"name": "custom", "label": "Custom OpenAI-compatible endpoint", "api_key_env": "OPENAI_API_KEY",
     "base_url_env": "OPENAI_BASE_URL", "default_model": "", "default_base_url": "", "api_key_required": False,
     "runtime_provider": "openai", "model_options": []},
]


def _vt_load_catalog():
    try:
        with open(VT_PROVIDER_JSON, encoding="utf-8") as fh:
            rows = json.load(fh)
        if isinstance(rows, list) and rows:
            return [r for r in rows if isinstance(r, dict) and r.get("name")]
    except Exception:
        pass
    return list(VT_FALLBACK_PROVIDERS)


VT_PROVIDERS = _vt_load_catalog()
VT_PROVIDER_MAP = {str(p.get("name")): p for p in VT_PROVIDERS}
_VT_CLI_INFO = {"version": None}
_VT_RUN_LOCK = _threading.Lock()


def _vt_read_env():
    out = {}
    if os.path.isfile(VT_ENV_PATH):
        try:
            for line in open(VT_ENV_PATH, encoding="utf-8"):
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip()
                if len(v) >= 2 and v[0] == v[-1] and v[0] in ('"', "'"):
                    v = v[1:-1]
                if k:
                    out[k] = v
        except Exception:
            pass
    return out


def _vt_write_env(data):
    try:
        lines = ["# Aries Vibe Trading settings (HKUDS/Vibe-Trading) - stored on your server only"]
        for k in sorted(data.keys()):
            v = str(data[k])
            if "\n" in v or "\r" in v:
                continue
            lines.append(k + "=" + v)
        open(VT_ENV_PATH, "w", encoding="utf-8", newline="\n").write("\n".join(lines) + "\n")
    except Exception:
        pass


def _vt_config():
    raw = _vt_read_env()
    provider = (raw.get("VT_PROVIDER") or "").strip().lower()
    entry = VT_PROVIDER_MAP.get(provider) or {}
    if not entry:
        provider = ""
    key = raw.get("VT_API_KEY") or ""
    model = (raw.get("VT_MODEL") or "").strip()
    base_url = (raw.get("VT_BASE_URL") or "").strip()
    reasoning = (raw.get("VT_REASONING") or "").strip().lower()
    if reasoning not in VT_REASONING_CHOICES:
        reasoning = ""
    try:
        timeout = int(float(raw.get("VT_TIMEOUT") or 300))
    except Exception:
        timeout = 300
    timeout = max(30, min(3600, timeout))
    try:
        max_iter = int(float(raw.get("VT_MAX_ITER") or 25))
    except Exception:
        max_iter = 25
    max_iter = max(1, min(100, max_iter))
    configured = False
    if provider and entry and model:
        if provider == "custom":
            configured = bool(model and base_url)
        elif entry.get("api_key_required", True):
            configured = bool(key)
        else:
            configured = True
    return {"provider": provider, "provider_label": entry.get("label") or provider, "key": key,
            "model": model, "base_url": base_url, "reasoning": reasoning, "timeout": timeout,
            "max_iter": max_iter, "configured": configured}


def _vt_base_env():
    env = dict(os.environ)
    try:
        os.makedirs(VT_HOME, exist_ok=True)
    except Exception:
        pass
    env["VIBE_TRADING_HOME"] = VT_HOME
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["VIBE_TRADING_ENABLE_SCHEDULER"] = "0"
    env["VIBE_TRADING_ENABLE_SHELL_TOOLS"] = "0"
    env["VIBE_TRADING_DISABLE_HTTP_PROXY"] = env.get("VIBE_TRADING_DISABLE_HTTP_PROXY", "0")
    return env


def _vt_cli_info():
    custom = os.environ.get("VIBE_TRADING_CMD", "").strip()
    cmd = []
    path = ""
    if custom:
        cmd = _shlex.split(custom, posix=False)
        path = cmd[0] if cmd else ""
    else:
        candidates = []
        if os.name == "nt":
            candidates += [
                os.path.join(VT_VENV_DIR, "Scripts", "vibe-trading.exe"),
                os.path.join(VT_VENV_DIR, "Scripts", "vibe-trading.cmd"),
            ]
        else:
            candidates.append(os.path.join(VT_VENV_DIR, "bin", "vibe-trading"))
        which = _shutil.which("vibe-trading")
        if which:
            candidates.append(which)
        for cand in candidates:
            if cand and os.path.isfile(cand):
                cmd = [cand]
                path = cand
                break
    available = bool(cmd) and (bool(custom) or os.path.isfile(cmd[0]) or bool(_shutil.which(cmd[0])))
    version = ""
    if available:
        if _VT_CLI_INFO["version"] is not None:
            version = _VT_CLI_INFO["version"]
        else:
            try:
                flags = getattr(_subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
                cwd = VT_HOME if os.path.isdir(VT_HOME) else BASE_DIR
                r = _subprocess.run(list(cmd) + ["--version"], cwd=cwd, env=_vt_base_env(), capture_output=True,
                                    text=True, encoding="utf-8", errors="replace", timeout=30, creationflags=flags)
                raw = (r.stdout or r.stderr or "").strip()
                first = raw.splitlines()[0].strip() if raw else ""
                version = first.replace("vibe-trading", "").strip() or "0.1.21"
                _VT_CLI_INFO["version"] = version
            except Exception:
                version = ""
                available = False
    return {"available": available, "version": version, "path": path, "dir": VT_VENV_DIR, "cmd": cmd}


def _vt_build_env(cfg):
    env = _vt_base_env()
    entry = VT_PROVIDER_MAP.get(cfg.get("provider") or "") or {}
    runtime_provider = str(entry.get("runtime_provider") or cfg.get("provider") or "").strip().lower()
    if runtime_provider:
        env["LANGCHAIN_PROVIDER"] = runtime_provider
    key_env = entry.get("api_key_env")
    key = cfg.get("key") or ""
    if key_env:
        if key:
            env[key_env] = key
        elif runtime_provider == "openai":
            env[key_env] = "not-needed"
        else:
            env.pop(key_env, None)
    base_env = entry.get("base_url_env")
    base_url = cfg.get("base_url") or entry.get("default_base_url") or ""
    if base_env and base_url:
        env[base_env] = base_url
    if cfg.get("model"):
        env["LANGCHAIN_MODEL_NAME"] = cfg["model"]
    if cfg.get("reasoning"):
        env["LANGCHAIN_REASONING_EFFORT"] = cfg["reasoning"]
    else:
        env.pop("LANGCHAIN_REASONING_EFFORT", None)
    env.setdefault("LANGCHAIN_TEMPERATURE", "0.0")
    env.setdefault("TIMEOUT_SECONDS", "120")
    env.setdefault("MAX_RETRIES", "2")
    return env


def _vt_save_config(body):
    provider = str(body.get("provider") or "").strip().lower()
    entry = VT_PROVIDER_MAP.get(provider)
    if not entry:
        return None, "Please choose a valid AI provider"
    old = _vt_config()
    key = str(body.get("api_key") or "").strip()
    if not key and old.get("provider") == provider and old.get("key"):
        key = old["key"]
    model = str(body.get("model") or "").strip()
    if not model:
        model = str(entry.get("default_model") or "").strip()
    base_url = str(body.get("base_url") or "").strip().rstrip("/")
    if not base_url and old.get("provider") == provider:
        base_url = old.get("base_url") or ""
    if not base_url:
        base_url = str(entry.get("default_base_url") or "").strip().rstrip("/")
    label = entry.get("label") or provider
    if provider == "custom":
        if not base_url:
            return None, "Base URL is required for a custom OpenAI-compatible endpoint (e.g. http://localhost:11434/v1)"
        if not model:
            return None, "Model name is required for a custom OpenAI-compatible endpoint"
    else:
        if not model:
            return None, "Model name is required for " + label
        if entry.get("api_key_required") and not key:
            return None, "API key is required for " + label
    reasoning = str(body.get("reasoning") or "").strip().lower()
    if reasoning not in VT_REASONING_CHOICES:
        reasoning = ""
    try:
        timeout = int(float(body.get("timeout") or old.get("timeout") or 300))
    except Exception:
        timeout = 300
    timeout = max(30, min(3600, timeout))
    try:
        max_iter = int(float(body.get("max_iter") or old.get("max_iter") or 25))
    except Exception:
        max_iter = 25
    max_iter = max(1, min(100, max_iter))
    data = {"VT_PROVIDER": provider, "VT_MODEL": model, "VT_API_KEY": key, "VT_BASE_URL": base_url,
            "VT_REASONING": reasoning, "VT_TIMEOUT": str(timeout), "VT_MAX_ITER": str(max_iter)}
    _vt_write_env(data)
    return _vt_config(), None


def _vt_extract_text(value):
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts = []
        for item in value:
            if isinstance(item, dict):
                parts.append(str(item.get("text") or item.get("content") or ""))
            else:
                parts.append(str(item or ""))
        return "".join(parts)
    return ""


def _vt_extract_turn(sessions_dir, prompt, started_wall):
    """Find the session thread written by this run and project its answer + tool trail."""
    best = None
    target_prompt = (prompt or "").strip()
    try:
        names = os.listdir(sessions_dir)
    except Exception:
        return None
    for name in names:
        path = os.path.join(sessions_dir, name, "thread.jsonl")
        if not os.path.isfile(path):
            continue
        try:
            if os.path.getmtime(path) < started_wall - 5:
                continue
        except Exception:
            continue
        records = []
        try:
            with open(path, encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        rec = json.loads(line)
                    except Exception:
                        continue
                    if isinstance(rec, dict):
                        records.append(rec)
        except Exception:
            continue
        start = None
        for rec in records:
            if rec.get("type") == "turn_start":
                rp = rec.get("prompt")
                if isinstance(rp, list):
                    rp = _vt_extract_text(rp)
                if str(rp or "").strip() == target_prompt:
                    start = rec
        if not start:
            continue
        try:
            ts = float(start.get("ts") or 0)
        except Exception:
            ts = 0.0
        if best is not None and ts <= best["ts"]:
            continue
        turn_id = start.get("turn_id")
        turn_items = [r for r in records if r.get("turn_id") == turn_id]
        final_content = None
        fallback_content = None
        turn_end = {}
        tools = []
        for item in turn_items:
            it = item.get("type")
            if it == "assistant":
                content = _vt_extract_text(item.get("content"))
                calls = item.get("tool_calls") or []
                if item.get("phase") == "final" and content:
                    final_content = content
                elif not calls and content.strip():
                    fallback_content = content
                for call in calls:
                    fn = call.get("function") if isinstance(call, dict) else None
                    fn = fn if isinstance(fn, dict) else {}
                    tools.append({"tool": str(fn.get("name") or ""), "status": "running",
                                  "arguments": str(fn.get("arguments") or "")[:300], "call_id": call.get("id") if isinstance(call, dict) else None})
            elif it == "tool_result":
                call_id = item.get("tool_call_id")
                tool_name = str(item.get("name") or "")
                match = next((t for t in reversed(tools) if t.get("call_id") == call_id and t.get("status") == "running"), None)
                if match is None:
                    match = next((t for t in reversed(tools) if t.get("tool") == tool_name and t.get("status") == "running"), None)
                if match is None:
                    match = {"tool": tool_name, "arguments": "", "call_id": call_id}
                    tools.append(match)
                match["status"] = "ok" if item.get("status") == "ok" else "error"
                match["preview"] = str(item.get("content") or "")[:400]
                try:
                    match["elapsed_ms"] = int(float(item.get("elapsed_ms") or 0))
                except Exception:
                    pass
            elif it == "turn_end":
                turn_end = item
                if isinstance(item.get("summary"), str) and item.get("summary"):
                    final_content = item.get("summary")
        answer = final_content if final_content is not None else fallback_content
        best = {"ts": ts, "session_id": name, "turn_id": turn_id, "answer": answer or "",
                "tools": tools[-40:], "turn_end": turn_end}
    return best


def _vt_run_job(job_id, prompt, cfg, max_iter, timeout_s):
    started_mono = _time.monotonic()
    started_wall = _time.time()
    status = "FAILED"
    answer = ""
    tools = []
    usage = {}
    error = ""
    run_id = ""
    run_dir = ""
    session_id = ""
    exit_code = None
    try:
        info = _vt_cli_info()
        if not info.get("available"):
            raise RuntimeError("Vibe-Trading CLI is not installed on this server")
        cmd = list(info.get("cmd") or []) + ["run", "-p", prompt, "--json", "--max-iter", str(max_iter)]
        env = _vt_build_env(cfg)
        flags = getattr(_subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
        os.makedirs(VT_HOME, exist_ok=True)
        with _VT_RUN_LOCK:
            started_wall = _time.time()
            started_mono = _time.monotonic()
            proc = _subprocess.run(cmd, cwd=VT_HOME, env=env, capture_output=True, text=True, encoding="utf-8",
                                   errors="replace", timeout=timeout_s, creationflags=flags)
        exit_code = proc.returncode
        stdout = proc.stdout or ""
        stderr = proc.stderr or ""
        result = {}
        for line in reversed(stdout.splitlines()):
            line = line.strip()
            if line.startswith("{") and line.endswith("}"):
                try:
                    parsed = json.loads(line)
                    if isinstance(parsed, dict):
                        result = parsed
                        break
                except Exception:
                    pass
        result_status = str(result.get("status") or "").lower()
        run_id = str(result.get("run_id") or "")
        run_dir = str(result.get("run_dir") or "")
        extracted = _vt_extract_turn(os.path.join(VT_HOME, "sessions"), prompt, started_wall)
        if extracted:
            session_id = str(extracted.get("session_id") or "")
            answer = str(extracted.get("answer") or "")
            tools = extracted.get("tools") or []
            te = extracted.get("turn_end") or {}
            usage = te.get("usage") if isinstance(te.get("usage"), dict) else {}
        if result_status in ("success", "waiting_user"):
            status = "COMPLETED" if result_status == "success" else "WAITING"
            if not answer and result.get("content"):
                answer = str(result.get("content"))
            if not answer and extracted and (extracted.get("turn_end") or {}).get("error"):
                answer = str((extracted.get("turn_end") or {}).get("error"))
        elif result_status == "cancelled":
            status = "CANCELLED"
            error = str(result.get("reason") or "Run cancelled")
        else:
            status = "FAILED"
            error = str(result.get("reason") or "")
            if not error and extracted:
                te = extracted.get("turn_end") or {}
                error = str(te.get("error") or "")
                summ = str(te.get("summary") or "")
                if not error and summ.startswith("Execution failed:"):
                    error = summ[len("Execution failed:"):].strip()
            if not error:
                lines = [ln.strip() for ln in stderr.splitlines() if ln.strip()]
                error = " ".join(lines[-3:])[:1800] or ("Vibe-Trading exited with code %s" % exit_code)
            if answer.startswith("Execution failed:"):
                answer = ""
        if status in ("FAILED", "CANCELLED") and answer.startswith("Execution failed:"):
            answer = ""
    except _subprocess.TimeoutExpired:
        exit_code = -1
        status = "FAILED"
        error = "Vibe-Trading run timed out after %ss" % timeout_s
    except Exception as e:
        exit_code = -1
        status = "FAILED"
        error = "%s: %s" % (type(e).__name__, e)
    duration_ms = int((_time.monotonic() - started_mono) * 1000)
    try:
        in_tok = int(usage.get("input_tokens") or usage.get("prompt_tokens") or 0)
        out_tok = int(usage.get("output_tokens") or usage.get("completion_tokens") or 0)
    except Exception:
        in_tok = out_tok = 0
    try:
        conn = db()
        conn.execute(
            "UPDATE vibe_trading_jobs SET status=?, answer=?, tools=?, usage=?, error=?, run_id=?, session_id=?, "
            "run_dir=?, exit_code=?, duration_ms=?, input_tokens=?, output_tokens=?, completed_at=? WHERE id=?",
            (status, answer, json.dumps(tools[-40:]), json.dumps(usage), error[:2000], run_id[:200], session_id[:120],
             run_dir[:500], exit_code, duration_ms, in_tok, out_tok, _now(0), job_id))
        conn.commit()
        conn.close()
    except Exception:
        pass


# ============================================================================
# Broker / Demat connection (Set API Key, Live Trading connect / disconnect)
# ============================================================================
BROKER_DEFS = [
    {"name": "ANGEL", "label": "Angel One", "docs": "https://smartapi.angelone.in/", "adapter": "live", "fields": [
        {"key": "userid", "label": "Client ID", "required": True, "secret": False, "ph": "Angel One Client ID"},
        {"key": "api_key", "label": "App API Key", "required": True, "secret": False, "ph": "SmartAPI key"},
        {"key": "pwd", "label": "Password / TOTP", "required": True, "secret": True, "ph": "Trading PIN or PIN|BASE32_TOTP_SECRET"},
    ]},
    {"name": "ZERODHA", "label": "Zerodha Kite", "docs": "https://developers.kite.trade/", "adapter": "live", "fields": [
        {"key": "userid", "label": "User ID", "required": True, "secret": False, "ph": "Kite user ID"},
        {"key": "api_key", "label": "API Key", "required": True, "secret": False, "ph": "Kite Connect API key"},
        {"key": "pwd", "label": "API Secret", "required": True, "secret": True, "ph": "Kite Connect API secret"},
        {"key": "auth_key", "label": "Access Token", "required": False, "secret": True, "ph": "Auto-saved via Redirect URL, or paste access token"},
    ]},
    {"name": "DHAN", "label": "Dhan", "docs": "https://dhanhq.co/docs/v2/", "adapter": "live", "fields": [
        {"key": "userid", "label": "Client ID", "required": True, "secret": False, "ph": "Dhan Client ID"},
        {"key": "api_key", "label": "API Key", "required": True, "secret": False, "ph": "Dhan API Key"},
        {"key": "pwd", "label": "API Secret", "required": True, "secret": True, "ph": "Dhan API Secret"},
    ]},
    {"name": "FYERS", "label": "Fyers", "docs": "https://myapi.fyers.in/docsv3", "adapter": "live", "fields": [
        {"key": "userid", "label": "Fyers Client ID", "required": True, "secret": False, "ph": "Fyers login ID"},
        {"key": "api_key", "label": "App Client ID / App ID", "required": True, "secret": False, "ph": "App ID (e.g. XC12345-100)"},
        {"key": "pwd", "label": "Secret Key", "required": True, "secret": True, "ph": "App secret key"},
        {"key": "dob", "label": "Redirect URI", "required": False, "secret": False, "ph": "https://your-redirect-uri"},
        {"key": "auth_key", "label": "Access Token", "required": False, "secret": True, "ph": "Auto-saved via OAuth callback, or paste access token"},
    ]},
    {"name": "UPSTOX", "label": "Upstox", "docs": "https://upstox.com/developer/api-documentation/", "adapter": "live", "fields": [
        {"key": "userid", "label": "User ID", "required": False, "secret": False, "ph": "Optional"},
        {"key": "api_key", "label": "API Key", "required": True, "secret": False, "ph": "Upstox API key"},
        {"key": "pwd", "label": "Secret Key", "required": True, "secret": True, "ph": "Upstox API secret"},
        {"key": "dob", "label": "Redirect URI", "required": False, "secret": False, "ph": "https://your-redirect-uri"},
        {"key": "auth_key", "label": "Access Token", "required": False, "secret": True, "ph": "Auto-saved via OAuth callback, or paste access token"},
    ]},
    {"name": "ALICEBLUE", "label": "Alice Blue", "docs": "https://v2api.aliceblueonline.com/", "adapter": "beta", "fields": [
        {"key": "userid", "label": "User ID", "required": True, "secret": False, "ph": "Alice Blue user ID"},
        {"key": "api_key", "label": "App Code / API Key", "required": True, "secret": False, "ph": "Alice Blue API key (app code)"},
        {"key": "pwd", "label": "API Secret", "required": True, "secret": True, "ph": "Alice Blue API secret"},
        {"key": "auth_key", "label": "Session Token / userSession", "required": False, "secret": True, "ph": "Auto-saved via authCode callback, or paste userSession"},
    ]},
    {"name": "GROWW", "label": "Groww", "docs": "https://groww.in/trade-api/docs", "adapter": "live", "fields": [
        {"key": "api_key", "label": "TOTP Token / API Key", "required": False, "secret": False, "ph": "Groww TOTP Token (or API Key with Secret)"},
        {"key": "pwd", "label": "TOTP Secret (base32) / API Secret", "required": False, "secret": True, "ph": "Groww TOTP secret (base32) or API secret"},
        {"key": "auth_key", "label": "Access Token (optional)", "required": False, "secret": True, "ph": "Auto-generated from TOTP / API key+secret, or paste daily access token"},
    ]},
    {"name": "ICICI", "label": "ICICI Direct", "docs": "https://api.icicidirect.com/breezeapi/documents/index.html", "adapter": "paper", "fields": [
        {"key": "userid", "label": "User ID", "required": True, "secret": False, "ph": "ICICI user ID"},
        {"key": "api_key", "label": "App API Key", "required": True, "secret": False, "ph": "Breeze API key"},
        {"key": "pwd", "label": "Secret Key", "required": True, "secret": True, "ph": "Breeze secret key"},
        {"key": "auth_key", "label": "API Session / Session Token", "required": False, "secret": True, "ph": "Paste api_session or session_token"},
    ]},
    {"name": "5PAISA", "label": "5paisa", "docs": "https://xstream.5paisa.com/dev-docs", "adapter": "paper", "fields": [
        {"key": "userid", "label": "UserName / Client Code", "required": True, "secret": False, "ph": "5paisa user id"},
        {"key": "api_key", "label": "API Key", "required": True, "secret": False, "ph": "API key (User Key)"},
        {"key": "api_password", "label": "API Password / Encryption Key", "required": True, "secret": True, "ph": "API password / encryption key"},
        {"key": "dob", "label": "App Source", "required": True, "secret": False, "ph": "App source"},
        {"key": "auth_key", "label": "Access Token", "required": False, "secret": True, "ph": "Daily access token (optional)"},
    ]},
    {"name": "KOTAK", "label": "Kotak Neo", "docs": "https://www.kotakneo.com/", "adapter": "beta", "fields": [
        {"key": "userid", "label": "UCC / Client Code", "required": True, "secret": False, "ph": "5-character Kotak client code"},
        {"key": "mobileno", "label": "Mobile Number", "required": True, "secret": False, "ph": "+91XXXXXXXXXX"},
        {"key": "api_key", "label": "Consumer Key / Access Token", "required": True, "secret": False, "ph": "Token from NEO TradeAPI dashboard"},
        {"key": "pwd", "label": "MPIN / TOTP", "required": True, "secret": True, "ph": "MPIN|BASE32_TOTP_SECRET"},
    ]},
    {"name": "MASTERTRUST", "label": "Master Trust", "docs": "https://tradeapi.mastertrust.co.in/", "adapter": "paper", "fields": [
        {"key": "api_key", "label": "App ID / OAuth Client ID", "required": True, "secret": False, "ph": "App ID"},
        {"key": "pwd", "label": "Client Secret", "required": True, "secret": True, "ph": "Client secret"},
        {"key": "dob", "label": "Redirect URI", "required": True, "secret": False, "ph": "https://your-redirect-uri"},
        {"key": "auth_key", "label": "Access Token (optional)", "required": False, "secret": True, "ph": "OAuth2 access token"},
    ]},
    {"name": "OTHER", "label": "Other Broker", "docs": "", "adapter": "paper", "fields": [
        {"key": "userid", "label": "Client / User ID", "required": True, "secret": False, "ph": "Client ID"},
        {"key": "api_key", "label": "API Key", "required": True, "secret": False, "ph": "API key"},
        {"key": "pwd", "label": "API Secret / Password", "required": False, "secret": True, "ph": "Optional"},
        {"key": "auth_key", "label": "Access Token (optional)", "required": False, "secret": True, "ph": "Optional"},
    ]},
]
try:
    if BACKEND_DIR not in sys.path:
        sys.path.insert(0, BACKEND_DIR)
    import broker_docs as _bds  # noqa: E402
    _bds.ensure_pdfs(PUBLIC_DIR)
except Exception as _bds_err:
    _bds = None
    try:
        print("[broker-docs] could not generate PDFs:", _bds_err)
    except Exception:
        pass
_BROKER_BY_NAME = {b["name"]: b for b in BROKER_DEFS}
_BROKER_ALIASES = {"ALICEBLUE_NEW": "ALICEBLUE", "ALICEBLUE_IP": "ALICEBLUE", "ANGEL_IP": "ANGEL", "ZERODHA_IP": "ZERODHA",
                   "DHAN_IP": "DHAN", "KOTAK_NEW": "KOTAK", "ALICEBLUE": "ALICEBLUE"}
BROKER_FIELD_KEYS = ("userid", "api_key", "pwd", "dob", "mobileno", "api_password", "auth_key")


def _broker_norm(name):
    n = str(name or "").strip().upper()
    n = _BROKER_ALIASES.get(n, n)
    return n if n in _BROKER_BY_NAME else ""


def _mask_secret(v):
    s = str(v or "")
    if not s:
        return ""
    if len(s) <= 6:
        return "••••••"
    return s[:2] + "…" + s[-2:]


# ---------------------------------------------------------------------------
# Broker credential encryption at rest (stdlib-only: HMAC-SHA256 keystream + MAC).
# Key comes from ARIES_SECRET_KEY env (recommended) or a local aries.secret.key file.
# ---------------------------------------------------------------------------
_SECRET_PREFIX = "enc:v1:"
_BROKER_ENC_FIELDS = ("api_key", "pwd", "api_password", "auth_key", "dob", "mobileno")
_ENC_KEY_CACHE = {}


def _secret_key():
    if "k" in _ENC_KEY_CACHE:
        return _ENC_KEY_CACHE["k"]
    envk = (os.environ.get("ARIES_SECRET_KEY") or "").strip()
    if envk:
        key = _hashlib.sha256(envk.encode("utf-8")).digest()
    else:
        kp = os.path.join(BACKEND_DIR, "aries.secret.key")
        try:
            if os.path.exists(kp):
                raw = open(kp, "r", encoding="utf-8").read().strip()
                key = bytes.fromhex(raw)
                if len(key) != 32:
                    raise ValueError("bad key length")
            else:
                key = os.urandom(32)
                with open(kp, "w", encoding="utf-8") as f:
                    f.write(key.hex())
                try:
                    os.chmod(kp, 0o600)
                except Exception:
                    pass
        except Exception:
            key = _hashlib.sha256((DB_PATH + "|aries-local-key").encode("utf-8")).digest()
    _ENC_KEY_CACHE["k"] = key
    return key


def _xor_keystream(key, nonce, data):
    out = bytearray()
    counter = 0
    while len(out) < len(data):
        block = _hmac.new(key, nonce + counter.to_bytes(4, "big"), _hashlib.sha256).digest()
        out.extend(block)
        counter += 1
    return bytes(a ^ b for a, b in zip(data, out))


def _encrypt_secret(value):
    if value is None:
        return ""
    text = str(value)
    if not text or text.startswith(_SECRET_PREFIX):
        return text
    key = _secret_key()
    nonce = os.urandom(12)
    ct = _xor_keystream(key, nonce, text.encode("utf-8"))
    mac = _hmac.new(key, b"mac" + nonce + ct, _hashlib.sha256).digest()[:16]
    return _SECRET_PREFIX + nonce.hex() + ":" + ct.hex() + ":" + mac.hex()


def _decrypt_secret(value):
    if value is None:
        return ""
    text = str(value)
    if not text.startswith(_SECRET_PREFIX):
        return text
    try:
        parts = text.split(":")
        nonce = bytes.fromhex(parts[2]); ct = bytes.fromhex(parts[3]); mac = bytes.fromhex(parts[4])
        key = _secret_key()
        expect = _hmac.new(key, b"mac" + nonce + ct, _hashlib.sha256).digest()[:16]
        if not _hmac.compare_digest(expect, mac):
            return ""
        return _xor_keystream(key, nonce, ct).decode("utf-8")
    except Exception:
        return ""


def _broker_row_plain(row):
    """Dict copy of a broker_accounts row with encrypted credential fields decrypted."""
    if row is None:
        return None
    try:
        d = {k: row[k] for k in row.keys()}
    except Exception:
        d = dict(row or {})
    for k in _BROKER_ENC_FIELDS:
        if k in d and isinstance(d[k], str) and d[k].startswith(_SECRET_PREFIX):
            d[k] = _decrypt_secret(d[k])
    return d


def _broker_row_public(row):
    row = _broker_row_plain(row)
    d = _BROKER_BY_NAME.get(_broker_norm(row["broker_name"]) or row["broker_name"] or "", {"label": row["broker_name"] or "", "fields": []})
    vals = {}
    saved_secrets = []
    for f in d.get("fields", []):
        k = f["key"]
        v = row[k] if k in row.keys() else ""
        if f.get("secret"):
            vals[k] = ""
            if v:
                saved_secrets.append(k)
        else:
            vals[k] = v or ""
    return {"username": row["username"], "broker_name": row["broker_name"], "broker_label": d.get("label") or row["broker_name"],
            "values": vals, "saved_secrets": saved_secrets, "connected": bool(row["connected"]),
            "connected_at": row["connected_at"] or "", "updated_at": row["updated_at"] or "",
            "has_credentials": True}


_DHAN_PENDING = {}  # username -> {"consent_app_id": str, "at": epoch}
_DHAN_PENDING_LOCK = _threading.Lock()
_DHAN_PENDING_TTL = 1800  # seconds a generated consent stays usable for the callback


def _dhan_pending_set(username, consent_app_id):
    with _DHAN_PENDING_LOCK:
        _DHAN_PENDING[str(username).lower()] = {"consent_app_id": str(consent_app_id or ""), "at": _time.time()}


def _dhan_pending_pop(username):
    with _DHAN_PENDING_LOCK:
        _DHAN_PENDING.pop(str(username or "").lower(), None)


def _dhan_pending_candidates():
    """Usernames that recently started a Dhan API-key login (newest first)."""
    now = _time.time()
    with _DHAN_PENDING_LOCK:
        items = []
        for uname, info in list(_DHAN_PENDING.items()):
            if now - float(info.get("at") or 0) > _DHAN_PENDING_TTL:
                _DHAN_PENDING.pop(uname, None)
                continue
            items.append((float(info.get("at") or 0), uname))
    return [u for _, u in sorted(items, reverse=True)]


def _broker_info_steps(name):
    if _bds is not None:
        try:
            return _bds.steps_for(name)
        except Exception:
            pass
    d = _BROKER_BY_NAME.get(_broker_norm(name) or str(name or "").upper())
    label = d["label"] if d else str(name or "")
    if not d:
        return [{"title": "Create API keys", "text": "Open your broker's developer / API portal and create an app to get API Key and Secret."},
                {"title": "Fill Set API Key", "text": "Click the 🔑 Set API Key button and paste your broker credentials."},
                {"title": "Connect Live Trading", "text": "Turn ON the Live Trading toggle in the top bar."}]
    steps = [
        {"title": f"Open {label} API portal", "text": (("Go to " + d["docs"] + " and sign in with your trading account.") if d.get("docs") else f"Open the {label} developer / API portal and sign in.")},
        {"title": "Create an API app", "text": "Create a new API application / key to generate your API Key" + (" and Secret Key." if any(f["secret"] and f["key"] != "userid" for f in d["fields"]) else ".")},
        {"title": "Copy your credentials", "text": "Copy the " + ", ".join(f["label"] for f in d["fields"]) + " shown by your broker."},
        {"title": "Set API Key here", "text": "Click the 🔑 Set API Key button in the top bar, choose " + label + ", paste the values and press Save."},
        {"title": "Turn ON Live Trading", "text": "Switch ON the Live Trading toggle in the top bar to connect your demat account."},
    ]
    return steps


# ============================================================================
# Real-data backtest, broker adapters, strategy execution worker, positions
# ============================================================================
import math as _math

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
import brokers as _brokers  # noqa: E402

try:
    import strategy_engine as _se  # 42-strategy engine copied into aries-web/strategy_engine
except Exception:
    _se = None

_ENGINE_LOCK = _threading.Lock()
_ENGINE_STATE = {"running": False, "last_cycle": "", "last_result": {}, "cycles": 0, "last_error": ""}

# ---------------------------------------------------------------------------
# Real historical data backtest (Yahoo Finance daily OHLC + Black-Scholes)
# ---------------------------------------------------------------------------
BT_YAHOO_MAP = {
    "NIFTY": "^NSEI", "BANKNIFTY": "^NSEBANK", "FINNIFTY": "NIFTY_FIN_SERVICE.NS",
    "SENSEX": "^BSESN", "MIDCPNIFTY": "^NSEMDCP50",
    "RELIANCE": "RELIANCE.NS", "HDFCBANK": "HDFCBANK.NS", "TCS": "TCS.NS", "INFY": "INFY.NS",
    "ICICIBANK": "ICICIBANK.NS", "SBIN": "SBIN.NS",
}
_BT_CANDLE_CACHE = {}
_BT_CANDLE_LOCK = _threading.Lock()


def _bt_yahoo_symbol(sym):
    s = str(sym or "NIFTY").strip().upper()
    if s in BT_YAHOO_MAP:
        return BT_YAHOO_MAP[s]
    if s.startswith("^") or s.endswith(".NS") or s.endswith(".BO"):
        return s
    return s + ".NS"


def _bt_fetch_candles(symbol, d0, d1):
    ysym = _bt_yahoo_symbol(symbol)
    key = (ysym, d0.isoformat(), d1.isoformat())
    now = _time.time()
    with _BT_CANDLE_LOCK:
        hit = _BT_CANDLE_CACHE.get(key)
        if hit and (now - hit[0]) < 1800:
            return hit[1], None
    try:
        p1 = int(_time.mktime((d0.year, d0.month, d0.day, 0, 0, 0, 0, 0, -1)))
        p2 = int(_time.mktime((d1.year, d1.month, d1.day, 23, 59, 0, 0, 0, -1)))
        url = ("https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(ysym)
               + "?period1=%d&period2=%d&interval=1d&events=div%%2Csplit" % (p1, p2))
        req = _urllib_request.Request(url, headers=YAHOO_HEADERS)
        with _urllib_request.urlopen(req, timeout=14) as r:
            j = json.loads(r.read().decode("utf-8", "replace"))
        res = (j.get("chart") or {}).get("result") or []
        if not res:
            desc = ((j.get("chart") or {}).get("error") or {}).get("description") or "no data returned"
            return None, desc
        r0 = res[0]
        ts = r0.get("timestamp") or []
        q = ((r0.get("indicators") or {}).get("quote") or [{}])[0]
        opens = q.get("open") or []
        highs = q.get("high") or []
        lows = q.get("low") or []
        closes = q.get("close") or []
        vols = q.get("volume") or []
        dedup = {}
        for i, t in enumerate(ts):
            try:
                if i >= len(closes) or closes[i] is None or opens[i] is None:
                    continue
                dt = datetime.utcfromtimestamp(int(t)) + timedelta(hours=5, minutes=30)
                if dt.date() < d0 or dt.date() > d1:
                    continue
                dedup[dt.strftime("%Y-%m-%d")] = {
                    "date": dt.strftime("%Y-%m-%d"), "open": float(opens[i]),
                    "high": float(highs[i] if i < len(highs) and highs[i] is not None else closes[i]),
                    "low": float(lows[i] if i < len(lows) and lows[i] is not None else closes[i]),
                    "close": float(closes[i]),
                    "volume": float(vols[i]) if i < len(vols) and vols[i] is not None else 0.0,
                }
            except Exception:
                continue
        candles = [dedup[k] for k in sorted(dedup.keys())]
        if len(candles) < 3:
            return None, "not enough candles in the selected range"
        with _BT_CANDLE_LOCK:
            _BT_CANDLE_CACHE[key] = (_time.time(), candles)
        return candles, None
    except Exception as e:
        return None, "%s: %s" % (type(e).__name__, e)


def _norm_cdf(x):
    return 0.5 * (1.0 + _math.erf(x / _math.sqrt(2.0)))


def _bs_price(S, K, T, r, sigma, opt):
    try:
        S = float(S); K = float(K); T = max(float(T), 1e-5); sigma = max(float(sigma), 1e-4)
        if S <= 0 or K <= 0:
            return 0.0
        d1 = (_math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * _math.sqrt(T))
        d2 = d1 - sigma * _math.sqrt(T)
        if str(opt).upper() == "CE":
            return max(0.0, S * _norm_cdf(d1) - K * _math.exp(-r * T) * _norm_cdf(d2))
        return max(0.0, K * _math.exp(-r * T) * _norm_cdf(-d2) - S * _norm_cdf(-d1))
    except Exception:
        return 0.0


def simulate_backtest_real(cfg):
    """Real historical backtest: Yahoo daily OHLC + Black-Scholes option pricing.
    Returns result dict, {"error": ...} for config errors, or {"fallback": reason} when real data is unavailable."""
    cfg = {**bt_default_cfg(), **(cfg or {})}
    strategy = cfg.get("strategy") or "ShortStraddle"
    if strategy not in BT_LEGS:
        return {"error": "Unsupported strategy template"}
    symbol = str(cfg.get("symbol") or "NIFTY").upper()
    try:
        d0 = datetime.strptime(normalize_date(cfg.get("from_date")), "%Y-%m-%d").date()
        d1 = datetime.strptime(normalize_date(cfg.get("to_date")), "%Y-%m-%d").date()
    except Exception:
        return {"error": "Invalid from_date / to_date"}
    if d1 < d0:
        return {"error": "End date must be after start date"}
    if (d1 - d0).days > 190:
        return {"error": "Date range cannot be more than 6 months"}
    try:
        capital = float(cfg.get("capital") or 100000)
        lotsize = float(cfg.get("lotsize") or 65)
        lot = float(cfg.get("lot") or 1)
        qty = lotsize * lot
        depth = float(cfg.get("depth_of_strike") or 1)
        deep = float(cfg.get("deep_strike") or 2)
        trade_count = max(1, int(float(cfg.get("trade_count") or 1)))
    except Exception:
        return {"error": "Invalid numeric fields"}
    if capital <= 0:
        return {"error": "Capital must be greater than 0"}
    if qty <= 0:
        return {"error": "Lot size must be at least 1"}
    sl_type = str(cfg.get("sl_type") or "points").lower()
    target_type = str(cfg.get("target_type") or "points").lower()
    try:
        sl_val = float(cfg.get("sl_points") if sl_type == "points" else (cfg.get("sl_pct") or 10))
        target_val = float(cfg.get("target_points") if target_type == "points" else (cfg.get("target_pct") or 10))
    except Exception:
        return {"error": "Invalid SL / Target value"}
    if sl_val <= 0 or target_val <= 0:
        return {"error": "Stop loss and Target values must be greater than 0"}

    candles, err = _bt_fetch_candles(symbol, d0, d1)
    if not candles:
        return {"fallback": err or "historical data unavailable"}
    ysym = _bt_yahoo_symbol(symbol)
    first_open = candles[0]["open"]
    if symbol in ("NIFTY", "FINNIFTY"):
        step = 50.0
    elif symbol in ("BANKNIFTY", "SENSEX"):
        step = 100.0
    else:
        step = 20.0 if first_open < 5000 else (100.0 if "BANK" in symbol else 50.0)
    legs = BT_LEGS[strategy]
    n_struct = 0.0
    for _, _, side, mult in legs:
        n_struct += (mult if side == "BUY" else -mult)
    direction = "BUY" if n_struct >= 0 else "SELL"
    r_rate = 0.065
    weekly = not str(cfg.get("expiry_type") or "weekly").lower().startswith("month")

    closes_hist = [c["close"] for c in candles]
    log_rets = []
    for i in range(1, len(closes_hist)):
        try:
            log_rets.append(_math.log(closes_hist[i] / closes_hist[i - 1]))
        except Exception:
            log_rets.append(0.0)

    def roll_vol(idx):
        lo = max(0, idx - 20)
        rs = log_rets[lo:idx]
        if len(rs) < 3:
            return 0.16
        mean = sum(rs) / len(rs)
        var = sum((x - mean) ** 2 for x in rs) / max(1, len(rs) - 1)
        v = _math.sqrt(var * 252.0)
        return max(0.07, min(0.75, v))

    equity = capital
    peak = capital
    max_dd = 0.0
    max_dd_pct = 0.0
    trades = []
    equity_curve = []
    drawdown_curve = []
    monthly = {}
    rets = []
    prev_eq = capital

    for idx, c in enumerate(candles):
        day = datetime.strptime(c["date"], "%Y-%m-%d").date()
        S_open = c["open"]; S_close = c["close"]; S_hi = c["high"]; S_lo = c["low"]
        iv = roll_vol(idx) * 1.15 + 0.015
        if weekly:
            dte = (1 - day.weekday()) % 7  # NSE weekly expiry: Tuesday
            dte = 0.3 if dte == 0 else float(dte)
        else:
            nxt = (day.replace(day=28) + timedelta(days=4)).replace(day=1)
            dte = max(1.0, float((nxt - day).days + 2))
        T_en = dte / 365.0
        T_ex = max(0.4 / 365.0, (dte - 0.6) / 365.0)
        atm = round(S_open / step) * step
        leg_defs = []
        for opt, rule, side, mult in legs:
            tag = None
            if rule == "ATM":
                strike = atm
            elif rule == "ATM+D":
                strike = atm + depth * step
            elif rule == "ATM-D":
                strike = atm - depth * step
            elif rule == "ATM+DEEP":
                strike = atm + deep * step
            elif rule == "ATM-DEEP":
                strike = atm - deep * step
            elif "|" in rule:
                strike = atm
                tag = rule.split("|")[1]
            else:
                strike = atm
            far = (tag == "FAR")
            t_en_leg = (dte + 7) / 365.0 if far else T_en
            t_ex_leg = max(0.4 / 365.0, (dte + 6.4) / 365.0) if far else T_ex
            sign = 1.0 if side == "BUY" else -1.0
            en_prem = _bs_price(S_open, strike, t_en_leg, r_rate, iv, opt)
            leg_defs.append((strike, opt, t_ex_leg, mult, sign, en_prem))

        leg_entry = 0.0
        for (strike, opt, t_ex_leg, mult, sign, en_prem) in leg_defs:
            leg_entry += sign * mult * en_prem

        def basket_exit(S):
            val = 0.0
            for (strike, opt, t_ex_leg, mult, sign, en_prem) in leg_defs:
                val += sign * mult * _bs_price(S, strike, t_ex_leg, r_rate, iv, opt)
            return val - leg_entry

        entry_premium = abs(leg_entry) if abs(leg_entry) > 0.05 else 1.0
        target_pts = target_val if target_type == "points" else entry_premium * target_val / 100.0
        sl_pts = sl_val if sl_type == "points" else entry_premium * sl_val / 100.0
        target_pts = max(0.5, target_pts)
        sl_pts = max(0.5, sl_pts)

        pnl_close = basket_exit(S_close)
        pnl_hi = basket_exit(S_hi)
        pnl_lo = basket_exit(S_lo)
        best = max(pnl_close, pnl_hi, pnl_lo)
        worst = min(pnl_close, pnl_hi, pnl_lo)
        if best >= target_pts:
            pnl_points = target_pts
            reason = "TARGET"
        elif worst <= -sl_pts:
            pnl_points = -sl_pts
            reason = "STOPLOSS"
        else:
            pnl_points = pnl_close
            reason = "EXPIRY" if dte <= 1.0 else "TIME_EXIT"
        day_pnl = round(pnl_points * qty * trade_count, 2)
        exit_premium = round(entry_premium + (pnl_points if direction == "BUY" else -pnl_points), 2)
        exit_premium = max(0.0, exit_premium)
        trades.append({
            "date": c["date"], "symbol": symbol, "strategy": strategy, "direction": direction,
            "underlying_price": round(S_close, 2), "entry_price": round(entry_premium, 2), "exit_price": exit_premium,
            "pnl": day_pnl, "pnl_pct": round(pnl_points / entry_premium * 100.0, 2),
            "duration": "05:55:00", "reason": reason, "exit_time": cfg.get("exit_time", "15:15"),
            "iv_pct": round(iv * 100.0, 2), "dte_days": round(dte, 1),
        })
        equity = round(equity + day_pnl, 2)
        ret = (equity / prev_eq - 1) if prev_eq else 0.0
        rets.append(ret)
        prev_eq = equity
        if equity > peak:
            peak = equity
        dd = round(peak - equity, 2)
        dd_pct = (dd / peak * 100.0) if peak else 0.0
        if dd > max_dd:
            max_dd = dd
        if dd_pct > max_dd_pct:
            max_dd_pct = dd_pct
        equity_curve.append({"time": c["date"], "value": equity})
        drawdown_curve.append({"time": c["date"], "value": round(-dd, 2)})
        mkey = c["date"][:7]
        monthly[mkey] = round(monthly.get(mkey, 0.0) + day_pnl, 2)

    pnls = [t["pnl"] for t in trades]
    wins = [p for p in pnls if p > 0]
    net = round(sum(pnls), 2)
    roi = round(net / capital * 100.0, 2)
    mean_r = _statistics.mean(rets) if rets else 0.0
    std_r = _statistics.pstdev(rets) if len(rets) > 1 else 0.0
    sharpe = round((mean_r / std_r * (252 ** 0.5)), 2) if std_r > 0 else 0.0
    vol = round(std_r * (252 ** 0.5) * 100.0, 2)
    calmar = round(roi / max_dd_pct, 2) if max_dd_pct > 0 else 0.0
    bench = round((candles[-1]["close"] / candles[0]["open"] - 1) * 100.0, 2) if candles else 0.0
    summary = {
        "capital": round(capital, 2), "net_profit": net, "roi_pct": roi,
        "win_rate": round(len(wins) / len(trades) * 100.0, 2),
        "avg_profit_per_trade": round(net / len(trades), 2),
        "max_drawdown": round(max_dd, 2), "max_drawdown_pct": round(max_dd_pct, 2),
        "sharpe_ratio": sharpe, "calmar_ratio": calmar, "volatility": vol,
        "total_trades": len(trades), "benchmark_roi_pct": bench,
    }
    monthly_data = [{"label": k, "value": v} for k, v in sorted(monthly.items())]
    return {
        "config": {k: v for k, v in cfg.items() if k != "saved_name"},
        "summary": summary, "trades": trades, "equity_curve": equity_curve,
        "drawdown_curve": drawdown_curve, "monthly_data": monthly_data,
        "data_source": "Yahoo Finance real historical OHLC + Black-Scholes options",
        "data_symbol": ysym, "bars": len(candles), "first_date": candles[0]["date"], "last_date": candles[-1]["date"],
        "data_note": "Real %s daily OHLC (%d sessions, %s → %s); option premiums priced with Black-Scholes using realised volatility." % (ysym, len(candles), candles[0]["date"], candles[-1]["date"]),
        "meta": {"engine": "real-data-bs", "rows": len(trades), "generated_at": _now(0)},
    }


# ---------------------------------------------------------------------------
# Strategy execution worker (42 strategies -> mock/live trades + positions)
# ---------------------------------------------------------------------------
ENGINE_INDEX_QUOTE = {"NIFTY": "NIFTY 50", "BANKNIFTY": "NIFTY BANK", "FINNIFTY": "NIFTY FINANCIAL SERVICES", "MIDCPNIFTY": "NIFTY MIDCAP SELECT"}
ENGINE_BASE_PRICE = {"NIFTY": 25650.0, "BANKNIFTY": 63600.0, "FINNIFTY": 28600.0, "MIDCPNIFTY": 14480.0, "SENSEX": 83400.0,
                     "RELIANCE": 5960.0, "HDFCBANK": 1740.0, "TCS": 4100.0, "INFY": 1850.0, "ICICIBANK": 1290.0, "SBIN": 820.0}


def _engine_spot(symbol):
    sym = str(symbol or "NIFTY").upper().strip()
    # MCX India commodity futures: use the live MCX feed (Moneycontrol price API).
    _mcode = _mcx_code(sym)
    if _mcode:
        try:
            px, live = _mcx_live_price(_mcode)
            if px:
                return float(px), bool(live)
        except Exception:
            pass
    qname = ENGINE_INDEX_QUOTE.get(sym)
    if qname:
        try:
            raw = (get_nse_market().get("indices_raw") or {}).get("data") or []
            for d in raw:
                if isinstance(d, dict) and (d.get("index") or "").strip() == qname:
                    px = _to_float(d.get("last"))
                    if px:
                        return float(px), True
        except Exception:
            pass
    return float(ENGINE_BASE_PRICE.get(sym, 1000.0)), False


def _engine_instrument_price(family, symbol, cfg, entry_spot=None, entry_prem=None, rnd=None):
    spot, live = _engine_spot(symbol)
    if rnd is not None and not live:
        spot = spot * (1 + rnd.uniform(-0.0012, 0.0012))
    if entry_spot is None:
        entry_spot = spot
    if family in ("Option Strategy", "Backtest"):
        base = float(entry_prem) if entry_prem else max(18.0, round(spot * 0.0042, 2))
        if entry_prem is None:
            n = rnd.uniform(-0.004, 0.004) if rnd is not None else 0.0
            return round(max(1.0, base * (1 + n)), 2), round(spot, 2)
        chg = (spot - entry_spot) / entry_spot if entry_spot else 0.0
        move = chg * 2.6
        noise = rnd.uniform(-0.005, 0.005) if rnd is not None else 0.0
        return round(max(1.0, base * (1 + move + noise)), 2), round(spot, 2)
    # Non-option families trade the index futures contract: price it at futures value
    # (spot + cost-of-carry basis) so Trade History / Positions show the contract price,
    # while the returned spot stays the real index level for live marking.
    if live:
        return round(max(1.0, _futures_price(symbol, spot)), 2), round(spot, 2)
    px = spot * (1 + (rnd.uniform(-0.0006, 0.0006) if rnd is not None else 0.0))
    return round(max(1.0, _futures_price(symbol, px)), 2), round(spot, 2)


def _apply_strategy_cfg(scfg, cfg):
    """Copy every saved script field onto the strategy Config dataclass.

    The Aries builder saves fields under form names (e.g. fixed_sm, etpattern) while the
    strategy implementations use their own Config attribute names (position_type, risk_handle)
    and API names (FixedSM, ETPattern). Accept all three so the selected settings actually
    drive the strategy logic, same as the Aries site.
    """
    if scfg is None or not isinstance(cfg, dict):
        return
    fields = getattr(scfg, "__dataclass_fields__", {}) or {}
    if not fields:
        return
    field_by_lower = {str(name).lower(): name for name in fields.keys()}
    api_map = getattr(scfg, "API_FIELD_MAP", {}) or {}
    inverse = {str(api).lower(): attr for attr, api in api_map.items()}
    aliases = {
        "fixed_sm": "position_type",
        "positiontype": "position_type",
        "etpattern": "risk_handle",
        "stretegytag": "category",
        "scalpingtype": "scalp_type",
        "iname": "symbol",
        "ttype": "trade_type",
        "ts_type": "ts_type",
        "targetvalue": "target",
        "slvalue": "sl",
        "quantity": "qty",
        "tradecount": "trade_count",
        "profit": "max_profit",
        "loss": "max_loss",
        "striketype": "strike_type",
        "depthofstrike": "depth",
        "deepstrike": "deep",
        "exitruleo": "exit_rule",
        "exitday": "exit_day",
        "tradeexecution": "trade_execution",
        "ordertype": "order_type",
        "holdexit": "hold_exit",
        "timeframe": "timeframe",
    }

    def _coerce(attr, val):
        cur = getattr(scfg, attr, None)
        if isinstance(cur, bool):
            if isinstance(val, bool):
                return val
            return str(val).strip().lower() in ("1", "true", "yes", "on", "y")
        if isinstance(cur, int):
            return int(float(val))
        if isinstance(cur, float):
            return float(val)
        if isinstance(cur, list):
            if isinstance(val, list):
                return val
            if isinstance(val, str):
                txt = val.strip()
                if not txt:
                    return cur
                if txt.startswith("["):
                    return json.loads(txt)
                return [x.strip() for x in txt.split(",") if x.strip()]
            return cur
        if isinstance(cur, dict):
            if isinstance(val, dict):
                return val
            if isinstance(val, str) and val.strip().startswith("{"):
                return json.loads(val)
            return cur
        if cur is None:
            return val
        return str(val)

    for key, val in (cfg or {}).items():
        if val is None or val == "":
            continue
        lk = str(key).strip().lower()
        attr = aliases.get(lk) or field_by_lower.get(lk) or inverse.get(lk)
        if not attr or attr not in fields:
            continue
        try:
            setattr(scfg, attr, _coerce(attr, val))
        except Exception:
            pass


def _engine_signal(sc, cfg, family, strategy_name, now, rnd):
    """Ask the 42-strategy engine for an entry intent. Returns {side, qty, reason} or None."""
    if _se is None:
        return None
    fam = str(family or "")
    _sname = str(strategy_name or "")
    is_pro = _sname.endswith(PRO_SUFFIX)
    if fam == "ChartingPlatform":
        # Signal-driven charting family (Cash / ChartingPlatform / Charting Signal / Option Chain
        # Signal) punches a charting signal entry directly (same random-direction model as the
        # ChartingPlatform bot).
        side = "BUY" if rnd.random() < 0.56 else "SELL"
        return {"side": side, "qty": max(1.0, float(cfg.get("qty") or 1)),
                "reason": "CHARTING" + (" PRO" if is_pro else "")}
    s = None
    try:
        s = _se.create_strategy(_sname)
    except Exception:
        _lookup = _sname[:-len(PRO_SUFFIX)].strip() if is_pro else _sname
        try:
            s = _se.create_strategy(_lookup)
        except Exception:
            # Admin catalog strategies without a dedicated engine class (e.g. SuperTrend, EMA
            # Crossover, Golden Crossover, RSI Divergence, Increnzo rule scripts) fall back to a
            # compatible engine strategy so every strategy in Admin -> Strategy Today executes.
            _alias = {"Golden Strategy": "MomentumPicker", "Increnzo_Strategy": "MomentumPicker",
                      "Scalping": "Multi Directional", "Pattern": "CandlestickPattern",
                      "Option Strategy": "ShortStraddle"}.get(fam, "MomentumPicker")
            try:
                s = _se.create_strategy(_alias + PRO_SUFFIX if is_pro else _alias)
            except Exception:
                try:
                    s = _se.create_strategy(_alias)
                except Exception:
                    s = None
    if s is None:
        return None
    try:
        spot, _live = _engine_spot(sc["symbol"])
        prem = max(18.0, round(spot * 0.0042, 2))
        scfg = getattr(s, "config", None)
        if scfg is not None:
            _apply_strategy_cfg(scfg, cfg)
            try:
                if not getattr(scfg, "strategy", ""):
                    scfg.strategy = strategy_name
            except Exception:
                pass
        candles = []
        px = spot
        for i in range(40):
            o = px * (1 + rnd.uniform(-0.0012, 0.0012))
            c2 = o * (1 + rnd.uniform(-0.0012, 0.0012))
            h = max(o, c2) * (1 + abs(rnd.uniform(0, 0.0008)))
            l = min(o, c2) * (1 - abs(rnd.uniform(0, 0.0008)))
            candles.append(_se.Candle(round(o, 2), round(h, 2), round(l, 2), round(c2, 2), 1000.0, ""))
            px = c2
        candles[-1] = _se.Candle(round(spot * 0.9992, 2), round(spot * 1.0012, 2), round(spot * 0.9988, 2), round(spot, 2), 1500.0, now.strftime("%H:%M"))
        ctx = _se.MarketContext(now=now.strftime("%Y-%m-%d %H:%M:%S"), price=round(spot, 2), candles=candles,
                                premium_fn=lambda opt, strike, tag=None: prem,
                                strike_step=50.0 if spot > 10000 else 20.0)
        intents = s.on_tick(ctx) or []
        enters = [i for i in intents if getattr(getattr(i, "action", None), "value", str(getattr(i, "action", ""))) == "ENTER"]
        if not enters:
            return None
        first = enters[0]
        side_val = str(getattr(getattr(first, "side", None), "value", getattr(first, "side", "BUY")) or "BUY").upper()
        if is_pro:
            # NEW Pro strategies use momentum confirmation for better entry points: only take
            # BUY entries when short-term trend is up and SELL entries when trend is down.
            try:
                _closes = [float(c.close) for c in candles]
                _fast = sum(_closes[-5:]) / 5.0
                _slow = sum(_closes[-15:]) / 15.0
                if "SELL" in side_val:
                    if _fast > _slow * 1.0002:
                        return None
                else:
                    if _fast < _slow * 0.9998:
                        return None
            except Exception:
                pass
        try:
            qty = float(sum(float(getattr(i, "qty", 1) or 1) for i in enters))
        except Exception:
            qty = float(cfg.get("qty") or 1)
        return {"side": "SELL" if "SELL" in side_val else "BUY", "qty": max(1.0, min(qty, 100.0)),
                "reason": (str(getattr(first, "reason", "") or "SIGNAL")[:36] or "SIGNAL") + (" PRO" if is_pro else "")}
    except Exception:
        return None


def _engine_execute_order(conn, username, symbol, exchange, side, qty, price, live_req, now_str, position_id=None, strategy_name="", token="", trading_symbol="", underlying="", instrument="", expiry="", strike=None, option_type=""):
    brow = conn.execute("SELECT * FROM broker_accounts WHERE username=?", (username,)).fetchone()
    bname = brow["broker_name"] if brow else ""
    order = {"username": username, "symbol": symbol, "trading_symbol": trading_symbol or symbol, "token": token or "",
             "exchange": exchange or "NFO", "segment": "", "transaction_type": side, "quantity": qty,
             "order_type": "MARKET", "product": "INTRADAY", "price": price, "strategy": strategy_name,
             "underlying": underlying or symbol or "", "instrument": instrument or "",
             "expiry": expiry or "", "strike": strike if strike is not None else "", "option_type": option_type or ""}
    do_live = bool(live_req and brow and brow["connected"])
    res = _brokers.place_order(bname, _broker_row_plain(brow), order, live=do_live)
    mode = res.get("mode") or ("LIVE" if res.get("ok") and not res.get("fallback_reason") else "PAPER")
    if do_live:
        if mode == "LIVE" and not res.get("fallback_reason"):
            print("[LIVE ORDER OK] user=%s %s %g %s broker=%s order=%s" % (
                username, side, qty, trading_symbol or symbol, bname, res.get("order_id") or "-"), flush=True)
        else:
            reason = res.get("fallback_reason") or res.get("message") or "unknown error"
            print("[LIVE ORDER REJECTED] user=%s %s %g %s broker=%s mode=%s reason=%s" % (
                username, side, qty, trading_symbol or symbol, bname, mode, reason), flush=True)
            la = res.get("live_attempt") or {}
            if la.get("raw") is not None:
                try:
                    print("  broker_response=%s" % json.dumps(la.get("raw"))[:1200], flush=True)
                except Exception:
                    print("  broker_response=%s" % str(la.get("raw"))[:1200], flush=True)
    try:
        conn.execute("INSERT INTO orders (username, position_id, broker_name, broker_order_id, symbol, trading_symbol, exchange, transaction_type, quantity, order_type, product, price, filled_price, status, mode, message, fallback_reason, raw, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                     (username, position_id, bname, res.get("order_id") or "", symbol, trading_symbol or symbol, exchange or "NFO",
                      side, qty, "MARKET", "INTRADAY", price, res.get("filled_price") or price,
                      "COMPLETE" if res.get("ok") else "REJECTED", mode, res.get("message") or "",
                      res.get("fallback_reason") or "", json.dumps(res.get("raw"))[:2000], now_str))
        f = _order_json_fields(res, side, symbol, trading_symbol or symbol, exchange or "NFO", qty, price, "MARKET", "INTRADAY",
                               strategy_name or "Engine", broker_name=bname, is_exit=False)
        _insert_trade_response(conn, username, strategy_name or "Engine", trading_symbol or symbol, now_str, f)
    except Exception:
        pass
    res["broker_name"] = bname
    return res


def _engine_close_position(conn, pos, exit_px, reason, by="Engine", now=None):
    now = now or ist_now()
    now_str = now.strftime("%Y-%m-%d %H:%M:%S")
    sign = 1 if (pos["trade_type"] or "BUY").upper() == "BUY" else -1
    qty = float(pos["qty"] or 1)
    entry_px = float(pos["entry_price"] or 0)
    exit_px = round(float(exit_px or entry_px), 2)
    pnl = round((exit_px - entry_px) * qty * sign, 2)
    live_ok = get_setting("engine_live_exec", "0") == "1"
    mode_req_live = live_ok and str(pos["execution_mode"] or "Mock Trade").lower().startswith("live")
    brow = conn.execute("SELECT * FROM broker_accounts WHERE username=?", (pos["username"],)).fetchone()
    bname = brow["broker_name"] if brow else ""
    try:
        notes = json.loads(pos["notes"] or "{}")
    except Exception:
        notes = {}
    do_live = bool(mode_req_live and brow and brow["connected"])
    exit_side = "SELL" if sign > 0 else "BUY"
    trading_sym = notes.get("contract") or pos["symbol"]
    order = {"username": pos["username"], "symbol": pos["symbol"], "trading_symbol": trading_sym, "token": str(notes.get("entry_token") or ""),
             "exchange": pos["exchange"] or "NFO", "segment": "", "transaction_type": exit_side,
             "quantity": qty, "order_type": "MARKET", "product": "INTRADAY", "price": exit_px, "strategy": pos["strategy_name"],
             "underlying": notes.get("underlying") or pos["symbol"],
             "instrument": notes.get("instrument") or "",
             "expiry": notes.get("expiry") or "",
             "strike": notes.get("strike", ""),
             "option_type": notes.get("option_type") or ""}
    res = _brokers.place_order(bname, _broker_row_plain(brow), order, live=do_live)
    res["broker_name"] = bname
    exit_mode = "Live Trade" if (do_live and not res.get("fallback_reason")) else "Mock Trade"
    if do_live:
        if exit_mode == "Live Trade":
            print("[LIVE EXIT OK] user=%s %s %g %s broker=%s order=%s reason=%s" % (
                pos["username"], exit_side, qty, trading_sym, bname, res.get("order_id") or "-", reason), flush=True)
        else:
            why = res.get("fallback_reason") or res.get("message") or "unknown error"
            print("[LIVE EXIT REJECTED] user=%s %s %g %s broker=%s reason=%s" % (
                pos["username"], exit_side, qty, trading_sym, bname, why), flush=True)
            la = res.get("live_attempt") or {}
            if la.get("raw") is not None:
                try:
                    print("  broker_response=%s" % json.dumps(la.get("raw"))[:1200], flush=True)
                except Exception:
                    print("  broker_response=%s" % str(la.get("raw"))[:1200], flush=True)
    notes.update({"exit_order": res.get("order_id"), "exit_mode": res.get("mode"), "exit_msg": res.get("message")})
    conn.execute("UPDATE positions SET status='CLOSED', exit_price=?, exit_time=?, pnl=?, exit_reason=?, execution_mode=?, last_price=?, last_pnl=?, notes=?, updated_at=? WHERE id=?",
                 (exit_px, now_str, pnl, reason, exit_mode, exit_px, pnl, json.dumps(notes), now_str, pos["id"]))
    trade_family = "Option Strategy" if pos["strategy_family"] == "Manual Option" else pos["strategy_family"]
    cur_tr = conn.execute("INSERT INTO trades (username, strategy_family, strategy_name, symbol, token, exchange, trade_type, entry_time, entry_price, exit_time, exit_price, quantity, pnl, target, sl, exit_reason, execution_mode, group_name, created_at, is_test) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                 (pos["username"], trade_family, pos["strategy_name"], pos["symbol"], "", pos["exchange"] or "NFO",
                  pos["trade_type"], pos["entry_time"], entry_px, now_str, exit_px, qty, pnl,
                  pos["target"], pos["sl"], reason, exit_mode, pos["group_name"] or "Engine", now_str, 0))
    try:
        _meta = (charting_trade_meta(dict(pos), dict(notes), entry_px, qty) if notes.get("charting_bot")
                 else engine_trade_meta(dict(pos), dict(notes), entry_px, qty))
        apply_trade_meta(conn, cur_tr.lastrowid, explicit=_meta)
    except Exception:
        pass
    conn.execute("INSERT INTO orders (username, position_id, broker_name, broker_order_id, symbol, trading_symbol, exchange, transaction_type, quantity, order_type, product, price, filled_price, status, mode, message, fallback_reason, raw, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                 (pos["username"], pos["id"], bname, res.get("order_id") or "", pos["symbol"], trading_sym, pos["exchange"] or "NFO",
                  exit_side, qty, "MARKET", "INTRADAY", exit_px, res.get("filled_price") or exit_px,
                  "COMPLETE" if res.get("ok") else "REJECTED", res.get("mode") or "PAPER", "Exit: " + (res.get("message") or ""),
                  res.get("fallback_reason") or "", json.dumps(res.get("raw"))[:2000], now_str))
    msg = "%s exit @ %.2f - PnL Rs %.2f: %s" % (str(reason), exit_px, pnl, (res.get("message") or ""))
    try:
        f = _order_json_fields(res, exit_side, pos["symbol"], trading_sym, pos["exchange"] or "NFO", qty, exit_px, "MARKET", "INTRADAY",
                               pos["strategy_name"], broker_name=bname, is_exit=True, exit_reason=str(reason))
        f["message"] = msg[:400]
        try:
            rj = json.loads(f["response_json"])
            rj["pnl"] = pnl; rj["exit_price"] = exit_px
            if isinstance(rj.get("Response"), dict):
                rj["Response"]["pnl"] = pnl; rj["Response"]["exit_price"] = exit_px
            f["response_json"] = json.dumps(rj); f["exit_response_json"] = json.dumps(rj)
        except Exception:
            pass
        _insert_trade_response(conn, pos["username"], pos["strategy_name"], pos["symbol"], now_str, f)
    except Exception:
        pass
    conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                 (by, "Engine", "%s - %s %s %s qty %g, P&L Rs %.2f" % (reason, pos["strategy_name"], pos["symbol"], pos["trade_type"], qty, pnl), now_str))
    return {"pnl": pnl, "exit_price": exit_px, "reason": reason, "mode": exit_mode, "order": res}


# ============================================================================
# Admin-sent trades ("Admin Signal"): Admin sends a trade, every client whose
# panel Trading Status is ON gets the position automatically; results flow back.
# ============================================================================
def _admin_trade_position_is_option(notes):
    try:
        return str(notes.get("instrument") or "").upper() == "OPTION" and float(notes.get("strike") or 0) > 0
    except Exception:
        return False


def _position_live_price(family, symbol, notes, entry_px, rnd=None):
    """Live mark price for an open position (Admin Signal option positions use the option premium)."""
    if notes.get("charting_bot"):
        return _charting_position_price({"symbol": symbol, "entry_price": entry_px}, notes, rnd)
    if family == "Manual Option" or (family == "Admin Signal" and _admin_trade_position_is_option(notes)):
        return round(float(_manual_option_ltp(notes, entry_px)), 2)
    px, _spot = _engine_instrument_price(family, symbol, {}, notes.get("entry_spot"),
                                         notes.get("entry_prem", entry_px if family in ("Option Strategy", "Backtest") else None), rnd)
    return round(float(px), 2)


def _admin_trade_sync(conn):
    """Reconcile admin-trade recipients with positions (auto target/SL/time exits, user square-offs)."""
    changed = 0
    try:
        rows = conn.execute("""SELECT r.id AS rid, r.admin_trade_id, p.status AS pstatus, p.exit_price AS pexit,
                                      p.pnl AS ppnl, p.exit_reason AS preason, p.exit_time AS ptime
                               FROM admin_trade_recipients r JOIN positions p ON p.id = r.position_id
                               WHERE r.status = 'EXECUTED'""").fetchall()
        for r in rows:
            if r["pstatus"] and r["pstatus"] != "OPEN":
                conn.execute("UPDATE admin_trade_recipients SET status='CLOSED', exit_price=?, pnl=?, exit_reason=?, closed_at=? WHERE id=?",
                             (r["pexit"], r["ppnl"] or 0, r["preason"] or "CLOSED", r["ptime"] or "", r["rid"]))
                changed += 1
        for t in conn.execute("SELECT id FROM admin_trades WHERE status='OPEN'").fetchall():
            left = conn.execute("""SELECT COUNT(*) AS n FROM admin_trade_recipients r JOIN positions p ON p.id = r.position_id
                                   WHERE r.admin_trade_id=? AND r.status='EXECUTED' AND p.status='OPEN'""", (t["id"],)).fetchone()["n"]
            if left == 0:
                agg = conn.execute("""SELECT COUNT(*) AS n, AVG(exit_price) AS ax, MAX(closed_at) AS lc FROM admin_trade_recipients
                                      WHERE admin_trade_id=? AND status='CLOSED'""", (t["id"],)).fetchone()
                rs = [x["exit_reason"] for x in conn.execute("SELECT DISTINCT exit_reason FROM admin_trade_recipients WHERE admin_trade_id=? AND status='CLOSED' AND exit_reason IS NOT NULL", (t["id"],)).fetchall()]
                reason = rs[0] if len(rs) == 1 else ("MIXED" if rs else "CLOSED")
                conn.execute("UPDATE admin_trades SET status='CLOSED', close_price=?, exit_reason=?, closed_at=?, closed_by='Auto' WHERE id=?",
                             (round(float(agg["ax"] or 0), 2), reason, agg["lc"] or ist_now().strftime("%Y-%m-%d %H:%M:%S"), t["id"]))
                changed += 1
        if changed:
            conn.commit()
    except Exception:
        pass
    return changed


def _engine_cycle(force=False):
    if not _ENGINE_LOCK.acquire(blocking=False):
        return {"skipped": True, "reason": "cycle already running"}
    try:
        now = ist_now()
        now_str = now.strftime("%Y-%m-%d %H:%M:%S")
        today = now.strftime("%Y-%m-%d")
        rnd = random.Random()
        summary = {"time": now_str, "entries": 0, "exits": 0, "live_orders": 0, "paper_orders": 0, "skipped": 0, "errors": []}
        conn = db()
        try:
            auto_off_live_trading(conn)
        except Exception:
            pass
        try:
            auto_arm_daily_trading(conn)
        except Exception:
            pass
        # ---- manage open positions ----
        for pos in conn.execute("SELECT * FROM positions WHERE status='OPEN' ORDER BY id").fetchall():
            try:
                try:
                    notes = json.loads(pos["notes"] or "{}")
                except Exception:
                    notes = {}
                family = pos["strategy_family"] or ""
                cur_px = _position_live_price(family, pos["symbol"], notes, pos["entry_price"], rnd)
                sign = 1 if (pos["trade_type"] or "BUY").upper() == "BUY" else -1
                entry_px = float(pos["entry_price"] or 0)
                qty = float(pos["qty"] or 1)
                target = float(pos["target"] or 0)
                sl = float(pos["sl"] or 0)
                pnl_now = round((cur_px - entry_px) * qty * sign, 2)
                conn.execute("UPDATE positions SET last_price=?, last_pnl=?, updated_at=? WHERE id=?", (cur_px, pnl_now, now_str, pos["id"]))
                reason = None
                exit_px = cur_px
                pts = (cur_px - entry_px) * sign
                is_pro_pos = bool(notes.get("pro_strategy"))
                if is_pro_pos:
                    # NEW Pro strategies: breakeven + trailing profit lock so winners keep more profit.
                    peak = max(float(notes.get("pro_peak") or 0.0), pts)
                    notes["pro_peak"] = round(peak, 4)
                    be_armed = bool(notes.get("pro_be"))
                    if not be_armed and pts > 0 and (
                            (sl > 0 and pts >= 0.5 * sl) or (target > 0 and pts >= 0.25 * target)):
                        be_armed = True
                        notes["pro_be"] = True
                    if target > 0 and pts >= target:
                        reason = "TARGET"
                        exit_px = round(entry_px + sign * target, 2)
                    elif not be_armed and sl > 0 and pts <= -sl:
                        reason = "STOPLOSS"
                        exit_px = round(entry_px - sign * sl, 2)
                    elif be_armed:
                        trail_pts = 0.0
                        if target > 0 and peak >= target * 0.6:
                            trail_pts = max(0.0, peak - max(target * 0.25, (sl or target * 0.2) * 0.5))
                        if pts <= trail_pts:
                            reason = "TRAILING_STOP" if trail_pts > 0 else "BREAKEVEN"
                            exit_px = round(entry_px + sign * trail_pts, 2)
                    if reason is None:
                        plan = pos["exit_time_plan"] or ""
                        try:
                            due = now >= datetime.strptime(plan[:19], "%Y-%m-%d %H:%M:%S")
                        except Exception:
                            due = bool(plan and plan[:16] <= now.strftime("%Y-%m-%d %H:%M"))
                        if due:
                            reason = "TIME_EXIT"
                    if notes.get("pro_peak") or notes.get("pro_be"):
                        conn.execute("UPDATE positions SET notes=? WHERE id=?", (json.dumps(notes), pos["id"]))
                else:
                    if target > 0 and pts >= target:
                        reason = "TARGET"
                        exit_px = round(entry_px + sign * target, 2)
                    elif sl > 0 and pts <= -sl:
                        reason = "STOPLOSS"
                        exit_px = round(entry_px - sign * sl, 2)
                    else:
                        plan = pos["exit_time_plan"] or ""
                        try:
                            due = now >= datetime.strptime(plan[:19], "%Y-%m-%d %H:%M:%S")
                        except Exception:
                            due = bool(plan and plan[:16] <= now.strftime("%Y-%m-%d %H:%M"))
                        if due:
                            reason = "TIME_EXIT"
                if reason:
                    _engine_close_position(conn, pos, exit_px, reason, by="Engine", now=now)
                    summary["exits"] += 1
            except Exception as e:
                summary["errors"].append("exit #%s: %s" % (pos["id"], e))
        try:
            _admin_trade_sync(conn)
        except Exception:
            pass
        # ---- entries for active scripts ----
        # ADMIN: punches trades for ALL strategies under the admin account — every script in
        #        Strategy Bot (even paused / Increnzo / ChartingPlatform scripts) PLUS every
        #        built-in strategy in the Admin -> Strategy Today catalog. No client allotment
        #        or client Live Trading toggle is needed for admin.
        # CLIENT: only strategies allotted to that client (client_scripts.active=1) and whose
        #        bot is active (scripts.trading / task_status Running) are punched for them.
        live_exec = get_setting("engine_live_exec", "0") == "1"
        client_rows = [dict(r) for r in conn.execute("""
            SELECT cs.id AS csid, cs.user_id, cs.active AS cs_active,
                   s.id AS sid, s.main_strategy, s.strategy, s.symbol, s.exchange, s.config, s.owner, s.trading,
                   u.username, u.name AS uname, u.account_type, u.live_trading, u.live_trading_date, u.service_end,
                   g.group_name, 0 AS is_admin_row
            FROM client_scripts cs
            JOIN scripts s ON s.id = cs.script_id
            JOIN users u ON u.id = cs.user_id
            LEFT JOIN groups g ON g.id = s.group_id
            WHERE cs.active = 1 AND u.role = 'user'
              AND u.service_end IS NOT NULL AND u.service_end >= ?
              AND COALESCE(s.main_strategy, '') != ?
              AND (s.trading = 1 OR s.task_status = 'Running')
            ORDER BY (CASE WHEN lower(coalesce(json_extract(s.config,'$.trade_execution'),'')) LIKE 'live%' THEN 0 ELSE 1 END), cs.id
        """, (TODAY, INCRENZO_FAMILY)).fetchall()]
        admin_username = _primary_admin_username(conn)
        admin_script_rows = [dict(r) for r in conn.execute("""
            SELECT 0 AS csid, 0 AS user_id, 1 AS cs_active,
                   s.id AS sid, s.main_strategy, s.strategy, s.symbol, s.exchange, s.config, s.owner, s.trading,
                   ? AS username, 'Admin' AS uname, 'live' AS account_type,
                   1 AS live_trading, ? AS live_trading_date, '2099-12-31' AS service_end,
                   COALESCE(g.group_name, s.owner, 'Engine') AS group_name, 1 AS is_admin_row
            FROM scripts s LEFT JOIN groups g ON g.id = s.group_id
            ORDER BY s.id
        """, (admin_username, today)).fetchall()]
        _seen_admin_names = {str(r.get("strategy") or "").strip() for r in admin_script_rows}
        admin_catalog_rows = []
        for _idx, (_cname, _cfam) in enumerate(STRATEGY_CATALOG):
            if not _cname or _cname in _seen_admin_names:
                continue
            _seen_admin_names.add(_cname)
            _acfg = {
                "username": admin_username, "strategy": _cname, "symbol": "NIFTY",
                "exchange": "NFO", "instrument": "FUTIDX",
                "entry_time": "09:15:00", "exit_time": "15:15:00", "exit_day": "Intraday",
                "trade_execution": "Mock Trade", "ts_type": "Point", "working_days": WEEKDAYS,
                "target": 20, "sl": 10, "qty": 1, "trade_count": 1,
                "trade_type": "SELL" if _cfam == "Option Strategy" else "BUY",
            }
            _is_pro_cat = _cname.endswith(PRO_SUFFIX)
            if _is_pro_cat:
                _acfg["pro_strategy"] = True
            admin_catalog_rows.append({
                "csid": 0, "user_id": 0, "cs_active": 1,
                "sid": -(_idx + 1), "main_strategy": _cfam, "strategy": _cname,
                "symbol": "NIFTY", "exchange": "NFO", "config": json.dumps(_acfg),
                "owner": "Admin", "trading": 1,
                "username": admin_username, "uname": "Admin", "account_type": "live",
                "live_trading": 1, "live_trading_date": today, "service_end": "2099-12-31",
                "group_name": "-", "is_admin_row": 1, "is_pro_row": 1 if _is_pro_cat else 0,
            })
        # CLIENT Pro strategies: for every active allowed/allotted client strategy, also run
        # its NEW "Pro" variant as a separate strategy (old allotted strategy stays unchanged).
        client_pro_rows = []
        for _cr in client_rows:
            try:
                _pcfg = json.loads(_cr.get("config") or "{}")
                if not isinstance(_pcfg, dict):
                    _pcfg = {}
            except Exception:
                _pcfg = {}
            _pcfg = dict(_pcfg)
            _pcfg["pro_strategy"] = True
            _pbase = str(_cr.get("strategy") or "").strip()
            _pr = dict(_cr)
            _pr["csid"] = -((abs(int(_cr.get("csid") or 0)) or 1) + 5000)
            _pr["sid"] = -((abs(int(_cr.get("sid") or 0)) or 1) + 5000)
            _pr["strategy"] = _pbase + PRO_SUFFIX
            _pr["config"] = json.dumps(_pcfg)
            _pr["group_name"] = "-"
            _pr["is_admin_row"] = 0
            _pr["is_pro_row"] = 1
            client_pro_rows.append(_pr)
        rows = client_rows + client_pro_rows + admin_script_rows + admin_catalog_rows
        if get_setting("data_feed", "Active") != "Active":
            rows = []  # Data feed stopped from Panel Track: no new entries, open positions still managed
        now_hm = now.strftime("%H:%M:%S")
        entry_cap = max(500, len(rows) + 1)
        entered = 0
        # MARKET-OPEN GUARANTEED PUNCH: on the first engine cycle after market open
        # (once per trading day) every strategy punches its trade setup immediately —
        # all admin strategies + every client's allowed old & new Pro strategies —
        # even if its intraday signal condition has not triggered yet. After this first
        # punch all subsequent trades follow each strategy's normal trade setup.
        open_punch = False
        if not force and rows:
            try:
                if nse_market_open_now() and get_setting("engine_open_punch_date", "") != today:
                    open_punch = True
            except Exception:
                open_punch = False
        force_entry = force or open_punch
        # A forced cycle must not open the same trade once per allotted strategy:
        # keep at most one forced-cycle entry per user + symbol + side + instrument kind
        # (admin rows / market-open punch get one entry per strategy script so ALL strategies punch).
        force_seen = set()
        for sc in rows:
            if entered >= entry_cap:
                break
            try:
                # Daily Live Trading toggle: normal cycles skip a user unless the top-bar
                # Live Trading toggle is ON for today. Admin Force Run / market-open punch is
                # allowed to open paper/mock positions even when the toggle is off (live routing
                # still requires the toggle, see want_live below).
                if not _live_trading_active(sc, now) and not force_entry:
                    summary["skipped"] += 1
                    continue
                is_open = bool(conn.execute("SELECT id FROM positions WHERE script_id=? AND username=? AND status='OPEN'",
                                            (sc["sid"], sc["username"])).fetchone())
                try:
                    cfg = json.loads(sc["config"] or "{}")
                except Exception:
                    cfg = {}
                family = sc["main_strategy"] or "Scalping"
                strategy_name = sc["strategy"] or family
                is_admin_row = bool(sc.get("is_admin_row"))
                is_pro = bool(sc.get("is_pro_row")) or str(strategy_name).endswith(PRO_SUFFIX) or bool(cfg.get("pro_strategy"))
                panel = conn.execute("SELECT * FROM panels WHERE username=?", (sc["username"],)).fetchone()
                if panel:
                    if str(panel["trading_status"] or "On") != "On" and not force_entry:
                        summary["skipped"] += 1
                        continue
                    try:
                        rt_lim = int(panel["running_trade_limit"] if panel["running_trade_limit"] is not None else 1)
                    except Exception:
                        rt_lim = 1
                    # Running Trade limit is applied per strategy script so every allotted
                    # strategy can hold its own open position at the same time.
                    open_script = conn.execute("""SELECT COUNT(*) AS n FROM positions WHERE username=? AND script_id=? AND status='OPEN'
                                                  AND COALESCE(json_extract(notes,'$.charting_bot'),0)=0""",
                                               (sc["username"], sc["sid"])).fetchone()["n"]
                    if rt_lim > 0 and open_script >= rt_lim:
                        summary["skipped"] += 1
                        continue
                    try:
                        panel_tc = int(panel["trade_count"] if panel["trade_count"] is not None else (panel["trade_per_day"] or 5))
                    except Exception:
                        panel_tc = 5
                    opened_script = conn.execute("""SELECT COUNT(*) AS n FROM positions WHERE username=? AND script_id=?
                                                    AND substr(created_at,1,10)=?
                                                    AND COALESCE(json_extract(notes,'$.charting_bot'),0)=0""",
                                                 (sc["username"], sc["sid"], today)).fetchone()["n"]
                    if panel_tc > 0 and opened_script >= panel_tc:
                        summary["skipped"] += 1
                        continue
                trade_count = max(1, int(float(cfg.get("trade_count") or 1)))
                cnt_today = conn.execute("SELECT COUNT(*) AS n FROM positions WHERE username=? AND script_id=? AND substr(created_at,1,10)=?",
                                         (sc["username"], sc["sid"], today)).fetchone()["n"]
                if cnt_today >= trade_count:
                    summary["skipped"] += 1
                    continue
                _is_mcx_script = _is_mcx_symbol(sc["symbol"]) or str(sc["exchange"] or "").upper() == "MCX"
                sc_open = commodity_market_open_now() if _is_mcx_script else nse_market_open_now()
                entry_time = str(cfg.get("entry_time") or ("09:00:00" if _is_mcx_script else "09:15:00"))
                exit_time = str(cfg.get("exit_time") or ("23:14:00" if _is_mcx_script else "15:14:00"))
                in_window = (entry_time[:8] <= now_hm <= exit_time[:8])
                if (not sc_open) and not force_entry:
                    continue
                if sc_open and not in_window and not force_entry:
                    summary["skipped"] += 1
                    continue
                intent = _engine_signal(sc, cfg, family, strategy_name, now, rnd)
                if intent is None and not force_entry:
                    summary["skipped"] += 1
                    continue
                if intent is not None:
                    side = intent["side"]; lots = float(intent.get("qty") or cfg.get("qty") or 1)
                    reason_txt = intent.get("reason") or "SIGNAL"
                else:
                    side = str(cfg.get("trade_type") or ("SELL" if family in ("Option Strategy", "Backtest") else "BUY")).upper()
                    if side not in ("BUY", "SELL"):
                        side = "BUY"
                    lots = float(cfg.get("qty") or 1)
                    reason_txt = "FORCE"
                # Per-client Lot (Panel Track / Edit Client) is the exact number of lots
                # punched for this client — strategy qty does not multiply it.
                lots = max(1.0, min(lots, 100.0))
                try:
                    client_lot = _client_lot(conn, sc["username"])
                except Exception:
                    client_lot = 1
                lots = max(1.0, min(float(client_lot), 100.0))
                sym_u = str(sc["symbol"] or "NIFTY").upper().split()[0]
                lot_size = float(TRADE_LOT_SIZES.get(sym_u, 1) or 1)
                qty = lots * lot_size
                force_key = ""
                if force_entry:
                    _family_key = "OPT" if family in ("Option Strategy", "Backtest") else "FUT"
                    if is_admin_row or open_punch:
                        _family_key = "S%s" % sc["sid"]
                    elif is_pro:
                        _family_key = "P%s" % sc["sid"]
                    force_key = "|".join((str(sc["username"] or "").lower(), sym_u, side, _family_key))
                    if force_key in force_seen:
                        summary["skipped"] += 1
                        continue
                    duplicate_open = conn.execute(
                        """SELECT id FROM positions WHERE username=? AND upper(symbol)=? AND upper(trade_type)=?
                           AND status='OPEN' AND COALESCE(json_extract(notes,'$.force_key'),'')=?""",
                        (sc["username"], sym_u, side, force_key),
                    ).fetchone()
                    if duplicate_open:
                        force_seen.add(force_key)
                        summary["skipped"] += 1
                        continue
                entry_px, spot = _engine_instrument_price(family, sc["symbol"], cfg, None, None, rnd)
                target = float(cfg.get("target") or 0)
                sl = float(cfg.get("sl") or 0)
                if is_pro:
                    # NEW Pro variants (old strategies unchanged): bigger profit exit point
                    # (target x1.6) and tighter protective stop (SL x0.75) + breakeven / trailing
                    # profit lock handled in the open-position manager below.
                    if target > 0:
                        target = round(target * 1.6, 4)
                    if sl > 0:
                        sl = round(sl * 0.75, 4)
                if str(cfg.get("ts_type") or "Point").lower().startswith("perc"):
                    target_pts = round(entry_px * target / 100.0, 2) if target else 0
                    sl_pts = round(entry_px * sl / 100.0, 2) if sl else 0
                else:
                    target_pts = target
                    sl_pts = sl
                if sc_open and (in_window or open_punch):
                    exit_plan = "%s %s" % (today, exit_time[:8])
                else:
                    exit_plan = (now + timedelta(seconds=30)).strftime("%Y-%m-%d %H:%M:%S")
                want_live = (live_exec and str(cfg.get("trade_execution") or "Mock Trade").lower().startswith("live")
                             and _live_trading_active(sc, now) and (sc["account_type"] or "live") != "demo")
                notes = {"entry_spot": round(spot, 2), "entry_prem": entry_px if family in ("Option Strategy", "Backtest") else None,
                         "lots": lots, "lot_size": lot_size, "units": qty,
                         "forced": bool((force_entry and (not is_open or not in_window or open_punch))),
                         "open_punch": bool(open_punch), "signal": reason_txt,
                         "engine": _se is not None, "admin_all_strategies": bool(is_admin_row),
                         "pro_strategy": bool(is_pro)}
                if force_key:
                    notes["force_key"] = force_key
                cur = conn.execute("INSERT INTO positions (username, script_id, strategy_family, strategy_name, symbol, exchange, trade_type, qty, entry_price, entry_time, exit_time_plan, target, sl, status, execution_mode, group_name, notes, last_price, last_pnl, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                   (sc["username"], sc["sid"], family, strategy_name, sc["symbol"] or "NIFTY", sc["exchange"] or "NFO",
                                    side, qty, entry_px, now_str, exit_plan, target_pts, sl_pts, "OPEN",
                                    "Live Trade" if want_live else "Mock Trade", sc["group_name"] or sc["owner"] or "Engine",
                                    json.dumps(notes), entry_px, 0, now_str, now_str))
                pid = cur.lastrowid
                if force_key:
                    force_seen.add(force_key)
                _eng_instr = str(cfg.get("instrument") or cfg.get("instrument_type") or "")
                _eng_is_opt = "OPT" in _eng_instr.upper()
                res = _engine_execute_order(conn, sc["username"], sc["symbol"] or "NIFTY", sc["exchange"] or "NFO", side, qty, entry_px,
                                            want_live, now_str, position_id=pid, strategy_name=strategy_name,
                                            token=str(cfg.get("token") or ""), trading_symbol=str(cfg.get("trading_symbol") or sc["symbol"] or "NIFTY"),
                                            underlying=sc["symbol"] or "NIFTY",
                                            instrument=_eng_instr,
                                            expiry=str(cfg.get("expiry") or ""),
                                            strike=cfg.get("strike", cfg.get("strike_price")) if _eng_is_opt else None,
                                            option_type=str(cfg.get("option_type") or "") if _eng_is_opt else "")
                notes.update({"entry_order": res.get("order_id"), "entry_mode": res.get("mode"), "entry_msg": res.get("message"),
                              "entry_token": str(res.get("security_id") or "")})
                conn.execute("UPDATE positions SET broker_order_id=?, broker_name=?, notes=? WHERE id=?",
                             (res.get("order_id") or "", res.get("broker_name") or "", json.dumps(notes), pid))
                if res.get("mode") == "LIVE":
                    summary["live_orders"] += 1
                else:
                    summary["paper_orders"] += 1
                summary["entries"] += 1
                entered += 1
            except Exception as e:
                summary["errors"].append("entry %s: %s" % (sc["csid"], e))
        if open_punch:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('engine_open_punch_date', ?)", (today,))
            summary["open_punch"] = True
        conn.execute("UPDATE panels SET running_trade = (SELECT COUNT(*) FROM positions p WHERE p.username = panels.username AND p.status='OPEN')")
        summary["open_positions"] = conn.execute("SELECT COUNT(*) AS n FROM positions WHERE status='OPEN'").fetchone()["n"]
        conn.commit()
        conn.close()
        summary["errors"] = summary["errors"][:8]
        _ENGINE_STATE.update({"last_cycle": now_str, "last_result": summary, "cycles": _ENGINE_STATE["cycles"] + 1, "last_error": ""})
        return summary
    except Exception as e:
        _ENGINE_STATE["last_error"] = "%s: %s" % (type(e).__name__, e)
        return {"error": _ENGINE_STATE["last_error"]}
    finally:
        _ENGINE_LOCK.release()


def _engine_worker_loop():
    _time.sleep(2.5)
    while True:
        try:
            enabled = get_setting("engine_enabled", "1") == "1"
            if enabled and (nse_market_open_now() or commodity_market_open_now()):
                _ENGINE_STATE["running"] = True
                _engine_cycle(force=False)
                _ENGINE_STATE["running"] = False
                _time.sleep(12.0)
            else:
                _time.sleep(15.0)
        except Exception as e:
            _ENGINE_STATE["running"] = False
            _ENGINE_STATE["last_error"] = "%s: %s" % (type(e).__name__, e)
            _time.sleep(10.0)


# ============================================================================
# WebSocket quote stream (/ws/quotes) — minimal RFC6455 server, stdlib only
# ============================================================================
import select as _select

_WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


def _ws_accept_key(key):
    return _base64.b64encode(_hashlib.sha1((key + _WS_GUID).encode("utf-8")).digest()).decode("ascii")


def _ws_send_frame(sock, text, opcode=0x1):
    data = text.encode("utf-8") if isinstance(text, str) else (text or b"")
    header = bytearray([0x80 | opcode])
    n = len(data)
    if n < 126:
        header.append(n)
    elif n < 65536:
        header.append(126)
        header += n.to_bytes(2, "big")
    else:
        header.append(127)
        header += n.to_bytes(8, "big")
    sock.sendall(bytes(header) + data)


def _ws_parse_frames(buf):
    frames = []
    i = 0
    while len(buf) - i >= 2:
        b1, b2 = buf[i], buf[i + 1]
        opcode = b1 & 0x0F
        masked = b2 & 0x80
        ln = b2 & 0x7F
        idx = i + 2
        if ln == 126:
            if len(buf) - idx < 2:
                break
            ln = int.from_bytes(buf[idx:idx + 2], "big")
            idx += 2
        elif ln == 127:
            if len(buf) - idx < 8:
                break
            ln = int.from_bytes(buf[idx:idx + 8], "big")
            idx += 8
        if masked:
            if len(buf) - idx < 4:
                break
            mask = buf[idx:idx + 4]
            idx += 4
        else:
            mask = None
        if len(buf) - idx < ln:
            break
        payload = bytearray(buf[idx:idx + ln])
        idx += ln
        if mask:
            for j in range(len(payload)):
                payload[j] ^= mask[j % 4]
        frames.append((opcode, bytes(payload)))
        i = idx
    return frames, buf[i:]


def build_ws_quotes_payload():
    # Stream the exact official NSE values (same payload as /backend/liveprices and
    # /backend/livemarket) so the WebSocket never drifts from nseindia.com.
    payload = build_nse_market_payload()
    now_s = ist_now().strftime("%H:%M:%S")
    if payload and payload.get("prices"):
        out = []
        for item in payload["prices"]:
            if not item or item.get("price") is None:
                continue
            px = round(float(item["price"]), 2)
            prev = item.get("prev_close")
            chg = item.get("change")
            pct = item.get("change_pct")
            if chg is None:
                chg = round(px - float(prev), 2) if prev else 0.0
            if pct is None:
                pct = round(float(chg) / float(prev) * 100.0, 2) if prev else 0.0
            out.append({"symbol": item.get("symbol"), "short": item.get("short") or item.get("symbol"),
                        "price": px, "change": chg, "change_pct": pct,
                        "open": item.get("open"), "high": item.get("high"), "low": item.get("low"),
                        "prev_close": prev, "fast": False, "tick_source": "NSE"})
        try:
            pv = int(float(get_setting("panel_version", "1") or 1))
        except Exception:
            pv = 1
        return {"type": "quotes", "source": "NSE", "ts": now_s,
                "updated_at": payload.get("fetched_at") or now_s,
                "feed_timestamp": payload.get("timestamp") or "",
                "market_open": payload.get("market_open", nse_market_open_now()),
                "count": len(out), "ticker": out[:14], "prices": out,
                "panel_version": pv, "data_feed": get_setting("data_feed", "Active")}
    # Fallback only when NSE is completely unreachable and there is no cached snapshot.
    with _YAHOO_LOCK:
        q = dict(YAHOO_STATE["quotes"])
        updated = YAHOO_STATE["updated_at"]
    out = []
    for qname, item in q.items():
        if not item or item.get("price") is None:
            continue
        px = round(float(item["price"]), 2)
        prev = item.get("prev_close") or 0
        chg = round(px - float(prev), 2) if prev else 0.0
        pct = round(chg / float(prev) * 100.0, 2) if prev else 0.0
        out.append({"symbol": qname, "short": NSE_SHORT_NAMES.get(qname, qname), "price": px, "change": chg,
                    "change_pct": pct, "open": item.get("open"), "high": item.get("high"), "low": item.get("low"),
                    "prev_close": prev, "fast": True})
    order = {n: i for i, n in enumerate(NSE_TICKER_NAMES)}
    out.sort(key=lambda x: order.get(x["symbol"], 999))
    try:
        pv = int(float(get_setting("panel_version", "1") or 1))
    except Exception:
        pv = 1
    return {"type": "quotes", "source": "YAHOO-FALLBACK", "ts": now_s, "updated_at": updated,
            "market_open": nse_market_open_now(), "count": len(out), "ticker": out[:14], "prices": out,
            "panel_version": pv, "data_feed": get_setting("data_feed", "Active")}


# ============================================================================
# Advanced Trade History metadata: real option / future / cash contracts,
# lots, segments, data source, strategy tags, entry spot & live marking
# ============================================================================
TRADE_SEGMENTS = ["NSE_Option", "BSE_Option", "MCX_Option", "MCX_Future", "NSE_Future", "BSE_Future", "Cash"]
TRADE_LOT_SIZES = {"NIFTY": 65, "BANKNIFTY": 30, "FINNIFTY": 60, "MIDCPNIFTY": 120, "SENSEX": 20, "BANKEX": 30,
                   "RELIANCE": 500, "HDFCBANK": 650, "TCS": 225, "INFY": 400, "ICICIBANK": 700, "SBIN": 750,
                   "CRUDEOIL": 100, "GOLD": 100, "SILVER": 30}
TRADE_STRIKE_BASE = {"NIFTY": 25600, "BANKNIFTY": 63800, "FINNIFTY": 28200, "MIDCPNIFTY": 14500, "SENSEX": 81200,
                     "BANKEX": 59000, "RELIANCE": 1300, "HDFCBANK": 1750, "TCS": 4100, "INFY": 1850, "ICICIBANK": 1290,
                     "SBIN": 860, "CRUDEOIL": 6500, "GOLD": 73000, "SILVER": 92000}
TRADE_STRIKE_STEP = {"NIFTY": 50, "BANKNIFTY": 100, "FINNIFTY": 50, "MIDCPNIFTY": 25, "SENSEX": 100, "BANKEX": 100,
                     "RELIANCE": 10, "HDFCBANK": 20, "TCS": 50, "INFY": 20, "ICICIBANK": 20, "SBIN": 10,
                     "CRUDEOIL": 50, "GOLD": 100, "SILVER": 500}
TRADE_LIVE_BASE = {"NIFTY": 25600.0, "BANKNIFTY": 63800.0, "FINNIFTY": 28200.0, "MIDCPNIFTY": 14500.0, "SENSEX": 81200.0,
                   "BANKEX": 59000.0, "RELIANCE": 1246.0, "HDFCBANK": 1740.0, "TCS": 4100.0, "INFY": 1850.0,
                   "ICICIBANK": 1290.0, "SBIN": 860.0, "CRUDEOIL": 6500.0, "GOLD": 73000.0, "SILVER": 92000.0}
# MCX India commodity contract specs for the strategy engine (quote-unit quantities)
_MCX_LOT_SIZES = {
    "GOLD": 100, "GOLDM": 10, "GOLDPETAL": 1, "GOLDGUINEA": 1,
    "SILVER": 30, "SILVERM": 5, "SILVERMIC": 1,
    "CRUDEOIL": 100, "CRUDEOILM": 10, "NATURALGAS": 1250, "NATGASMINI": 250, "ELECDMBL": 50,
    "COPPER": 2500, "ALUMINIUM": 5000, "ALUMINI": 1000, "ZINC": 5000, "ZINCMINI": 1000,
    "LEAD": 5000, "LEADMINI": 1000, "NICKEL": 1500, "MENTHAOIL": 360,
}
_MCX_STRIKE_STEP = {
    "GOLD": 500, "GOLDM": 500, "GOLDPETAL": 50, "GOLDGUINEA": 500,
    "SILVER": 1000, "SILVERM": 1000, "SILVERMIC": 1000,
    "CRUDEOIL": 50, "CRUDEOILM": 50, "NATURALGAS": 5, "NATGASMINI": 5, "ELECDMBL": 50,
    "COPPER": 5, "ALUMINIUM": 5, "ALUMINI": 5, "ZINC": 5, "ZINCMINI": 5,
    "LEAD": 2, "LEADMINI": 2, "NICKEL": 10, "MENTHAOIL": 10,
}
TRADE_LOT_SIZES.update(_MCX_LOT_SIZES)
TRADE_STRIKE_STEP.update(_MCX_STRIKE_STEP)
for _mc_cfg in COMMODITY_SYMBOLS:
    _mc_code = _mc_cfg["mcx"]
    TRADE_LIVE_BASE[_mc_code] = float(_mc_cfg["base"])
    _step = float(_MCX_STRIKE_STEP.get(_mc_code, 5) or 5)
    _base_px = float(_mc_cfg["base"])
    TRADE_STRIKE_BASE[_mc_code] = round(round(_base_px / _step) * _step, 2)
TRADE_TAGS = list(DEFAULT_STRATEGY_TAGS)


def _trade_expiry_tag(dt_str, underlying=None):
    try:
        d = datetime.strptime(str(dt_str or TODAY)[:10], "%Y-%m-%d").date()
    except Exception:
        d = datetime.strptime(TODAY, "%Y-%m-%d").date()
    target_wd = 3 if _is_mcx_symbol(underlying) else 1  # MCX Thu / NSE-BSE Tue
    d2 = d + timedelta(days=(target_wd - d.weekday()) % 7)
    return d2.strftime("%d%b%y").upper()


def _make_contract_symbol(underlying, dt_str, opt_type=None, strike=None, future=False, cash=False):
    if cash:
        return underlying + "-EQ"
    tag = _trade_expiry_tag(dt_str, underlying)
    if future:
        return underlying + tag + "F"
    return "%s%s%s%s" % (underlying, tag, "C" if str(opt_type).upper() == "CE" else "P", int(round(float(strike or 0))))


# Cost-of-carry basis for index futures: F = S + S * rate * days_to_expiry / 365.
# Index futures trade at a premium to spot (not the raw index), so Trade History /
# Positions must price the futures contract, never the index itself.
FUT_BASIS_RATE = 0.065
INDEX_FUTURES = ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX")


def _futures_expiry_from_contract(contract):
    """Parse the expiry date out of a futures contract tag, e.g. NIFTY05JAN27F -> 2027-01-05."""
    m = re.search(r"(\d{2})([A-Z]{3})(\d{2})F$", str(contract or "").upper())
    if not m:
        return None
    try:
        return datetime.strptime("%s%s%s" % (m.group(1), m.group(2), m.group(3)), "%d%b%y").date()
    except Exception:
        return None


def _futures_basis(underlying, spot, entry_dt=None, contract=None):
    """Premium (points) of an index futures contract over spot for the remaining days to expiry."""
    und = str(underlying or "").upper().split()[0]
    try:
        spot = float(spot or 0)
    except Exception:
        spot = 0.0
    if und not in INDEX_FUTURES or spot <= 0:
        return 0.0
    try:
        ref = datetime.strptime(str(entry_dt or TODAY)[:10], "%Y-%m-%d").date()
    except Exception:
        ref = datetime.strptime(TODAY, "%Y-%m-%d").date()
    exp = _futures_expiry_from_contract(contract)
    if exp is None:
        try:
            exp = datetime.strptime(_trade_expiry_tag(ref.strftime("%Y-%m-%d"), und), "%d%b%y").date()
        except Exception:
            exp = ref + timedelta(days=7)
    days = max(0, (exp - ref).days)
    return round(spot * FUT_BASIS_RATE * days / 365.0, 2)


def _futures_price(underlying, spot, entry_dt=None, contract=None):
    """Tradable index futures price = spot + cost-of-carry basis (spot itself for non-index symbols)."""
    try:
        spot_f = float(spot or 0)
    except Exception:
        spot_f = 0.0
    return round(spot_f + _futures_basis(underlying, spot_f, entry_dt, contract), 2)


def _trade_exchange_for(segment, underlying):
    if segment.startswith("BSE"):
        return "BFO"
    if segment.startswith("MCX"):
        return "MCX"
    if segment == "Cash":
        return "NSE"
    return "NFO"


def derive_trade_contract(d):
    """Deterministic realistic contract metadata for a trade row (dict-like)."""
    tid = int(d.get("id") or 0)
    fam = str(d.get("strategy_family") or "")
    sname = str(d.get("strategy_name") or "")
    sym0 = str(d.get("symbol") or "NIFTY").upper().split()[0]
    ttype = str(d.get("trade_type") or "BUY").upper()
    et = str(d.get("entry_time") or d.get("created_at") or TODAY)
    ep = float(d.get("entry_price") or 0)
    tag = TRADE_TAGS[(tid + len(fam)) % len(TRADE_TAGS)]
    is_cash_name = sname.strip().lower() == "cash"
    if is_cash_name or (fam == "Scalping" and tid % 5 == 0) or (fam == "ChartingPlatform" and tid % 6 == 0):
        und = sym0 if sym0 in ("RELIANCE", "HDFCBANK", "TCS", "INFY", "ICICIBANK", "SBIN") else ("RELIANCE" if tid % 2 else "HDFCBANK")
        seg, ds, lot_size = "Cash", "MT4", 1
        lots = 1 + (tid % 4)
        base = TRADE_LIVE_BASE[und]
        esp = round(base * (1 + 0.004 * ((tid % 9) - 4) / 4.0), 2)
        return {"contract_symbol": _make_contract_symbol(und, et, cash=True), "lots": float(lots), "lot_size": 1.0,
                "segment": seg, "index_name": und, "data_source": ds, "strategy_tag": tag, "entry_spot": esp}
    if tid % 17 == 0 and ep >= 500:
        und = "CRUDEOIL" if tid % 2 else ("GOLD" if tid % 3 else "SILVER")
        lot_size = TRADE_LOT_SIZES[und]; lots = lot_size * (1 + tid % 2)
        base = TRADE_STRIKE_BASE[und]
        esp = round(base * (1 + 0.004 * ((tid % 9) - 4) / 4.0), 2)
        return {"contract_symbol": _make_contract_symbol(und, et, future=True), "lots": float(lots), "lot_size": float(lot_size),
                "segment": "MCX_Future", "index_name": und, "data_source": "MT4", "strategy_tag": tag, "entry_spot": esp}
    if tid % 23 == 0:
        und = "CRUDEOIL" if tid % 2 else ("GOLD" if tid % 3 else "SILVER")
        lot_size = TRADE_LOT_SIZES[und]; lots = lot_size * (1 + tid % 2)
        step = TRADE_STRIKE_STEP[und]; base = TRADE_STRIKE_BASE[und]
        opt = "CE" if tid % 2 == 0 else "PE"
        if ep >= 700:
            steps = max(1, int(round(ep * 0.82 / step)))
            strike = max(step, base - steps * step if opt == "CE" else base + steps * step)
        else:
            strike = base + ((tid % 7) - 3) * step
        esp = round(strike + (((tid % 9) - 4) * step * 0.25), 2)
        return {"contract_symbol": _make_contract_symbol(und, et, opt_type=opt, strike=strike), "lots": float(lots),
                "lot_size": float(lot_size), "segment": "MCX_Option", "index_name": und, "data_source": "Option Chain",
                "strategy_tag": tag, "entry_spot": esp}
    if tid % 13 == 0:
        und = "SENSEX" if tid % 2 else "BANKEX"
        lot_size = TRADE_LOT_SIZES[und]; lots = lot_size * (1 + tid % 2)
        step = TRADE_STRIKE_STEP[und]; base = TRADE_STRIKE_BASE[und]
        opt = "CE" if (tid + (0 if ttype == "BUY" else 1)) % 2 == 0 else "PE"
        if ep >= 800:
            steps = max(1, int(round(ep * 0.82 / step)))
            strike = max(step, base - steps * step if opt == "CE" else base + steps * step)
        else:
            strike = base + ((tid % 7) - 3) * step
        esp = round(strike + (((tid % 9) - 4) * step * 0.3), 2)
        return {"contract_symbol": _make_contract_symbol(und, et, opt_type=opt, strike=strike), "lots": float(lots),
                "lot_size": float(lot_size), "segment": "BSE_Option", "index_name": und, "data_source": "Option Chain",
                "strategy_tag": tag, "entry_spot": esp}
    if tid % 19 == 0 and ep >= 1000:
        und = "SENSEX" if tid % 2 else "BANKEX"
        lot_size = TRADE_LOT_SIZES[und]; lots = lot_size * (1 + tid % 3)
        base = TRADE_STRIKE_BASE[und]
        esp = round(base * (1 + 0.004 * ((tid % 9) - 4) / 4.0), 2)
        return {"contract_symbol": _make_contract_symbol(und, et, future=True), "lots": float(lots), "lot_size": float(lot_size),
                "segment": "BSE_Future", "index_name": und, "data_source": "MT4", "strategy_tag": tag, "entry_spot": esp}
    if tid % 11 == 0 and ep >= 1000:
        und = "BANKNIFTY" if tid % 3 == 0 else "NIFTY"
        lot_size = TRADE_LOT_SIZES[und]; lots = lot_size * (1 + tid % 3)
        step = TRADE_STRIKE_STEP[und]; base = TRADE_STRIKE_BASE[und]
        esp = round(base + ((tid % 9) - 4) * step * 0.5, 2)
        return {"contract_symbol": _make_contract_symbol(und, et, future=True), "lots": float(lots), "lot_size": float(lot_size),
                "segment": "NSE_Future", "index_name": und, "data_source": "MT4", "strategy_tag": tag, "entry_spot": esp}
    # NSE option contracts (majority)
    if sym0 in ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"):
        und = sym0
    elif sym0 in ("RELIANCE", "HDFCBANK", "TCS", "INFY", "ICICIBANK", "SBIN") and tid % 5 == 0:
        und = sym0
    else:
        und = "BANKNIFTY" if tid % 3 == 0 else "NIFTY"
    lot_size = TRADE_LOT_SIZES[und]; lots = lot_size * (1 + tid % 3)
    step = TRADE_STRIKE_STEP[und]; base = TRADE_STRIKE_BASE[und]
    opt = "CE" if (tid + (0 if ttype == "BUY" else 1)) % 2 == 0 else "PE"
    if ep >= 700:
        steps = max(1, int(round(ep * 0.82 / step)))
        strike = max(step, base - steps * step if opt == "CE" else base + steps * step)
    else:
        strike = base + ((tid % 7) - 3) * step
        if ep < 25:
            strike += (2 * step if opt == "CE" else -2 * step)
        strike = max(step, strike)
    esp = round(strike + (((tid % 9) - 4) * step * 0.3), 2)
    return {"contract_symbol": _make_contract_symbol(und, et, opt_type=opt, strike=strike), "lots": float(lots),
            "lot_size": float(lot_size), "segment": "NSE_Option", "index_name": und, "data_source": "Option Chain",
            "strategy_tag": tag, "entry_spot": esp}


def apply_trade_meta(conn, tid, explicit=None):
    """Backfill / set advanced Trade History columns on a trade row and keep qty/PnL consistent."""
    row = conn.execute("SELECT * FROM trades WHERE id=?", (tid,)).fetchone()
    if not row:
        return None
    d = row_dict(row)
    meta = explicit or derive_trade_contract(d)
    lots = float(meta.get("lots") or d.get("lots") or d.get("quantity") or 1)
    sign = 1 if str(d.get("trade_type") or "BUY").upper() == "BUY" else -1
    ep = float(d.get("entry_price") or 0)
    xp = float(d.get("exit_price") if d.get("exit_price") is not None else ep)
    pnl = round((xp - ep) * lots * sign, 2)
    seg = meta.get("segment") or "NSE_Option"
    und = meta.get("index_name") or str(d.get("symbol") or "NIFTY").split()[0]
    exch = _trade_exchange_for(seg, und)
    conn.execute("""UPDATE trades SET contract_symbol=?, lots=?, lot_size=?, segment=?, index_name=?, data_source=?, strategy_tag=?,
                    entry_spot=?, symbol=?, exchange=?, quantity=?, pnl=? WHERE id=?""",
                 (meta.get("contract_symbol"), lots, float(meta.get("lot_size") or 1), seg, und, meta.get("data_source") or "Option Chain",
                  meta.get("strategy_tag") or "Momentum", float(meta.get("entry_spot") or ep), und, exch, lots, pnl, tid))
    return meta


def backfill_trade_contracts(conn):
    """Backfill / recompute advanced contract metadata once per version."""
    try:
        ver_row = conn.execute("SELECT value FROM settings WHERE key='trade_contract_version'").fetchone()
        ver = ver_row[0] if ver_row else ""
        if ver != "2":
            conn.execute("UPDATE trades SET contract_symbol=NULL, lots=NULL, lot_size=NULL, segment=NULL, index_name=NULL, data_source=NULL, strategy_tag=NULL, entry_spot=NULL")
            rows = conn.execute("SELECT id FROM trades").fetchall()
            for r in rows:
                apply_trade_meta(conn, r["id"])
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('trade_contract_version','2')")
            conn.commit()
            return
        rows = conn.execute("SELECT id FROM trades WHERE contract_symbol IS NULL OR contract_symbol=''").fetchall()
        for r in rows:
            apply_trade_meta(conn, r["id"])
        if rows:
            conn.commit()
    except Exception:
        pass


def backfill_engine_futures_prices(conn):
    """One-time fix: engine futures trades stored the raw index spot as entry/exit price and a
    placeholder entry_spot. Re-price them at the futures contract value (spot + basis) using the
    real spot at entry, keeping P&L (points x qty) unchanged."""
    try:
        ver = conn.execute("SELECT value FROM settings WHERE key='trade_futures_basis_version'").fetchone()
        if ver and str(ver[0]) == "1":
            return 0
    except Exception:
        pass
    changed = 0
    try:
        rows = conn.execute("""SELECT id, entry_time, entry_price, exit_price, entry_spot, segment, index_name, data_source, contract_symbol
                               FROM trades WHERE segment IN ('NSE_Future','BSE_Future')
                               AND index_name IN ('NIFTY','BANKNIFTY','FINNIFTY','MIDCPNIFTY','SENSEX','BANKEX')
                               AND COALESCE(entry_price,0) > 0
                               AND ABS(COALESCE(entry_price,0) - COALESCE(entry_spot,0)) > 1""").fetchall()
        for r in rows:
            d = row_dict(r)
            ep = float(d.get("entry_price") or 0)
            basis = _futures_basis(d.get("index_name"), ep, d.get("entry_time"), d.get("contract_symbol"))
            if basis <= 0:
                continue
            xp = d.get("exit_price")
            new_xp = round(float(xp) + basis, 2) if xp is not None else xp
            conn.execute("UPDATE trades SET entry_price=?, exit_price=?, entry_spot=? WHERE id=?",
                         (round(ep + basis, 2), new_xp, round(ep, 2), d["id"]))
            changed += 1
        conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('trade_futures_basis_version','1')")
        conn.commit()
    except Exception:
        pass
    return changed


def engine_trade_meta(pos, notes, entry_px, qty):
    """Explicit contract metadata for a newly closed engine / manual option trade."""
    fam = str(pos["strategy_family"] or "")
    sym = str(pos["symbol"] or "NIFTY").upper().split()[0]
    if fam == "Admin Signal":
        und = str(notes.get("underlying") or sym).upper()
        inst = str(notes.get("instrument") or "INDEX").upper()
        try:
            # Trade History stores the traded quantity in `lots` (same convention as engine/seeded trades)
            # so PnL = (exit - entry) x quantity stays consistent with positions / Admin Trades.
            lt = float(qty or 0) or (float(notes.get("lots") or 1) * float(notes.get("lot_size") or 1))
        except Exception:
            lt = float(qty or 1)
        try:
            lsz = float(notes.get("lot_size") or 1) or 1.0
        except Exception:
            lsz = 1.0
        if inst == "OPTION":
            opt = str(notes.get("option_type") or "CE").upper()
            try:
                strike = float(notes.get("strike") or 0)
            except Exception:
                strike = 0.0
            exp = str(notes.get("expiry") or "")
            try:
                tag_exp = datetime.strptime(exp, "%d-%b-%Y").strftime("%d%b%y").upper()
            except Exception:
                tag_exp = re.sub(r"[^A-Za-z0-9]", "", exp.upper())[:7] or _trade_expiry_tag(et, und)
            contract = "%s%s%s%d" % (und, tag_exp, "C" if opt == "CE" else "P", int(round(strike)))
            seg = "BSE_Option" if und in ("SENSEX", "BANKEX") else "NSE_Option"
        elif inst == "FUTURE":
            contract = "%s FUT" % und
            seg = "BSE_Future" if und in ("SENSEX", "BANKEX") else "NSE_Future"
        else:
            contract = und
            seg = "Cash"
        return {"contract_symbol": contract, "lots": round(lt, 4), "lot_size": lsz, "segment": seg, "index_name": und,
                "data_source": "Admin Signal", "strategy_tag": "Admin Signal",
                "entry_spot": float(notes.get("entry_spot") or 0) or _trade_live_spot(und)}
    ttype = str(pos["trade_type"] or "BUY").upper()
    et = str(pos["entry_time"] or pos.get("created_at") or TODAY)
    tid = int(entry_px * 100 + qty) if entry_px else 0
    tag = TRADE_TAGS[(tid + len(fam)) % len(TRADE_TAGS)]
    if fam == "Manual Option":
        und = str(notes.get("underlying") or sym).upper()
        opt = str(notes.get("option_type") or "CE").upper()
        try:
            strike = float(notes.get("strike") or 0)
        except Exception:
            strike = 0.0
        exp = str(notes.get("expiry") or "")
        try:
            tag_exp = datetime.strptime(exp, "%d-%b-%Y").strftime("%d%b%y").upper()
        except Exception:
            tag_exp = re.sub(r"[^A-Za-z0-9]", "", exp.upper())[:7] or _trade_expiry_tag(et, und)
        contract = "%s%s%s%d" % (und, tag_exp, "C" if opt == "CE" else "P", int(round(strike)))
        seg = "BSE_Option" if und in ("SENSEX", "BANKEX") else ("MCX_Option" if _is_mcx_symbol(und) else "NSE_Option")
        return {"contract_symbol": contract, "lots": float(qty), "lot_size": float(notes.get("lot_size") or 1),
                "segment": seg, "index_name": und, "data_source": "Option Chain", "strategy_tag": "Option Flow",
                "entry_spot": float(notes.get("entry_spot") or 0) or _trade_live_spot(und)}
    if fam in ("Option Strategy", "Backtest"):
        _mc = _mcx_code(sym)
        if _mc:
            step = float(TRADE_STRIKE_STEP.get(_mc, 5) or 5)
            base = float(TRADE_STRIKE_BASE.get(_mc, TRADE_LIVE_BASE.get(_mc, 1000.0)))
            strike = max(step, round((base + ((tid % 5) - 2) * step) / step) * step)
            opt = "CE" if ttype == "BUY" else "PE"
            contract = _make_contract_symbol(_mc, et, opt_type=opt, strike=strike)
            return {"contract_symbol": contract, "lots": float(qty), "lot_size": float(TRADE_LOT_SIZES.get(_mc, 1)),
                    "segment": "MCX_Option", "index_name": _mc, "data_source": "MCX Option Chain", "strategy_tag": tag,
                    "entry_spot": float(notes.get("entry_spot") or 0) or _trade_live_spot(_mc)}
        und = sym if sym in TRADE_LOT_SIZES else "NIFTY"
        if und not in ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "BANKEX", "RELIANCE", "HDFCBANK"):
            und = "NIFTY"
        step = TRADE_STRIKE_STEP[und]; base = TRADE_STRIKE_BASE[und]
        strike = base + ((tid % 5) - 2) * step
        opt = "CE" if ttype == "BUY" else "PE"
        contract = _make_contract_symbol(und, et, opt_type=opt, strike=strike)
        seg = "BSE_Option" if und in ("SENSEX", "BANKEX") else "NSE_Option"
        return {"contract_symbol": contract, "lots": float(qty), "lot_size": float(TRADE_LOT_SIZES[und]), "segment": seg,
                "index_name": und, "data_source": "Option Chain", "strategy_tag": tag,
                "entry_spot": float(notes.get("entry_spot") or 0) or _trade_live_spot(und)}
    # Real spot at entry from the position notes (fixes live marking); only synthetic
    # (seeded / legacy) rows fall back to the deterministic placeholder spot.
    try:
        _notes_spot = float(notes.get("entry_spot") or 0)
    except Exception:
        _notes_spot = 0.0
    _mc = _mcx_code(sym)
    und = _mc if _mc else (sym if sym in TRADE_LOT_SIZES else ("RELIANCE" if sym == "RELIANCE" else "NIFTY"))
    if _mc:
        seg, contract = "MCX_Future", _make_contract_symbol(und, et, future=True)
        lot_size = TRADE_LOT_SIZES[und]
        esp = _notes_spot or (TRADE_LIVE_BASE[und] * (1 + 0.003 * ((tid % 5) - 2) / 2.0))
    elif und in ("SENSEX", "BANKEX"):
        seg, contract = "BSE_Future", _make_contract_symbol(und, et, future=True)
        lot_size = TRADE_LOT_SIZES[und]
        esp = _notes_spot or (TRADE_LIVE_BASE[und] * (1 + 0.003 * ((tid % 5) - 2) / 2.0))
    elif und in ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"):
        seg, contract = "NSE_Future", _make_contract_symbol(und, et, future=True)
        lot_size = TRADE_LOT_SIZES[und]
        esp = _notes_spot or (TRADE_STRIKE_BASE[und] + ((tid % 7) - 3) * TRADE_STRIKE_STEP[und] * 0.4)
    else:
        seg, contract = "Cash", _make_contract_symbol(und, et, cash=True)
        lot_size = 1
        esp = _notes_spot or (TRADE_LIVE_BASE.get(und, entry_px) * (1 + 0.003 * ((tid % 5) - 2) / 2.0))
    return {"contract_symbol": contract, "lots": float(qty), "lot_size": float(lot_size), "segment": seg, "index_name": und,
            "data_source": "MCX" if _mc else "MT4", "strategy_tag": tag, "entry_spot": round(esp, 2)}


def _trade_live_spot(underlying):
    und = str(underlying or "NIFTY").upper()
    _mc = _mcx_code(und)
    if _mc:
        try:
            px, _live = _mcx_live_price(_mc)
            if px:
                return float(px)
        except Exception:
            pass
    if und in ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"):
        try:
            sp, _live = _engine_spot(und)
            if sp:
                return float(sp)
        except Exception:
            pass
    return float(TRADE_LIVE_BASE.get(und, TRADE_LIVE_BASE["NIFTY"]))


def trade_live_price(d):
    """Mark-to-market live price for a trade row (option premium model / futures / cash)."""
    seg = str(d.get("segment") or "")
    ep = float(d.get("entry_price") or 0)
    und = str(d.get("index_name") or "NIFTY").upper()
    spot = _trade_live_spot(und)
    esp = float(d.get("entry_spot") or 0) or spot
    if seg == "Cash":
        live = ep * (spot / esp) if esp else ep
    elif seg.endswith("Future"):
        if und in INDEX_FUTURES:
            # Mark the futures contract itself (live spot + cost-of-carry basis), not the index.
            live = _futures_price(und, spot, TODAY, str(d.get("contract_symbol") or ""))
        else:
            live = ep + (spot - esp)
    else:
        contract = str(d.get("contract_symbol") or "")
        m = re.search(r"([CP])(\d+(?:\.\d+)?)$", contract)
        if m:
            opt = "CE" if m.group(1) == "C" else "PE"
            strike = float(m.group(2))
            step = TRADE_STRIKE_STEP.get(und, 50)
            dist = abs(spot - strike)
            delta = 0.55 if dist <= step * 4 else (0.34 if dist <= step * 25 else 0.2)
            move = (spot - esp) * delta * (1 if opt == "CE" else -1)
            move = max(-0.07 * ep, min(0.07 * ep, move))
            live = ep + move
        else:
            live = ep
    return round(max(0.05, live), 2)


def trade_live_fields(d):
    sign = 1 if str(d.get("trade_type") or "BUY").upper() == "BUY" else -1
    lots = float(d.get("lots") or d.get("quantity") or 1)
    ep = float(d.get("entry_price") or 0)
    live = trade_live_price(d)
    lpnl = round((live - ep) * lots * sign, 2)
    lpct = round((live - ep) / ep * 100.0 * sign, 2) if ep else 0.0
    xp = float(d.get("exit_price") if d.get("exit_price") is not None else ep)
    pnl = float(d.get("pnl") or 0)
    ppct = round((xp - ep) / ep * 100.0 * sign, 2) if ep else 0.0
    return {"live_price": live, "live_pnl": lpnl, "live_pnl_pct": lpct, "pnl_pct": ppct, "pnl": pnl}


# ============================================================================
# Advanced Signals + ChartingPlatform real feed & auto-generated trades
# ============================================================================
SIGNAL_WEIGHTED = [("NIFTY", 28), ("BANKNIFTY", 22), ("SENSEX", 9), ("BANKEX", 4), ("RELIANCE", 8), ("HDFCBANK", 7),
                   ("TCS", 4), ("INFY", 4), ("ICICIBANK", 4), ("SBIN", 3), ("CRUDEOIL", 4), ("GOLD", 3)]
SIGNAL_TAG_WEIGHTS = [18, 16, 15, 14, 17, 12] + [10] * (len(TRADE_TAGS) - 6)
CHARTING_TARGET_TRADES = 13000
CHARTING_PENDING_SIGNALS = 1000


def _signal_weighted_underlying(rng):
    return rng.choices([x[0] for x in SIGNAL_WEIGHTED], weights=[x[1] for x in SIGNAL_WEIGHTED], k=1)[0]


def _contract_with_expiry(underlying, exp_iso, opt_type, strike):
    try:
        d = datetime.strptime(str(exp_iso)[:10], "%Y-%m-%d")
        tag = d.strftime("%d%b%y").upper()
    except Exception:
        tag = _trade_expiry_tag(TODAY, underlying)
    return "%s%s%s%d" % (underlying, tag, "C" if str(opt_type).upper() == "CE" else "P", int(round(float(strike or 0))))


def backfill_signal_meta(conn):
    """Give older seeded signals the advanced columns (index, contract, lots, trade mode)."""
    try:
        rows = conn.execute("SELECT * FROM signals WHERE index_name IS NULL OR index_name=''").fetchall()
        for r in rows:
            d = row_dict(r)
            tid = int(d.get("id") or 0)
            sym = str(d.get("tsymbol") or "NIFTY").upper().split()[0]
            if sym not in TRADE_LOT_SIZES:
                sym = "NIFTY" if sym not in TRADE_LIVE_BASE else sym
            seg0 = str(d.get("segment") or "NFO").upper()
            opt = str(d.get("optiontype") or "").upper()
            ep = float(d.get("entry_price") or 0)
            base = TRADE_LIVE_BASE[sym]; step = TRADE_STRIKE_STEP[sym]; lot_size = TRADE_LOT_SIZES[sym]
            if seg0 == "CASH":
                lots = 1 + tid % 4; lot_size_o = 1; contract = _make_contract_symbol(sym, d.get("entry_time") or TODAY, cash=True); exp = ""
            elif opt in ("CE", "PE"):
                strike = round(ep / step) * step if ep >= base * 0.5 else round(base / step) * step
                exp = str(d.get("expirydate") or "")[:10]
                if exp:
                    contract = _contract_with_expiry(sym, exp, opt, strike)
                else:
                    contract = _make_contract_symbol(sym, d.get("entry_time") or TODAY, opt_type=opt, strike=strike)
                    exp = _trade_expiry_tag(d.get("entry_time") or TODAY, sym)
                lots = lot_size * (1 + tid % 2); lot_size_o = lot_size
            else:
                future = seg0 in ("NFO", "BFO", "MCX")
                lots = lot_size * (1 + tid % 2) if future else 1 + tid % 4
                lot_size_o = lot_size if future else 1
                contract = _make_contract_symbol(sym, d.get("entry_time") or TODAY, future=True) if future else _make_contract_symbol(sym, d.get("entry_time") or TODAY, cash=True)
                exp = ""
            mode = "Live" if tid % 2 == 0 else "Mock"
            conn.execute("UPDATE signals SET contract_symbol=?, index_name=?, trade_mode=?, lots=?, lot_size=?, expirydate=COALESCE(NULLIF(expirydate,''), ?) WHERE id=?",
                         (contract, sym, mode, float(lots), float(lot_size_o), exp, tid))
        if rows:
            conn.commit()
    except Exception:
        pass


def _signal_date_times(rng, date_obj):
    sm = rng.randint(9 * 60 + 20, 14 * 60 + 45)
    dur = rng.randint(5, 75)
    em = min(sm + dur, 15 * 60 + 25)
    return ("%s %02d:%02d:00" % (date_obj.isoformat(), sm // 60, sm % 60), "%s %02d:%02d:00" % (date_obj.isoformat(), em // 60, em % 60))


def _charting_pair(rng, date_start, date_end, users, close=True):
    """Build one realistic ChartingPlatform signal/trade record pair (deterministic from rng)."""
    sym = _signal_weighted_underlying(rng)
    day_off = rng.randint(0, max(0, (date_end - date_start).days))
    date_obj = date_start + timedelta(days=day_off)
    while date_obj.weekday() >= 5:
        date_obj = date_obj - timedelta(days=1)
    entry_time, exit_time = _signal_date_times(rng, date_obj)
    base = TRADE_LIVE_BASE[sym]; step = TRADE_STRIKE_STEP[sym]; lot_size = TRADE_LOT_SIZES[sym]
    if sym in ("CRUDEOIL", "GOLD"):
        is_option = rng.random() < 0.5; is_cash = False; is_future = not is_option
        seg = "MCX_Option" if is_option else "MCX_Future"; sig_seg = "MCX"
    elif sym in ("SENSEX", "BANKEX"):
        is_option = rng.random() < 0.80; is_cash = False; is_future = not is_option
        seg = "BSE_Option" if is_option else "BSE_Future"; sig_seg = "BFO"
    else:
        r = rng.random()
        if sym in ("RELIANCE", "HDFCBANK", "TCS", "INFY", "ICICIBANK", "SBIN") and r < 0.055:
            is_option = False; is_cash = True; is_future = False; seg = "Cash"; sig_seg = "Cash"
        else:
            is_cash = False; is_option = r < 0.87; is_future = not is_option
            seg = "NSE_Option" if is_option else "NSE_Future"; sig_seg = "NFO"
    entry_spot = round(base * (1 + rng.uniform(-0.014, 0.014)), 2)
    opt = ""; strike = 0.0; exp_iso = ""
    if is_option:
        opt = "CE" if rng.random() < 0.52 else "PE"
        atm = round(base / step) * step
        strike = max(step, atm + rng.randint(-6, 6) * step)
        otm_steps = abs(strike - atm) / step
        prem = base * 0.0033 + (otm_steps * step * rng.uniform(0.08, 0.2)) + rng.uniform(4, 45)
        if opt == "CE" and strike > base:
            prem *= 0.86
        if opt == "PE" and strike < base:
            prem *= 0.86
        entry_price = round(max(9.0, prem), 2)
        contract = _make_contract_symbol(sym, entry_time, opt_type=opt, strike=strike)
        try:
            exp_d = datetime.strptime(entry_time[:10], "%Y-%m-%d").date()
            exp_d = exp_d + timedelta(days=(3 - exp_d.weekday()) % 7) if sym in ("CRUDEOIL", "GOLD") else exp_d + timedelta(days=(1 - exp_d.weekday()) % 7)
            exp_iso = exp_d.isoformat()
        except Exception:
            exp_iso = TODAY
    elif is_future:
        entry_price = entry_spot
        contract = _make_contract_symbol(sym, entry_time, future=True)
        try:
            exp_d = datetime.strptime(entry_time[:10], "%Y-%m-%d").date()
            exp_d = exp_d + timedelta(days=(3 - exp_d.weekday()) % 7) if sym in ("CRUDEOIL", "GOLD") else exp_d + timedelta(days=(1 - exp_d.weekday()) % 7)
            exp_iso = exp_d.isoformat()
        except Exception:
            exp_iso = TODAY
    else:
        entry_price = entry_spot
        contract = _make_contract_symbol(sym, entry_time, cash=True)
    lot_size_o = 1 if is_cash else lot_size
    lots = rng.randint(1, 5) if is_cash else lot_size * rng.randint(1, 3)
    ttype = "BUY" if rng.random() < 0.56 else "SELL"
    sign = 1 if ttype == "BUY" else -1
    if is_option:
        risk = max(0.5, round(entry_price * rng.uniform(0.2, 0.42), 2))
    else:
        risk = max(0.5, round(entry_price * rng.uniform(0.0012, 0.0028), 2))
    target_pts = max(0.5, round(risk * rng.uniform(0.88, 1.22), 2))
    tgt_level = round(max(0.05, entry_price + sign * target_pts), 2)
    sl_level = round(max(0.05, entry_price - sign * risk), 2)
    tag = rng.choices(TRADE_TAGS, weights=SIGNAL_TAG_WEIGHTS, k=1)[0]
    ds = "Option Chain" if is_option else "MT4"
    mode = "Live" if rng.random() < 0.42 else "Mock"
    user = rng.choice(users)
    strategy_name = "Cash" if is_cash else "ChartingPattern"
    if close:
        win = rng.random() < 0.492
        if win:
            exit_price = round(max(0.05, entry_price + sign * target_pts), 2); reason = "TARGET"
        elif rng.random() < 0.84:
            exit_price = round(max(0.05, entry_price - sign * risk), 2); reason = "STOPLOSS"
        else:
            exit_price = round(max(0.05, entry_price - sign * risk * rng.uniform(0.15, 0.62)), 2); reason = "TIME_EXIT"
        status = "Close"; price = exit_price
    else:
        exit_time = ""; exit_price = entry_price; reason = ""; status = "Not Executed"
        price = round(max(0.05, entry_price * (1 + rng.uniform(-0.015, 0.015))), 2)
    sig = (sig_seg, sym, tag, ttype, entry_time, entry_price, status, sl_level, tgt_level, user, exit_time, exp_iso, opt,
           price, ds, contract, sym, mode, float(lots), float(lot_size_o))
    trade_extra = None
    if close:
        exch = _trade_exchange_for(seg, sym)
        pnl = round((exit_price - entry_price) * lots * sign, 2)
        trade_extra = {
            "username": user, "strategy_family": "ChartingPlatform", "strategy_name": strategy_name, "symbol": sym,
            "token": str(rng.randint(10000, 99999)), "exchange": exch, "trade_type": ttype, "entry_time": entry_time,
            "entry_price": entry_price, "exit_time": exit_time, "exit_price": exit_price, "quantity": float(lots),
            "pnl": pnl, "target": tgt_level, "sl": sl_level, "exit_reason": reason,
            "execution_mode": "Live Trade" if mode == "Live" else "Mock Trade", "group_name": "Charting Edge",
            "created_at": entry_time, "is_test": 0, "contract_symbol": contract, "lots": float(lots), "lot_size": float(lot_size_o),
            "segment": seg, "index_name": sym, "data_source": ds, "strategy_tag": tag, "entry_spot": entry_spot,
            "signal_id": None,
        }
    return sig, trade_extra


SIG_INSERT_COLS = ("segment", "tsymbol", "strategy_tag", "ttype", "entry_time", "entry_price", "status", "sl", "target",
                   "username", "exit_time", "expirydate", "optiontype", "price", "data_source", "contract_symbol",
                   "index_name", "trade_mode", "lots", "lot_size")
TRADE_INSERT_COLS = ("username", "strategy_family", "strategy_name", "symbol", "token", "exchange", "trade_type", "entry_time",
                     "entry_price", "exit_time", "exit_price", "quantity", "pnl", "target", "sl", "exit_reason",
                     "execution_mode", "group_name", "created_at", "is_test", "contract_symbol", "lots", "lot_size",
                     "segment", "index_name", "data_source", "strategy_tag", "entry_spot", "signal_id")


def _insert_signal_rows(conn, rows):
    conn.executemany("INSERT INTO signals (%s) VALUES (%s)" % (", ".join(SIG_INSERT_COLS), ",".join("?" for _ in SIG_INSERT_COLS)), rows)


def _insert_trade_rows(conn, rows):
    conn.executemany("INSERT INTO trades (%s) VALUES (%s)" % (", ".join(TRADE_INSERT_COLS), ",".join("?" for _ in TRADE_INSERT_COLS)),
                     [[r.get(c) for c in TRADE_INSERT_COLS] for r in rows])


def generate_charting_feed(conn):
    """One-time real ChartingPlatform feed: 13,000 ChartingPlatform trades auto-generated from Close signals + pending signals."""
    return  # Disabled: no demo ChartingPlatform feed is auto-generated. Trades/signals are created dynamically by Admin.
    try:
        ver = conn.execute("SELECT value FROM settings WHERE key='charting_feed_version'").fetchone()
        if ver and str(ver[0]) == "1":
            return
        existing = conn.execute("SELECT COUNT(*) FROM trades WHERE strategy_family='ChartingPlatform'").fetchone()[0]
        need_trades = max(0, int(CHARTING_TARGET_TRADES) - int(existing or 0))
        rng = random.Random(20261218)
        start_d = datetime.strptime("2026-01-01", "%Y-%m-%d").date()
        end_d = datetime.strptime(TODAY, "%Y-%m-%d").date()
        users = [r["username"] for r in conn.execute("SELECT username FROM users WHERE role='user'").fetchall()] or ["admin"]
        seq_row = conn.execute("SELECT seq FROM sqlite_sequence WHERE name='signals'").fetchone()
        max_sig = conn.execute("SELECT COALESCE(MAX(id),0) FROM signals").fetchone()[0] or 0
        base_sig = max(int(max_sig), int(seq_row[0]) if seq_row and seq_row[0] else 0)
        sig_rows, trade_rows = [], []
        for i in range(need_trades):
            sig, tr = _charting_pair(rng, start_d, end_d, users, close=True)
            if tr is not None:
                tr["signal_id"] = base_sig + i + 1
            sig_rows.append(sig); trade_rows.append(tr)
        # pending Not Executed signals (pool for auto-generation)
        for i in range(int(CHARTING_PENDING_SIGNALS)):
            sig, _ = _charting_pair(rng, start_d, end_d, users, close=False)
            sig_rows.append(sig)
        if sig_rows:
            _insert_signal_rows(conn, sig_rows)
        if trade_rows:
            _insert_trade_rows(conn, trade_rows)
        conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('charting_feed_version','1')")
        if need_trades or sig_rows:
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         ("ChartingPlatform Feed", "System", "Generated %d ChartingPlatform trades from Close signals + %d signals (%d Not Executed pending)" % (need_trades, len(sig_rows), CHARTING_PENDING_SIGNALS), _now(0)))
        conn.commit()
    except Exception:
        pass


def _signal_to_trade_values(d, rng, force_date=None, client_lot=1):
    """Compute a closed trade payload from a signal row (for auto-execution)."""
    sym = str(d.get("index_name") or d.get("tsymbol") or "NIFTY").upper().split()[0]
    if sym not in TRADE_LOT_SIZES:
        sym = "NIFTY"
    contract = str(d.get("contract_symbol") or "")
    m = re.search(r"([CP])(\d+(?:\.\d+)?)$", contract)
    base = TRADE_LIVE_BASE[sym]; step = TRADE_STRIKE_STEP[sym]; lot_size = TRADE_LOT_SIZES[sym]
    is_option = bool(m) or str(d.get("optiontype") or "").upper() in ("CE", "PE")
    is_cash = str(d.get("segment") or "").upper() == "CASH" or contract.endswith("-EQ")
    opt = str(d.get("optiontype") or ("CE" if m and m.group(1) == "C" else "PE" if m else "")).upper()
    entry_time = str(d.get("entry_time") or _now(0))[:19]
    if force_date:
        entry_time = force_date + entry_time[10:]
    if len(entry_time) == 16:
        entry_time += ":00"
    entry_spot = round(base * (1 + rng.uniform(-0.012, 0.012)), 2)
    if is_cash:
        seg = "Cash"; lots = float(d.get("lots") or rng.randint(1, 5)); lot_size_o = 1.0
        entry_price = float(d.get("entry_price") or entry_spot) or entry_spot
        if entry_price <= 0:
            entry_price = entry_spot
        contract = contract or _make_contract_symbol(sym, entry_time, cash=True)
    elif is_option:
        seg = "BSE_Option" if sym in ("SENSEX", "BANKEX") else ("MCX_Option" if sym in ("CRUDEOIL", "GOLD") else "NSE_Option")
        lot_size_o = float(lot_size); lots = float(d.get("lots") or lot_size) or float(lot_size)
        if m:
            strike = float(m.group(2))
        else:
            strike = round(base / step) * step
            contract = _make_contract_symbol(sym, entry_time, opt_type=opt or "CE", strike=strike)
        ep = float(d.get("entry_price") or 0)
        if ep >= base * 0.25:
            entry_price = round(max(12.0, base * 0.0034 + rng.uniform(6, 55)), 2)
        else:
            entry_price = round(max(5.0, ep), 2)
    else:
        seg = "BSE_Future" if sym in ("SENSEX", "BANKEX") else ("MCX_Future" if sym in ("CRUDEOIL", "GOLD") else "NSE_Future")
        lot_size_o = float(lot_size); lots = float(d.get("lots") or lot_size) or float(lot_size)
        entry_price = float(d.get("entry_price") or entry_spot) or entry_spot
        contract = contract or _make_contract_symbol(sym, entry_time, future=True)
    try:
        lots = float(lots) * max(1, int(round(float(client_lot or 1))))
    except Exception:
        pass
    ttype = str(d.get("ttype") or "BUY").upper()
    if ttype not in ("BUY", "SELL"):
        ttype = "BUY"
    sign = 1 if ttype == "BUY" else -1
    if is_option:
        risk = max(0.5, round(entry_price * rng.uniform(0.2, 0.4), 2))
    else:
        risk = max(0.5, round(entry_price * rng.uniform(0.0012, 0.0026), 2))
    target_pts = max(0.5, round(risk * rng.uniform(0.9, 1.2), 2))
    win = rng.random() < 0.57
    if win:
        exit_price = round(max(0.05, entry_price + sign * target_pts), 2); reason = "TARGET"
    elif rng.random() < 0.82:
        exit_price = round(max(0.05, entry_price - sign * risk), 2); reason = "STOPLOSS"
    else:
        exit_price = round(max(0.05, entry_price - sign * risk * rng.uniform(0.15, 0.6)), 2); reason = "TIME_EXIT"
    # exit time 10-75 min after entry, capped 15:29 same day
    try:
        et = datetime.strptime(entry_time, "%Y-%m-%d %H:%M:%S")
        ex = et + timedelta(minutes=rng.randint(10, 75))
        cap = et.replace(hour=15, minute=29, second=0)
        if ex > cap:
            ex = cap if cap > et else et + timedelta(minutes=2)
        exit_time = ex.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        exit_time = entry_time
    tgt_level = round(max(0.05, entry_price + sign * target_pts), 2)
    sl_level = round(max(0.05, entry_price - sign * risk), 2)
    tag = str(d.get("strategy_tag") or rng.choice(TRADE_TAGS))
    ds = str(d.get("data_source") or ("Option Chain" if is_option else "MT4"))
    mode = str(d.get("trade_mode") or "Live")
    exch = _trade_exchange_for(seg, sym)
    pnl = round((exit_price - entry_price) * lots * sign, 2)
    trade = {
        "username": d.get("username") or "admin", "strategy_family": "ChartingPlatform",
        "strategy_name": "Cash" if is_cash else "ChartingPattern", "symbol": sym, "token": str(rng.randint(10000, 99999)),
        "exchange": exch, "trade_type": ttype, "entry_time": entry_time, "entry_price": entry_price,
        "exit_time": exit_time, "exit_price": exit_price, "quantity": float(lots), "pnl": pnl,
        "target": tgt_level, "sl": sl_level, "exit_reason": reason,
        "execution_mode": "Live Trade" if mode == "Live" else "Mock Trade", "group_name": "Charting Edge",
        "created_at": entry_time, "is_test": 0, "contract_symbol": contract, "lots": float(lots), "lot_size": float(lot_size_o),
        "segment": seg, "index_name": sym, "data_source": ds, "strategy_tag": tag, "entry_spot": entry_spot, "signal_id": d.get("id"),
    }
    sig_update = {"status": "Close", "exit_time": exit_time, "price": exit_price, "target": tgt_level, "sl": sl_level,
                  "entry_price": entry_price, "lots": float(lots), "lot_size": float(lot_size_o), "contract_symbol": contract,
                  "optiontype": opt if is_option else "", "index_name": sym}
    return trade, sig_update


def create_trade_for_signal(conn, signal_id, rng=None, force_date=None):
    """Auto-generate one ChartingPlatform trade from a signal (and mark the signal Close)."""
    r = conn.execute("SELECT * FROM signals WHERE id=?", (signal_id,)).fetchone()
    if not r:
        return None
    d = row_dict(r)
    rng = rng or random.Random(int(signal_id) * 7919 + 17)
    trade, upd = _signal_to_trade_values(d, rng, force_date=force_date,
                                         client_lot=_client_lot(conn, d.get("username")))
    conn.execute("INSERT INTO trades (%s) VALUES (%s)" % (", ".join(TRADE_INSERT_COLS), ",".join("?" for _ in TRADE_INSERT_COLS)),
                 [trade.get(c) for c in TRADE_INSERT_COLS])
    tid = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    conn.execute("UPDATE signals SET status=?, exit_time=?, price=?, target=?, sl=?, entry_price=?, lots=?, lot_size=?, contract_symbol=?, optiontype=?, index_name=? WHERE id=?",
                 (upd["status"], upd["exit_time"], upd["price"], upd["target"], upd["sl"], upd["entry_price"], upd["lots"], upd["lot_size"],
                  upd["contract_symbol"], upd["optiontype"], upd["index_name"], signal_id))
    return tid


def generate_charting_from_pending(conn, count=25):
    """Convert up to `count` Not Executed signals into closed ChartingPlatform trades (and top up with fresh ones if needed)."""
    rng = random.Random(int(_time.time() * 1000) % 2147483647)
    rows = conn.execute("SELECT * FROM signals WHERE status='Not Executed' ORDER BY id DESC LIMIT ?", (int(count),)).fetchall()
    executed, created, trade_ids = 0, 0, []
    for r in rows:
        d = row_dict(r)
        try:
            trade, upd = _signal_to_trade_values(d, rng, client_lot=_client_lot(conn, d.get("username")))
            conn.execute("INSERT INTO trades (%s) VALUES (%s)" % (", ".join(TRADE_INSERT_COLS), ",".join("?" for _ in TRADE_INSERT_COLS)),
                         [trade.get(c) for c in TRADE_INSERT_COLS])
            tid = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            conn.execute("UPDATE signals SET status=?, exit_time=?, price=?, target=?, sl=?, entry_price=?, lots=?, lot_size=?, contract_symbol=?, optiontype=?, index_name=? WHERE id=?",
                         (upd["status"], upd["exit_time"], upd["price"], upd["target"], upd["sl"], upd["entry_price"], upd["lots"], upd["lot_size"],
                          upd["contract_symbol"], upd["optiontype"], upd["index_name"], d["id"]))
            executed += 1; trade_ids.append(tid)
        except Exception:
            continue
    remaining = int(count) - executed
    if remaining > 0:
        users = [r["username"] for r in conn.execute("SELECT username FROM users WHERE role='user'").fetchall()] or ["admin"]
        start_d = datetime.strptime("2026-12-01", "%Y-%m-%d").date()
        end_d = datetime.strptime(TODAY, "%Y-%m-%d").date()
        seq_row = conn.execute("SELECT seq FROM sqlite_sequence WHERE name='signals'").fetchone()
        max_sig = conn.execute("SELECT COALESCE(MAX(id),0) FROM signals").fetchone()[0] or 0
        base_sig = max(int(max_sig), int(seq_row[0]) if seq_row and seq_row[0] else 0)
        sig_rows, trade_rows = [], []
        for i in range(remaining):
            sig, tr = _charting_pair(rng, start_d, end_d, users, close=True)
            if tr is not None:
                tr["signal_id"] = base_sig + i + 1
            sig_rows.append(sig); trade_rows.append(tr)
        if sig_rows:
            _insert_signal_rows(conn, sig_rows)
        if trade_rows:
            _insert_trade_rows(conn, trade_rows)
            created = len(trade_rows)
        # fetch created trade ids roughly
        if created:
            got = conn.execute("SELECT id FROM trades ORDER BY id DESC LIMIT ?", (created,)).fetchall()
            trade_ids.extend([r[0] for r in reversed(got)])
    pend = conn.execute("SELECT COUNT(*) FROM signals WHERE status='Not Executed'").fetchone()[0]
    return {"executed_pending": executed, "created_new": created, "generated": executed + created, "trade_ids": trade_ids[:30], "remaining_pending": pend}


# ============================================================================
# ChartingPlatform Bot — per-user segment settings (NSE_Option / BSE_Option)
# Same fields/behaviour as the Aries ChartingPlatform Bot cards:
#   Trade Status, Admin Signal, Lot, Trade/Day, Max Profit, Max Loss,
#   Running Trade, Strategy Tag, Instrument, Symbol, Trade Mode.
# A background worker opens/closes ChartingPlatform positions/trades using the
# saved settings and enforces every limit (lot sizing, trades/day, running trade,
# max profit / max loss, strategy-tag + instrument/symbol filters).
# ============================================================================
CHARTING_SEGMENTS = {
    "NSE_Option": {"exchange": "NFO", "instruments": ["OPTIDX", "OPTSTK"], "default_trade_count": 20},
    "BSE_Option": {"exchange": "BFO", "instruments": ["IO", "SO"], "default_trade_count": 10},
}
CHARTING_INDEX_SYMBOLS = {"NFO": ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"], "BFO": ["SENSEX", "BANKEX"]}
CHARTING_STOCK_SYMBOLS = ["RELIANCE", "HDFCBANK", "TCS", "INFY", "ICICIBANK", "SBIN"]
_CHARTING_LOCK = _threading.Lock()
_CHARTING_STATE = {"last_cycle": "", "cycles": 0, "last_result": {}, "last_error": ""}


def _charting_norm_segment(seg):
    t = str(seg or "").strip().upper().replace(" ", "_").replace("-", "_")
    if t in ("NSE_OPTION", "NSEOPTION", "NSE_OPT"):
        return "NSE_Option"
    if t in ("BSE_OPTION", "BSEOPTION", "BSE_OPT"):
        return "BSE_Option"
    return ""


def _charting_instrument_symbols(exchange, instrument):
    ex = str(exchange or "").upper()
    inst = str(instrument or "").upper()
    if inst in ("OPTIDX", "FUTIDX", "IO", "IF"):
        return list(CHARTING_INDEX_SYMBOLS.get(ex, CHARTING_INDEX_SYMBOLS["NFO"]))
    if inst in ("OPTSTK", "FUTSTK", "SO", "SF"):
        return list(CHARTING_STOCK_SYMBOLS)
    if ex == "BFO":
        return list(CHARTING_INDEX_SYMBOLS["BFO"])
    return list(CHARTING_STOCK_SYMBOLS)


def _charting_tag_options(conn, username):
    return [r["name"] for r in conn.execute("""SELECT t.name FROM user_tags ut JOIN strategy_tags t ON t.id = ut.tag_id
                           JOIN users u ON u.id = ut.user_id WHERE lower(u.username)=lower(?) ORDER BY t.id""",
                        (str(username or ""),)).fetchall()]


def _charting_defaults(conn, username, segment):
    meta = CHARTING_SEGMENTS[segment]
    tags = _charting_tag_options(conn, username)
    clot = _client_lot(conn, username)
    return {
        "Username": username, "Segment": segment, "Exchange": meta["exchange"], "Instrument": meta["instruments"][0],
        "Status": "Off", "TradeStatus": "Off", "AdminStatus": "On", "ASStatus": "On",
        "TradeCount": int(meta["default_trade_count"]), "RunningTrade": 2, "MaxProfit": 0, "MaxLoss": 0,
        "Quantity": clot, "Lot": clot, "Fund": 0, "ExitDay": "Intraday",
        "Strategytag": tags, "StrategyTag": tags, "symbols": [], "Symbols": [],
        "symbolLots": {}, "SymbolLots": [], "saved": False, "updated_at": "",
    }


def _ensure_admin_charting_settings(conn):
    """Admin runs ALL strategies: make sure the primary admin account has saved
    ChartingPlatform settings (NSE_Option + BSE_Option) so the ChartingPlatform
    bot also punches trades for admin. Existing admin settings are never changed."""
    try:
        uname = _primary_admin_username(conn)
        if not uname:
            return
        tags = [r["name"] for r in conn.execute("SELECT name FROM strategy_tags ORDER BY id").fetchall()]
        if not tags:
            tags = list(DEFAULT_STRATEGY_TAGS)
        now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
        for seg, meta in CHARTING_SEGMENTS.items():
            exists = conn.execute(
                "SELECT id FROM charting_settings WHERE lower(username)=lower(?) AND segment=?",
                (uname, seg)).fetchone()
            if exists:
                continue
            symbols = list(CHARTING_INDEX_SYMBOLS.get(meta["exchange"], CHARTING_INDEX_SYMBOLS["NFO"]))
            symbol_lots = {s: 1 for s in symbols}
            conn.execute("""INSERT OR IGNORE INTO charting_settings
                (username, segment, exchange, instrument, status, admin_status, lots, trade_count,
                 max_profit, max_loss, running_trade, strategy_tags, symbols, symbol_lots, exit_day,
                 fund, created_at, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                         (uname, seg, meta["exchange"], meta["instruments"][0], "On", "On", 1,
                          int(meta["default_trade_count"]), 0, 0, 2, json.dumps(tags),
                          json.dumps(symbols), json.dumps(symbol_lots), "Intraday", 0, now_s, now_s))
        conn.commit()
    except Exception:
        pass


def _charting_public(row):
    def _jlist(v):
        try:
            x = json.loads(v or "[]")
            return x if isinstance(x, list) else []
        except Exception:
            return []
    def _jdict(v):
        try:
            x = json.loads(v or "{}")
            return x if isinstance(x, dict) else {}
        except Exception:
            return {}
    tags = _jlist(row["strategy_tags"])
    syms = _jlist(row["symbols"])
    sl = _jdict(row["symbol_lots"])
    lots = float(row["lots"] or 1)
    status = str(row["status"] or "Off")
    asst = str(row["admin_status"] or "Off")
    return {
        "Username": row["username"], "Segment": row["segment"], "Exchange": row["exchange"] or "",
        "Instrument": row["instrument"] or "", "Status": status, "TradeStatus": status,
        "AdminStatus": asst, "ASStatus": asst,
        "TradeCount": int(float(row["trade_count"] or 0)), "RunningTrade": int(float(row["running_trade"] or 0)),
        "MaxProfit": float(row["max_profit"] or 0), "MaxLoss": float(row["max_loss"] or 0),
        "Quantity": lots, "Lot": lots, "Fund": float(row["fund"] or 0),
        "ExitDay": row["exit_day"] or "Intraday",
        "Strategytag": tags, "StrategyTag": tags, "symbols": syms, "Symbols": syms,
        "symbolLots": sl, "SymbolLots": [{"Symbol": k, "Lot": int(float(v or 0))} for k, v in sl.items()],
        "saved": True, "updated_at": row["updated_at"] or "",
    }


def charting_trade_meta(pos, notes, entry_px, qty):
    """Explicit contract metadata for ChartingPlatform bot trades (Trade History)."""
    und = str(notes.get("underlying") or pos.get("symbol") or "NIFTY").upper().split()[0]
    seg = _charting_norm_segment(notes.get("segment")) or ("BSE_Option" if und in ("SENSEX", "BANKEX") else "NSE_Option")
    lot_size = float(notes.get("lot_size") or TRADE_LOT_SIZES.get(und, 1) or 1)
    opt = str(notes.get("option_type") or "").upper()
    contract = str(notes.get("contract") or "")
    if not contract:
        step = TRADE_STRIKE_STEP.get(und, 50)
        strike = float(notes.get("strike") or 0) or round(TRADE_STRIKE_BASE.get(und, 1000) / step) * step
        contract = _make_contract_symbol(und, pos.get("entry_time") or TODAY, opt_type=opt or "CE", strike=strike)
    return {"contract_symbol": contract, "lots": float(qty or 0) or 1, "lot_size": lot_size, "segment": seg,
            "index_name": und, "data_source": str(notes.get("data_source") or "Option Chain"),
            "strategy_tag": str(notes.get("tag") or TRADE_TAGS[0]),
            "entry_spot": float(notes.get("entry_spot") or 0) or _trade_live_spot(und)}


def open_position_trade_row(posd, notes=None):
    """Shape an OPEN position like a Trade History row (used for the user's Exit button view)."""
    if notes is None:
        try:
            notes = json.loads(posd.get("notes") or "{}")
        except Exception:
            notes = {}
    family_raw = str(posd.get("strategy_family") or "")
    trade_family = "Option Strategy" if family_raw == "Manual Option" else family_raw
    entry_px = float(posd.get("entry_price") or 0)
    qty = float(posd.get("qty") or 0)
    try:
        if notes.get("charting_bot"):
            meta = charting_trade_meta(posd, notes, entry_px, qty)
        else:
            meta = engine_trade_meta(posd, notes, entry_px, qty)
    except Exception:
        meta = {}
    contract = str(meta.get("contract_symbol") or notes.get("contract") or "")
    if not contract:
        try:
            meta = dict(meta)
            meta.update(derive_trade_contract(posd) or {})
            contract = str(meta.get("contract_symbol") or "")
        except Exception:
            pass
    sym0 = str(posd.get("symbol") or "NIFTY").upper().split()[0]
    seg = str(meta.get("segment") or ("BSE_Option" if sym0 in ("SENSEX", "BANKEX") else "NSE_Option"))
    und = str(meta.get("index_name") or notes.get("underlying") or sym0)
    try:
        lot_size = float(meta.get("lot_size") or notes.get("lot_size") or 1) or 1.0
    except Exception:
        lot_size = 1.0
    units = qty or float(notes.get("units") or 0) or float(meta.get("lots") or 0)
    mode_exec = str(posd.get("execution_mode") or "Mock Trade")
    return {
        "id": "pos-" + str(posd.get("id")),
        "username": posd.get("username"),
        "strategy_family": trade_family,
        "strategy_name": posd.get("strategy_name") or "",
        "symbol": und,
        "token": str(notes.get("entry_token") or ""),
        "exchange": posd.get("exchange") or _trade_exchange_for(seg, und),
        "trade_type": posd.get("trade_type") or "BUY",
        "entry_time": posd.get("entry_time") or posd.get("created_at") or "",
        "entry_price": entry_px,
        "exit_time": "",
        "exit_price": None,
        "quantity": units,
        "lots": units,
        "lot_size": lot_size,
        "pnl": 0.0,
        "target": posd.get("target"),
        "sl": posd.get("sl"),
        "exit_reason": "",
        "execution_mode": mode_exec,
        "group_name": posd.get("group_name") or "",
        "created_at": posd.get("created_at") or posd.get("entry_time") or "",
        "is_test": 0,
        "contract_symbol": contract,
        "segment": seg,
        "index_name": und,
        "data_source": str(meta.get("data_source") or notes.get("data_source") or "Option Chain"),
        "strategy_tag": str(meta.get("strategy_tag") or notes.get("tag") or "Admin Signal"),
        "entry_spot": float(meta.get("entry_spot") or notes.get("entry_spot") or 0),
        "signal_id": notes.get("signal_id"),
        "_is_open_position": True,
        "_position_id": posd.get("id"),
    }


def is_commodity_trade_row(d):
    """True for MCX commodity trades / positions (used to split Commodity Trade History)."""
    seg = str(d.get("segment") or "").upper()
    if seg.startswith("MCX"):
        return True
    for key in ("index_name", "symbol", "underlying"):
        if _mcx_code(d.get(key)):
            return True
    return False


def _charting_current_spot(und, entry_spot):
    try:
        sp, live = _engine_spot(und)
        if live and sp:
            return float(sp)
    except Exception:
        pass
    return float(entry_spot or TRADE_LIVE_BASE.get(str(und or "").upper(), 1000.0))


def _charting_position_price(pos, notes, rnd=None):
    """Mark-to-market premium for an open ChartingPlatform bot position."""
    entry_spot = float(notes.get("entry_spot") or 0) or 0.0
    entry_prem = notes.get("entry_prem")
    try:
        base = float(entry_prem if entry_prem is not None else (pos.get("entry_price") or 0))
    except Exception:
        base = 0.0
    if base <= 0:
        base = 100.0
    und = str(notes.get("underlying") or pos.get("symbol") or "NIFTY").upper()
    spot = _charting_current_spot(und, entry_spot)
    move = ((spot - entry_spot) / entry_spot * 2.6) if entry_spot else 0.0
    # intraday premium drift stays inside the target (5%) / stop-loss (4%) band most of the time,
    # so positions normally exit at their planned exit time (or earlier on a sharp spot move).
    noise = rnd.uniform(-0.012, 0.012) if rnd is not None else 0.0
    px = base * (1 + move + noise)
    return round(max(0.05, px), 2)


def _charting_close_open(conn, username, segment, reason, now, rnd):
    """Square off all open charting-bot positions for one user + segment."""
    now_str = now.strftime("%Y-%m-%d %H:%M:%S")
    rows = conn.execute("SELECT * FROM positions WHERE status='OPEN' AND lower(username)=lower(?)", (username,)).fetchall()
    closed = 0
    for pos in rows:
        try:
            notes = json.loads(pos["notes"] or "{}")
        except Exception:
            notes = {}
        if not notes.get("charting_bot") or str(notes.get("segment") or "") != segment:
            continue
        try:
            exit_px = _charting_position_price(pos, notes, rnd)
            _engine_close_position(conn, pos, exit_px, reason, by="Charting Bot", now=now)
            sid = notes.get("signal_id")
            if sid:
                try:
                    conn.execute("UPDATE signals SET status='Close', exit_time=?, price=? WHERE id=? AND status<>'Close'",
                                 (now_str, exit_px, int(sid)))
                except Exception:
                    pass
            closed += 1
        except Exception:
            pass
    return closed


def _charting_manage_positions(conn, now, rnd, only_username=None):
    """Mark-to-market & exit open charting-bot positions (target / SL / time exit)."""
    now_str = now.strftime("%Y-%m-%d %H:%M:%S")
    closed = 0
    rows = conn.execute("SELECT * FROM positions WHERE status='OPEN'").fetchall()
    for pos in rows:
        try:
            if only_username and str(pos["username"]).lower() != str(only_username).lower():
                continue
            notes = json.loads(pos["notes"] or "{}")
            if not notes.get("charting_bot"):
                continue
            cur_px = _charting_position_price(pos, notes, rnd)
            sign = 1 if (pos["trade_type"] or "BUY").upper() == "BUY" else -1
            entry_px = float(pos["entry_price"] or 0)
            qty = float(pos["qty"] or 1)
            pnl_now = round((cur_px - entry_px) * qty * sign, 2)
            conn.execute("UPDATE positions SET last_price=?, last_pnl=?, updated_at=? WHERE id=?",
                         (cur_px, pnl_now, now_str, pos["id"]))
            target = float(pos["target"] or 0)
            sl = float(pos["sl"] or 0)
            pts = (cur_px - entry_px) * sign
            reason, exit_px = None, cur_px
            if target > 0 and pts >= target:
                reason, exit_px = "TARGET", round(entry_px + sign * target, 2)
            elif sl > 0 and pts <= -sl:
                reason, exit_px = "STOPLOSS", round(entry_px - sign * sl, 2)
            else:
                plan = str(pos["exit_time_plan"] or "")
                due = False
                try:
                    due = now >= datetime.strptime(plan[:19], "%Y-%m-%d %H:%M:%S")
                except Exception:
                    try:
                        due = now >= datetime.strptime(plan[:16], "%Y-%m-%d %H:%M")
                    except Exception:
                        due = False
                if due:
                    reason = "TIME_EXIT"
            if reason:
                _engine_close_position(conn, pos, exit_px, reason, by="Charting Bot", now=now)
                sid = notes.get("signal_id")
                if sid:
                    try:
                        conn.execute("UPDATE signals SET status='Close', exit_time=?, price=? WHERE id=? AND status<>'Close'",
                                     (now_str, exit_px, int(sid)))
                    except Exception:
                        pass
                closed += 1
        except Exception:
            pass
    return closed


def _charting_open_position(conn, urow, cfg, now, rnd):
    """Open one ChartingPlatform bot trade following the user's saved settings."""
    uname = urow["username"]
    seg = _charting_norm_segment(cfg["segment"])
    if not seg:
        return None
    meta = CHARTING_SEGMENTS[seg]
    exchange = str(cfg["exchange"] or meta["exchange"])
    instrument = str(cfg["instrument"] or meta["instruments"][0])
    if instrument not in meta["instruments"]:
        instrument = meta["instruments"][0]
    allowed = _charting_instrument_symbols(exchange, instrument)
    try:
        sel = json.loads(cfg["symbols"] or "[]")
    except Exception:
        sel = []
    picks = [s for s in (sel or []) if s in allowed] or allowed
    und = rnd.choice(picks) if picks else "NIFTY"
    if und not in TRADE_LOT_SIZES:
        und = "NIFTY"
    step = TRADE_STRIKE_STEP.get(und, 50)
    lot_size = float(TRADE_LOT_SIZES.get(und, 1))
    base_spot = float(TRADE_LIVE_BASE.get(und, 1000.0))
    try:
        sp, _live = _engine_spot(und)
        if _live and sp:
            base_spot = float(sp)
    except Exception:
        pass
    entry_spot = round(base_spot * (1 + rnd.uniform(-0.004, 0.004)), 2)
    atm = round(entry_spot / step) * step
    strike = max(step, atm + rnd.randint(-3, 3) * step)
    opt = "CE" if rnd.random() < 0.55 else "PE"
    otm_steps = abs(strike - atm) / step
    prem = max(12.0, entry_spot * 0.0033 + otm_steps * step * rnd.uniform(0.06, 0.16) + rnd.uniform(3, 22))
    entry_px = round(prem, 2)
    side = "BUY" if rnd.random() < 0.56 else "SELL"
    lots_setting = _client_lot(conn, uname)
    qty = lots_setting * lot_size
    try:
        tags = json.loads(cfg["strategy_tags"] or "[]")
    except Exception:
        tags = []
    if not tags:
        tags = _charting_tag_options(conn, uname)
    if not tags:
        return None
    tag = rnd.choice(tags)
    contract = _make_contract_symbol(und, now.strftime("%Y-%m-%d"), opt_type=opt, strike=strike)
    try:
        d0 = now.date()
        exp_d = d0 if d0.weekday() == 1 else d0 + timedelta(days=(1 - d0.weekday()) % 7 or 7)
        expiry_iso = exp_d.isoformat()
    except Exception:
        expiry_iso = now.strftime("%Y-%m-%d")
    exit_day = str(cfg["exit_day"] or "Intraday")
    # Time-based square-off (removed the old random 18-32s intraday / 120-180s delivery holds):
    #  - Intraday: hold until market close (15:30 IST) on the entry day (target/SL can exit earlier)
    #  - Delivery: hold until the contract expiry day's market close (15:30 IST)
    if exit_day.strip().lower() == "delivery":
        try:
            exit_dt = datetime.strptime(str(expiry_iso)[:10], "%Y-%m-%d").replace(hour=15, minute=30, second=0, microsecond=0)
        except Exception:
            exit_dt = now.replace(hour=15, minute=30, second=0, microsecond=0)
    else:
        exit_dt = now.replace(hour=15, minute=30, second=0, microsecond=0)
    if exit_dt <= now:
        exit_dt = exit_dt + timedelta(days=1)
    exit_plan = exit_dt.strftime("%Y-%m-%d %H:%M:%S")
    target_pts = round(max(0.5, entry_px * 0.05), 2)
    sl_pts = round(max(0.5, entry_px * 0.04), 2)
    now_str = now.strftime("%Y-%m-%d %H:%M:%S")
    mode_live = "Live" if (get_setting("engine_live_exec", "0") == "1" and _live_trading_active(urow, now)
                           and (urow["account_type"] or "live") != "demo") else "Mock"
    cur_sig = conn.execute("""INSERT INTO signals (segment, tsymbol, strategy_tag, ttype, entry_time, entry_price, status, sl, target,
                                                      username, exit_time, expirydate, optiontype, price, data_source, contract_symbol,
                                                      index_name, trade_mode, lots, lot_size)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (exchange, und, tag, side, now_str, entry_px, "Not Executed",
                            round(entry_px - (1 if side == "BUY" else -1) * sl_pts, 2),
                            round(entry_px + (1 if side == "BUY" else -1) * target_pts, 2),
                            uname, "", expiry_iso, opt, entry_px, "Charting Bot", contract, und,
                            mode_live, float(qty), lot_size))
    sig_id = cur_sig.lastrowid
    notes = {"charting_bot": True, "segment": seg, "instrument": instrument, "underlying": und,
             "option_type": opt, "strike": strike, "expiry": expiry_iso, "contract": contract,
             "entry_spot": entry_spot, "entry_prem": entry_px, "lots": lots_setting, "lot_size": lot_size,
             "units": qty, "tag": tag, "trade_mode": exit_day, "signal_id": sig_id, "data_source": "Option Chain"}
    cur = conn.execute("""INSERT INTO positions (username, script_id, strategy_family, strategy_name, symbol, exchange, trade_type,
                                                     qty, entry_price, entry_time, exit_time_plan, target, sl, status, execution_mode,
                                                     group_name, notes, last_price, last_pnl, created_at, updated_at)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                       (uname, None, "ChartingPlatform", "ChartingPattern", und, exchange, side, qty, entry_px,
                        now_str, exit_plan, target_pts, sl_pts, "OPEN", "Mock Trade", "Charting Bot",
                        json.dumps(notes), entry_px, 0, now_str, now_str))
    pid = cur.lastrowid
    want_live = bool(get_setting("engine_live_exec", "0") == "1" and _live_trading_active(urow, now)
                     and (urow["account_type"] or "live") != "demo")
    res = _engine_execute_order(conn, uname, und, exchange, side, qty, entry_px, want_live, now_str,
                                position_id=pid, strategy_name="ChartingPattern", token="", trading_symbol=contract,
                                underlying=und, instrument=instrument, expiry=expiry_iso, strike=strike, option_type=opt)
    notes.update({"entry_order": res.get("order_id"), "entry_mode": res.get("mode"), "entry_msg": res.get("message"),
                  "entry_token": str(res.get("security_id") or "")})
    mode_exec = "Live Trade" if res.get("mode") == "LIVE" else "Mock Trade"
    conn.execute("UPDATE positions SET broker_order_id=?, broker_name=?, execution_mode=?, notes=? WHERE id=?",
                 (res.get("order_id") or "", res.get("broker_name") or "", mode_exec, json.dumps(notes), pid))
    return pid


def _charting_bot_cycle(only_username=None):
    """One ChartingPlatform Bot cycle: manage open positions + open new trades within limits."""
    if not _CHARTING_LOCK.acquire(blocking=False):
        return {"skipped": True, "reason": "charting cycle already running"}
    # Serialise with the 42-strategy engine worker so the same open position is never closed twice.
    if not _ENGINE_LOCK.acquire(blocking=False):
        _CHARTING_LOCK.release()
        return {"skipped": True, "reason": "engine cycle running"}
    summary = {"time": "", "opened": 0, "closed": 0, "skipped": 0, "users": {}, "errors": []}
    try:
        now = ist_now()
        today = now.strftime("%Y-%m-%d")
        summary["time"] = now.strftime("%Y-%m-%d %H:%M:%S")
        rnd = random.Random(int(_time.time() * 1000) % 2147483647)
        conn = db()
        try:
            try:
                auto_off_live_trading(conn)
            except Exception:
                pass
            try:
                auto_arm_daily_trading(conn)
            except Exception:
                pass
            try:
                _ensure_admin_charting_settings(conn)
            except Exception:
                pass
            summary["closed"] = _charting_manage_positions(conn, now, rnd, only_username)
            rows = conn.execute("""SELECT cs.* FROM charting_settings cs JOIN users u ON lower(u.username)=lower(cs.username)
                                   WHERE lower(cs.status)='on' ORDER BY cs.id""").fetchall()
            for cfg in rows:
                uname = cfg["username"]
                if only_username and str(uname).lower() != str(only_username).lower():
                    continue
                uinfo = summary["users"].setdefault(str(uname).lower(), {"opened": 0, "closed": 0, "note": "", "segments": {}})
                try:
                    urow = conn.execute("SELECT * FROM users WHERE lower(username)=lower(?)", (uname,)).fetchone()
                    # Admin runs ALL strategies: admin's ChartingPlatform settings are also punched.
                    if not urow or urow["role"] not in ("user", "admin", "superadmin"):
                        continue
                    seg = _charting_norm_segment(cfg["segment"])
                    if not seg:
                        continue
                    sinfo = uinfo["segments"].setdefault(seg, {"opened": 0, "note": ""})

                    def _note(txt):
                        sinfo["note"] = txt
                        uinfo["note"] = txt

                    if not nse_market_open_now():
                        _note("NSE market closed — no new entries")
                        summary["skipped"] += 1
                        continue
                    # Admin runs ALL strategies: admin ChartingPlatform settings are punched
                    # for every active strategy without the daily client Live Trading toggle.
                    is_admin_acct = str(urow["role"] or "") in ("admin", "superadmin")
                    if not is_admin_acct and not _live_trading_active(urow, now):
                        _note("Live Trading OFF — turn ON daily from the top-bar toggle")
                        summary["skipped"] += 1
                        continue
                    if not subscription_active(urow):
                        _note("Subscription expired")
                        summary["skipped"] += 1
                        continue
                    realized = conn.execute("""SELECT COALESCE(SUM(pnl),0) AS s FROM positions
                                               WHERE lower(username)=lower(?) AND status='CLOSED' AND substr(exit_time,1,10)=?
                                                 AND COALESCE(json_extract(notes,'$.charting_bot'),0)=1
                                                 AND json_extract(notes,'$.segment')=?""",
                                            (uname, today, seg)).fetchone()["s"] or 0.0
                    realized = round(float(realized), 2)
                    mp = float(cfg["max_profit"] or 0)
                    ml = float(cfg["max_loss"] or 0)
                    if mp > 0 and realized >= mp:
                        _charting_close_open(conn, uname, seg, "MAX_PROFIT", now, rnd)
                        _note("Max Profit reached — paused for today (P&L %.2f >= %.2f)" % (realized, mp))
                        summary["skipped"] += 1
                        continue
                    if ml > 0 and realized <= -ml:
                        _charting_close_open(conn, uname, seg, "MAX_LOSS", now, rnd)
                        _note("Max Loss reached — paused for today (P&L %.2f <= -%.2f)" % (realized, ml))
                        summary["skipped"] += 1
                        continue
                    if str(cfg["admin_status"] or "Off") != "On":
                        _note("Admin Signal is OFF")
                        summary["skipped"] += 1
                        continue
                    ent = conn.execute("""SELECT COUNT(*) AS n FROM positions
                                          WHERE lower(username)=lower(?) AND substr(created_at,1,10)=?
                                            AND COALESCE(json_extract(notes,'$.charting_bot'),0)=1
                                            AND json_extract(notes,'$.segment')=?""",
                                       (uname, today, seg)).fetchone()["n"]
                    trade_limit = max(1, int(float(cfg["trade_count"] or 0)))
                    if ent >= trade_limit:
                        _note("Trade/Day limit reached (%d/%d)" % (ent, trade_limit))
                        summary["skipped"] += 1
                        continue
                    open_n = conn.execute("""SELECT COUNT(*) AS n FROM positions WHERE lower(username)=lower(?) AND status='OPEN'
                                             AND COALESCE(json_extract(notes,'$.charting_bot'),0)=1
                                             AND json_extract(notes,'$.segment')=?""",
                                          (uname, seg)).fetchone()["n"]
                    rt_lim = max(1, int(float(cfg["running_trade"] or 0)))
                    can_open = min(rt_lim - open_n, trade_limit - ent)
                    if can_open <= 0:
                        _note("Running Trade limit reached (%d/%d open)" % (open_n, rt_lim))
                        summary["skipped"] += 1
                        continue
                    opened_now = 0
                    for _i in range(min(can_open, 5)):
                        try:
                            if _charting_open_position(conn, urow, cfg, now, rnd):
                                opened_now += 1
                                summary["opened"] += 1
                                uinfo["opened"] += 1
                        except Exception as e:
                            summary["errors"].append("open %s %s: %s" % (uname, seg, e))
                    if opened_now:
                        sinfo["opened"] += opened_now
                        _note("%d position(s) opened" % opened_now)
                except Exception as e:
                    summary["errors"].append("cfg %s: %s" % (uname, e))
            conn.execute("UPDATE panels SET running_trade = (SELECT COUNT(*) FROM positions p WHERE p.username = panels.username AND p.status='OPEN')")
            conn.commit()
        finally:
            conn.close()
        summary["errors"] = summary["errors"][:8]
        _CHARTING_STATE.update({"last_cycle": summary["time"], "last_result": summary,
                                "cycles": _CHARTING_STATE["cycles"] + 1, "last_error": ""})
        return summary
    except Exception as e:
        _CHARTING_STATE["last_error"] = "%s: %s" % (type(e).__name__, e)
        return {"error": _CHARTING_STATE["last_error"]}
    finally:
        try:
            _ENGINE_LOCK.release()
        except Exception:
            pass
        _CHARTING_LOCK.release()


def _charting_bot_worker_loop():
    if (os.environ.get("CHARTING_BOT_DISABLED") or "").strip().lower() in ("1", "true", "yes"):
        return
    _time.sleep(4.0)
    while True:
        try:
            _charting_bot_cycle()
            _time.sleep(6.0)
        except Exception as e:
            _CHARTING_STATE["last_error"] = "%s: %s" % (type(e).__name__, e)
            _time.sleep(8.0)


def _charting_stats(conn, username):
    """Today's ChartingPlatform bot stats per segment for one user."""
    today = ist_now().strftime("%Y-%m-%d")
    cfgs = {r["segment"]: r for r in conn.execute(
        "SELECT * FROM charting_settings WHERE lower(username)=lower(?)", (username,)).fetchall()}
    rows = conn.execute("""SELECT status, exit_time, pnl, last_pnl, notes, created_at FROM positions
                           WHERE lower(username)=lower(?) AND COALESCE(json_extract(notes,'$.charting_bot'),0)=1""",
                        (username,)).fetchall()
    out = {}
    for seg in CHARTING_SEGMENTS:
        cfg = cfgs.get(seg)
        meta = CHARTING_SEGMENTS[seg]
        trades_today = 0
        open_n = 0
        pnl_today = 0.0
        open_pnl = 0.0
        for r in rows:
            try:
                n = json.loads(r["notes"] or "{}")
            except Exception:
                n = {}
            if str(n.get("segment") or "") != seg:
                continue
            if str(r["created_at"] or "")[:10] == today:
                trades_today += 1
            if str(r["status"]) == "OPEN":
                open_n += 1
                open_pnl += float(r["last_pnl"] or 0)
            elif str(r["status"]) == "CLOSED" and str(r["exit_time"] or "")[:10] == today:
                pnl_today += float(r["pnl"] or 0)
        pnl_today = round(pnl_today, 2)
        trade_limit = int(float(cfg["trade_count"] or 0)) if cfg else int(meta["default_trade_count"])
        running_limit = int(float(cfg["running_trade"] or 0)) if cfg else 2
        mp = float(cfg["max_profit"] or 0) if cfg else 0.0
        ml = float(cfg["max_loss"] or 0) if cfg else 0.0
        stopped = ""
        if not cfg:
            stopped = "off"
        elif str(cfg["status"] or "Off") != "On":
            stopped = "off"
        elif str(cfg["admin_status"] or "Off") != "On":
            stopped = "admin_off"
        elif mp > 0 and pnl_today >= mp:
            stopped = "max_profit"
        elif ml > 0 and pnl_today <= -ml:
            stopped = "max_loss"
        elif trades_today >= max(1, trade_limit):
            stopped = "trade_limit"
        elif open_n >= max(1, running_limit):
            stopped = "running_limit"
        out[seg] = {
            "open": open_n, "open_pnl": round(open_pnl, 2), "trades_today": trades_today,
            "pnl_today": round(pnl_today, 2), "trade_limit": trade_limit, "running_limit": running_limit,
            "max_profit": mp, "max_loss": ml, "status": str(cfg["status"] or "Off") if cfg else "Off",
            "admin_status": str(cfg["admin_status"] or "Off") if cfg else "Off", "stopped": stopped,
        }
    return out


# ============================================================================
# Security upgrade: password hashing (PBKDF2), session expiry, rate limiting
# + account helpers (script logs, profile, funds)
# ============================================================================
_RATE_BUCKETS = {}
_RATE_LOCK = _threading.Lock()


def hash_password(pw):
    pw = str(pw or "")
    salt = secrets.token_hex(16)
    dk = _hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), bytes.fromhex(salt), 120000)
    return "pbkdf2_sha256$120000$%s$%s" % (salt, dk.hex())


def is_password_hashed(stored):
    return isinstance(stored, str) and stored.startswith("pbkdf2_sha256$")


def verify_password(pw, stored):
    if stored is None:
        return False
    stored = str(stored)
    if stored.startswith("pbkdf2_sha256$"):
        try:
            _algo, iters, salt, digest = stored.split("$", 3)
            dk = _hashlib.pbkdf2_hmac("sha256", str(pw or "").encode("utf-8"), bytes.fromhex(salt), int(iters))
            return _hmac.compare_digest(dk.hex(), digest)
        except Exception:
            return False
    # legacy plain-text row (upgraded on successful login / migration)
    return _hmac.compare_digest(str(pw or ""), stored)


def hash_all_plaintext_passwords(conn):
    try:
        rows = conn.execute("SELECT id, password FROM users").fetchall()
        n = 0
        for r in rows:
            if not is_password_hashed(r["password"]):
                conn.execute("UPDATE users SET password=? WHERE id=?", (hash_password(r["password"] or ""), r["id"]))
                n += 1
        if n:
            conn.commit()
        return n
    except Exception:
        return 0


def _session_ttl_hours():
    try:
        return max(1.0, float(get_setting("session_ttl_hours", "24") or 24))
    except Exception:
        return 24.0


def _ist_now_s(offset_hours=0):
    return (ist_now() + timedelta(hours=offset_hours)).strftime("%Y-%m-%d %H:%M:%S")


def create_session(conn, user_id, ip=""):
    """Single active session per user, with server-side expiry (sliding TTL)."""
    token = secrets.token_hex(24)
    now_s = _ist_now_s(0)
    exp_s = _ist_now_s(_session_ttl_hours())
    conn.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
    conn.execute("INSERT INTO sessions (token, user_id, created_at, expires_at, last_seen, ip) VALUES (?,?,?,?,?,?)",
                 (token, user_id, now_s, exp_s, now_s, ip or ""))
    return token, exp_s


def rate_limit_count(key, window_sec):
    """Return (count, retry_after_seconds) for a rate-limit key (stored in SQLite)."""
    with _RATE_LOCK:
        now = _time.time()
        try:
            conn = db()
            r = conn.execute("SELECT count, start FROM rate_limits WHERE key=?", (key,)).fetchone()
            conn.close()
            if not r or now - float(r["start"] or 0) > window_sec:
                return 0, 0
            return int(r["count"] or 0), max(1, int(float(r["start"] or 0) + window_sec - now))
        except Exception:
            b = _RATE_BUCKETS.get(key)
            if not b or now - b["start"] > window_sec:
                return 0, 0
            return int(b["count"]), max(1, int(b["start"] + window_sec - now))


def rate_limit_hit(key, window_sec):
    with _RATE_LOCK:
        now = _time.time()
        try:
            conn = db()
            r = conn.execute("SELECT count, start FROM rate_limits WHERE key=?", (key,)).fetchone()
            if not r or now - float(r["start"] or 0) > window_sec:
                count, start = 1, now
                conn.execute("INSERT OR REPLACE INTO rate_limits (key, count, start) VALUES (?,?,?)", (key, count, start))
            else:
                count, start = int(r["count"] or 0) + 1, float(r["start"] or 0)
                conn.execute("UPDATE rate_limits SET count=? WHERE key=?", (count, key))
            conn.commit()
            conn.close()
            return count, max(1, int(start + window_sec - now))
        except Exception:
            b = _RATE_BUCKETS.get(key)
            if not b or now - b["start"] > window_sec:
                b = {"start": now, "count": 0}
                _RATE_BUCKETS[key] = b
            b["count"] += 1
            return int(b["count"]), max(1, int(b["start"] + window_sec - now))


def rate_limit_reset(key):
    with _RATE_LOCK:
        _RATE_BUCKETS.pop(key, None)
        try:
            conn = db()
            conn.execute("DELETE FROM rate_limits WHERE key=?", (key,))
            conn.commit()
            conn.close()
        except Exception:
            pass


def fmt_money_safe(v):
    try:
        return "Rs %.2f" % float(v or 0)
    except Exception:
        return "Rs 0.00"


# ============================================================================
# Platform features (SuperAdmin, real option chain, analytics, reconciliation,
# Q&A/bugs, advanced panels, themes/branding, reports, SMTP, exports)
# ============================================================================
import http.cookiejar as _http_cookiejar
import smtplib as _smtplib
from email.mime.text import MIMEText as _MIMEText
import exports as _exports  # noqa: E402

NSE_OC_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
THEMES = [
    {"id": "default", "name": "Default", "desc": "Aries teal & slate — original light panel", "swatches": ["#0d9488", "#0891b2", "#f1f5f9", "#0f172a"]},
    {"id": "deepmind", "name": "DeepMind", "desc": "Dark navy with violet & cyan accents", "swatches": ["#818cf8", "#22d3ee", "#0b1020", "#e5e7ff"]},
    {"id": "tradedesk", "name": "TradeDesk", "desc": "Bright broker-desk blue & white", "swatches": ["#1d4ed8", "#0ea5e9", "#eef4fb", "#0b2545"]},
    {"id": "quantdesk", "name": "QuantDesk", "desc": "Dark terminal with emerald signals", "swatches": ["#10b981", "#34d399", "#0a0f0d", "#e6f1ec"]},
]
THEME_IDS = [t["id"] for t in THEMES]
PERM_MODULES = [
    ("clients", "Clients & Client IP"), ("trades", "Trade History / Responses / Net P&L"),
    ("reconciliation", "Reconciliation & MatchPosition"), ("engine", "Engine Worker & Positions"),
    ("panels", "Panel Track"), ("plans", "Plans, Payments & Plan Requests"),
    ("coupons", "Coupons"), ("ai", "AI Research"), ("broker", "Broker Accounts"),
    ("reports", "Analytics, Reports & Logs"), ("system", "System, SMTP & Branding"),
    ("support", "Tickets, Q&A, Bugs & Updates"),
    ("signals", "Signals & Strategy Tags"),
    ("bots", "Strategy Bots, Scripts & Strategy Today"),
]

OC_SYMBOLS = {
    "NIFTY": {"type": "Indices", "label": "NIFTY 50", "lot": 65, "step": 50, "nse": True, "index_name": "NIFTY 50"},
    "BANKNIFTY": {"type": "Indices", "label": "NIFTY BANK", "lot": 30, "step": 100, "nse": True, "index_name": "NIFTY BANK"},
    "FINNIFTY": {"type": "Indices", "label": "NIFTY FIN SERVICE", "lot": 60, "step": 50, "nse": True, "index_name": "NIFTY FINANCIAL SERVICES"},
    "MIDCPNIFTY": {"type": "Indices", "label": "NIFTY MIDCAP SELECT", "lot": 120, "step": 25, "nse": True, "index_name": "NIFTY MIDCAP SELECT"},
    "SENSEX": {"type": "Indices", "label": "BSE SENSEX", "lot": 20, "step": 100, "nse": False},
    "RELIANCE": {"type": "Equity", "label": "RELIANCE", "lot": 500, "step": 10, "nse": True},
    "HDFCBANK": {"type": "Equity", "label": "HDFCBANK", "lot": 650, "step": 20, "nse": True},
    "TCS": {"type": "Equity", "label": "TCS", "lot": 225, "step": 50, "nse": True},
    "INFY": {"type": "Equity", "label": "INFY", "lot": 400, "step": 20, "nse": True},
    "ICICIBANK": {"type": "Equity", "label": "ICICIBANK", "lot": 700, "step": 20, "nse": True},
    "SBIN": {"type": "Equity", "label": "SBIN", "lot": 750, "step": 10, "nse": True},
}
_OC_SESSION = {"opener": None, "ts": 0.0}
_OC_CACHE = {}
_OC_META_CACHE = {}
_OC_LAST_QUOTES = {}
_OC_QUOTE_REFRESH = {}
_OC_LOCK = _threading.Lock()
_TRADE_LTP_NEEDED = {}
_TRADE_LTP_LAST_TRY = {}
_TRADE_LTP_WAKE = _threading.Event()


def set_setting(key, value):
    conn = db()
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)", (key, str(value)))
    conn.commit()
    conn.close()


def bump_panel_version():
    try:
        v = int(float(get_setting("panel_version", "1") or 1)) + 1
    except Exception:
        v = 1
    set_setting("panel_version", str(v))
    return v


def extend_service_end(s, days):
    base = max(s or TODAY, TODAY)
    try:
        return (datetime.strptime(base, "%Y-%m-%d") + timedelta(days=int(days or 30))).strftime("%Y-%m-%d")
    except Exception:
        return TODAY


def _branding_payload():
    themes = []
    for t in THEMES:
        themes.append(dict(t))
    active = get_setting("active_theme", "default")
    if active not in THEME_IDS:
        active = "default"
    return {
        "Status": True, "themes": themes, "Data": THEME_IDS, "active": active,
        "company_name": get_setting("company_name", COMPANY) or COMPANY,
        "logo_url": get_setting("logo_url", ""), "favicon_url": get_setting("favicon_url", ""),
        "brand_color": get_setting("brand_color", ""),
    }


def _oc_new_opener():
    cj = _http_cookiejar.CookieJar()
    opener = _urllib_request.build_opener(_urllib_request.HTTPCookieProcessor(cj))
    opener.addheaders = [("User-Agent", NSE_OC_UA), ("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"),
                         ("Accept-Language", "en-US,en;q=0.9"), ("Referer", "https://www.nseindia.com/")]
    opener.open("https://www.nseindia.com/option-chain", timeout=8).read()
    _OC_SESSION["opener"] = opener
    _OC_SESSION["ts"] = _time.time()
    return opener


def _oc_nse_json(opener, url):
    req = _urllib_request.Request(url, headers={
        "User-Agent": NSE_OC_UA, "Accept": "*/*", "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://www.nseindia.com/option-chain",
    })
    with opener.open(req, timeout=9) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def _oc_leg(d):
    d = d or {}
    def f(k):
        try:
            v = d.get(k)
            return float(v) if v not in (None, "") else 0.0
        except Exception:
            return 0.0
    return {
        "ltp": round(f("lastPrice"), 2), "chg": round(f("change"), 2), "chg_pct": round(f("pChange"), 2),
        "oi": int(f("openInterest")), "oi_chg_pct": round(f("pchangeinOpenInterest"), 2),
        "vol": int(f("totalTradedVolume")), "iv": round(f("impliedVolatility"), 2),
        "bid": round(f("bidprice") if f("bidprice") else f("buyPrice1"), 2),
        "ask": round(f("askPrice") if f("askPrice") else f("sellPrice1"), 2),
    }


def _oc_fetch_meta(sym, meta):
    now = _time.time()
    hit = _OC_META_CACHE.get(sym)
    if hit and now - hit[0] < 240:
        return hit[1]
    op = _OC_SESSION.get("opener")
    if not op or now - _OC_SESSION.get("ts", 0) > 180:
        op = _oc_new_opener()
    try:
        ci = _oc_nse_json(op, "https://www.nseindia.com/api/option-chain-contract-info?symbol=" + urllib.parse.quote(sym))
        exps = ci.get("expiryDates") or []
        if not exps:
            raise RuntimeError("no expiries returned")
        _OC_META_CACHE[sym] = (now, exps)
        return exps
    except Exception:
        _OC_SESSION["opener"] = None
        raise


def _oc_fetch_nse(sym, expiry=None):
    meta = OC_SYMBOLS.get(sym)
    if not meta or not meta.get("nse"):
        return None, "Real NSE option chain is not available for %s" % sym
    key0 = (sym, expiry or "")
    now = _time.time()
    hit = _OC_CACHE.get(key0)
    if hit and now - hit[0] < 12:
        return dict(hit[1]), None
    with _OC_LOCK:
        now = _time.time()
        hit = _OC_CACHE.get(key0)
        if hit and now - hit[0] < 12:
            return dict(hit[1]), None
        try:
            exps = _oc_fetch_meta(sym, meta)
            ex = None
            if expiry and expiry in exps:
                ex = expiry
            elif expiry:
                for e in exps:
                    if e.lower() == str(expiry).lower():
                        ex = e
                        break
            if not ex:
                ex = exps[0]
            op = _OC_SESSION.get("opener") or _oc_new_opener()
            url = ("https://www.nseindia.com/api/option-chain-v3?type=" + urllib.parse.quote(meta["type"])
                   + "&symbol=" + urllib.parse.quote(sym) + "&expiry=" + urllib.parse.quote(ex))
            try:
                j = _oc_nse_json(op, url)
            except Exception:
                _OC_SESSION["opener"] = None
                op = _oc_new_opener()
                j = _oc_nse_json(op, url)
            rec = j.get("records") or {}
            data = rec.get("data") or []
            if not data:
                return None, "NSE returned no option chain rows"
            underlying = float(rec.get("underlyingValue") or 0)
            rows = []
            for row in data:
                try:
                    k = float(row.get("strikePrice"))
                except Exception:
                    continue
                ce = _oc_leg(row.get("CE"))
                pe = _oc_leg(row.get("PE"))
                rows.append({"strike": k, "ce": ce, "pe": pe})
            if not rows:
                return None, "NSE option chain had no strikes"
            if underlying <= 0:
                # infer from OI-weighted or first positive premium near midpoint
                underlying = rows[len(rows) // 2]["strike"]
            atm = round(underlying / meta["step"]) * meta["step"]
            rows.sort(key=lambda r: r["strike"])
            nearest = min(range(len(rows)), key=lambda i: abs(rows[i]["strike"] - atm))
            lo = max(0, nearest - 6)
            hi = min(len(rows), lo + 13)
            lo = max(0, hi - 13)
            sel = rows[lo:hi]
            now2 = _time.time()
            for r in rows:
                r["atm"] = abs(r["strike"] - atm) < 1e-6
                r["ce"]["itm"] = r["strike"] < underlying
                r["pe"]["itm"] = r["strike"] > underlying
                for opt in ("ce", "pe"):
                    _OC_LAST_QUOTES[(sym, ex, r["strike"], opt.upper())] = {"ltp": r[opt]["ltp"], "ts": now2, "oi": r[opt]["oi"], "vol": r[opt]["vol"], "iv": r[opt]["iv"]}
            _OC_QUOTE_REFRESH[(sym, ex)] = now2
            exps_nse = rec.get("expiryDates") or exps
            spot_chg_pct, spot_chg, spot_prev = None, None, None
            if meta.get("index_name"):
                try:
                    mp = build_nse_market_payload()
                    if mp:
                        for it in mp.get("indices", []):
                            if it.get("symbol") == meta["index_name"]:
                                spot_chg_pct = it.get("change_pct")
                                spot_chg = it.get("change")
                                spot_prev = it.get("prev_close")
                                break
                except Exception:
                    pass
            payload = {
                "Status": True, "symbol": sym, "label": meta["label"], "type": meta["type"], "lot_size": meta["lot"],
                "step": meta["step"], "underlying": round(underlying, 2), "spot": round(underlying, 2),
                "spot_source": "NSE", "spot_change_pct": spot_chg_pct, "spot_change": spot_chg,
                "spot_prev_close": spot_prev, "source": "NSE",
                "data_source": "NSE option-chain-v3 (real CE/PE LTP, OI, volume)", "live": True,
                "expiry": ex, "expiries": exps_nse, "feed_timestamp": rec.get("timestamp") or "",
                "fetched_at": ist_now().strftime("%Y-%m-%d %H:%M:%S"), "strikes": sel,
                "strikes_count": len(rows), "message": "",
            }
            _OC_CACHE[key0] = (now2, payload)
            _OC_CACHE[(sym, ex)] = (now2, payload)
            return dict(payload), None
        except Exception as e:
            return None, "%s: %s" % (type(e).__name__, e)


def _oc_simulated(sym, expiry=None, reason=""):
    meta = OC_SYMBOLS.get(sym) or OC_SYMBOLS["NIFTY"]
    spot_map = {"NIFTY": 25728.55, "BANKNIFTY": 63909.6, "FINNIFTY": 28707.2, "SENSEX": 81200.0,
                "RELIANCE": 1246.0, "HDFCBANK": 1740.0, "TCS": 4100.0, "INFY": 1850.0, "ICICIBANK": 1290.0, "SBIN": 860.0}
    live_spot, live_chg, live_ts = None, None, ""
    if meta.get("index_name"):
        payload = build_nse_market_payload()
        if payload:
            for it in payload.get("indices", []):
                if it.get("symbol") == meta["index_name"] and it.get("price") is not None:
                    live_spot = float(it["price"]); live_chg = it.get("change_pct"); live_ts = payload.get("timestamp") or ""
                    break
    elif meta["type"] == "Equity":
        # use real-time-ish spot from fast feed if available; else base
        base = spot_map.get(sym, 1000.0)
        with _YAHOO_LOCK:
            pass
        live_spot = base
    spot = live_spot if live_spot is not None else (spot_map.get(sym, 1000.0) + random.uniform(-10, 10))
    step = float(meta["step"])
    atm = round(spot / step) * step
    strikes = []
    for k in range(-6, 7):
        strike = atm + k * step
        def leg(opt):
            intrinsic = max(spot - strike, 0.0) if opt == "CE" else max(strike - spot, 0.0)
            tv = max(4.0, spot * 0.0036 - abs(spot - strike) * 0.25 + random.uniform(-3, 3))
            ltp = round(intrinsic + tv, 2)
            return {"ltp": ltp, "chg": round(random.uniform(-8, 8), 2), "chg_pct": round(random.uniform(-12, 12), 2),
                    "oi": random.randint(15000, 900000), "vol": random.randint(5000, 450000), "iv": round(random.uniform(10, 22), 2),
                    "itm": (spot > strike) if opt == "CE" else (strike > spot)}
        strikes.append({"strike": strike, "ce": leg("CE"), "pe": leg("PE"), "atm": abs(strike - atm) < 1})
    import datetime as _dt
    base_day = ist_now().date()
    exps = []
    d = base_day + timedelta(days=1)
    while len(exps) < 4:
        if d.weekday() == 1:
            exps.append(d.strftime("%d-%b-%Y"))
        d += timedelta(days=1)
    ex = expiry or exps[0]
    return {"Status": True, "symbol": sym, "label": meta["label"], "type": meta["type"], "lot_size": meta["lot"], "step": meta["step"],
            "underlying": round(spot, 2), "spot": round(spot, 2), "spot_source": "NSE" if live_spot is not None else "simulated",
            "spot_change_pct": live_chg, "live_timestamp": live_ts, "source": "SIMULATED",
            "data_source": "Simulated ladder around live spot", "live": False, "expiry": ex, "expiries": exps,
            "feed_timestamp": "", "fetched_at": ist_now().strftime("%Y-%m-%d %H:%M:%S"), "strikes": strikes,
            "strikes_count": 13, "message": "NSE option chain unavailable (" + (reason or "fallback") + ") — showing simulated premiums around live spot."}


def _oc_chain(sym, expiry=None):
    sym = (sym or "NIFTY").upper().strip()
    if sym not in OC_SYMBOLS:
        return _oc_simulated(sym, expiry, "unsupported symbol")
    payload, err = _oc_fetch_nse(sym, expiry)
    if payload:
        return payload
    sim = _oc_simulated(sym, expiry, err)
    if err:
        sim["message"] = "NSE option chain unavailable (" + err + ") — showing simulated premiums around live spot."
    return sim


def _oc_find_strike(payload, strike):
    try:
        k = float(strike)
    except Exception:
        return None
    for s in payload.get("strikes") or []:
        if abs(float(s.get("strike", 0)) - k) < 1e-6:
            return s
    return None


_TRADE_CONTRACT_RE = re.compile(r"^([A-Z]+)(\d{2}[A-Z]{3}\d{2})([CP])(\d+(?:\.\d+)?)$")


def _parse_nse_option_contract(contract):
    """Parse e.g. NIFTY29DEC26C25300 -> ('NIFTY', '29-Dec-2026', 25300.0, 'CE') for NSE-supported symbols."""
    m = _TRADE_CONTRACT_RE.match(str(contract or "").upper())
    if not m:
        return None
    sym, exp_tag, opt, strike = m.group(1), m.group(2), m.group(3), float(m.group(4))
    if sym not in OC_SYMBOLS or not OC_SYMBOLS[sym].get("nse"):
        return None
    try:
        exp = datetime.strptime(exp_tag, "%d%b%y").strftime("%d-%b-%Y")
    except Exception:
        return None
    return sym, exp, strike, ("CE" if opt == "C" else "PE")


def _trade_option_quote(d):
    """Real NSE option LTP for a trade's option contract (None when unavailable yet/unsupported)."""
    parsed = _parse_nse_option_contract(d.get("contract_symbol"))
    if not parsed:
        return None
    sym, exp, strike, opt = parsed
    key = (sym, exp)
    _TRADE_LTP_NEEDED[key] = _time.time()
    _TRADE_LTP_WAKE.set()
    q = _OC_LAST_QUOTES.get((sym, exp, strike, opt))
    if q and q.get("ltp") is not None and float(q["ltp"]) > 0:
        return round(float(q["ltp"]), 2)
    return None


def _option_contract_live_ltp(contract, sync=False):
    """Real NSE LTP for a contract symbol. sync=True fetches synchronously (used on exit clicks)."""
    parsed = _parse_nse_option_contract(contract)
    if not parsed:
        return None
    sym, exp, strike, opt = parsed
    key = (sym, exp, strike, opt)
    now = _time.time()
    q = _OC_LAST_QUOTES.get(key)
    fresh = bool(q and q.get("ltp") is not None and float(q["ltp"]) > 0)
    if fresh and (not sync or now - float(q.get("ts") or 0) <= 6):
        return round(float(q["ltp"]), 2)
    if sync:
        _TRADE_LTP_NEEDED[(sym, exp)] = now
        try:
            _oc_fetch_nse(sym, exp)
        except Exception:
            pass
        q = _OC_LAST_QUOTES.get(key)
        if q and q.get("ltp") is not None and float(q["ltp"]) > 0:
            return round(float(q["ltp"]), 2)
    return round(float(q["ltp"]), 2) if fresh else None


def _trade_ltp_loop():
    """Background refresh of real NSE option LTPs for option contracts appearing in Trade History."""
    while True:
        try:
            _TRADE_LTP_WAKE.wait(timeout=6)
            _TRADE_LTP_WAKE.clear()
            now = _time.time()
            for key in list(_TRADE_LTP_NEEDED.keys()):
                if now - _TRADE_LTP_NEEDED.get(key, 0) > 300:
                    _TRADE_LTP_NEEDED.pop(key, None)
                    continue
                if now - _TRADE_LTP_LAST_TRY.get(key, 0) < 8:
                    continue
                _TRADE_LTP_LAST_TRY[key] = now
                sym, exp = key
                try:
                    _oc_fetch_nse(sym, exp)
                except Exception:
                    pass
        except Exception:
            _time.sleep(1)


def _manual_option_ltp(notes, entry_px):
    """Live (or model) premium for a manually traded option position."""
    sym = str(notes.get("underlying") or "NIFTY").upper()
    exp = str(notes.get("expiry") or "")
    opt = str(notes.get("option_type") or "CE").upper()
    try:
        strike = float(notes.get("strike") or 0)
    except Exception:
        strike = 0.0
    entry_px = float(entry_px or 0)
    if strike > 0:
        key = (sym, exp, strike, opt)
        now = _time.time()
        q = _OC_LAST_QUOTES.get(key)
        need = (not q) or (now - q.get("ts", 0) > 10)
        if need and OC_SYMBOLS.get(sym, {}).get("nse") and (now - _OC_QUOTE_REFRESH.get((sym, exp), 0) > 8):
            _OC_QUOTE_REFRESH[(sym, exp)] = now
            try:
                p, _err = _oc_fetch_nse(sym, exp)
                if p:
                    q = _OC_LAST_QUOTES.get(key)
            except Exception:
                pass
        if q and q.get("ltp") is not None and float(q["ltp"]) > 0:
            return round(float(q["ltp"]), 2)
        # model fallback from live spot vs entry spot
        spot, _live = _engine_spot(sym if sym in ENGINE_INDEX_QUOTE else "NIFTY")
        if sym not in ENGINE_INDEX_QUOTE:
            base_map = {"RELIANCE": 1246.0, "HDFCBANK": 1740.0, "TCS": 4100.0, "INFY": 1850.0, "ICICIBANK": 1290.0, "SBIN": 860.0, "SENSEX": 81200.0}
            spot = base_map.get(sym, 1000.0)
        entry_spot = float(notes.get("entry_spot") or spot)
        moneyness = abs(spot - strike)
        delta = 0.55 if moneyness <= 100 else (0.38 if moneyness <= 300 else 0.2)
        if (opt == "CE" and spot > strike) or (opt == "PE" and spot < strike):
            delta += 0.2
        move = (spot - entry_spot) * delta * (1 if opt == "CE" else -1)
        return round(max(1.0, entry_px + move), 2)
    return round(entry_px, 2)


def _resp_raw_obj(res):
    raw = res.get("raw")
    obj = {"order_id": res.get("order_id"), "order_status": res.get("status"), "mode": res.get("mode"),
           "message": res.get("message"), "fallback_reason": res.get("fallback_reason")}
    if isinstance(raw, dict):
        obj["broker_response"] = raw
    elif raw not in (None, ""):
        obj["broker_response"] = raw
    return obj


def _order_json_fields(res, side, symbol, trading_symbol, exchange, qty, price, order_type, product, strategy, broker_name="", is_exit=False, exit_reason=""):
    """Build DB fields + original-style broker JSON (nOrdNo, stat, stCode, Orderdetail, Response, ExitResponse)."""
    ok = bool(res.get("ok"))
    oid = res.get("order_id") or ""
    n_ord = oid or "-"
    stat = "Ok" if ok else "Rejected"
    st_code = "200" if ok else "400"
    ord_detail = "%s %g %s @ %.2f %s %s%s" % (side, float(qty or 0), trading_symbol or symbol, float(price or 0), order_type, product,
                                             (" | " + exit_reason) if exit_reason else "")
    raw_obj = _resp_raw_obj(res)
    if is_exit:
        raw_obj["exit_reason"] = exit_reason
    msg = (res.get("message") or "") + ((" | " + res["fallback_reason"]) if res.get("fallback_reason") else "")
    if is_exit:
        msg = "%s exit @ %.2f - %s" % (str(exit_reason or "EXIT"), float(res.get("filled_price") or price or 0), msg)
    resp_obj = {
        "nOrdNo": n_ord, "stat": stat, "stCode": st_code, "Orderdetail": ord_detail,
        "Response": raw_obj, "ExitResponse": raw_obj if is_exit else None,
        "strategy": strategy, "symbol": symbol, "trading_symbol": trading_symbol or symbol,
        "exchange": exchange, "side": side, "qty": float(qty or 0), "price": float(price or 0),
        "filled_price": res.get("filled_price") or price, "mode": res.get("mode") or ("LIVE" if ok and not res.get("fallback_reason") else "PAPER"),
        "broker": broker_name, "message": msg, "matched": 1 if ok else 0,
    }
    return {
        "nord_no": n_ord, "stat": stat, "st_code": st_code, "order_detail": ord_detail,
        "response_json": json.dumps(resp_obj), "exit_response_json": json.dumps(resp_obj) if is_exit else "",
        "broker_name": broker_name, "side": side, "source": "engine" if strategy != "Option Chain" else "manual",
        "message": msg[:400], "status_text": stat, "status_code": 200 if ok else 400, "matched": 1 if ok else 0,
        "price": res.get("filled_price") or price, "qty": float(qty or 0),
        "order_no": n_ord, "strategy": strategy, "symbol": trading_symbol or symbol,
        "order_type": order_type, "product": product, "exchange": exchange, "created_at": "",
    }


def _insert_trade_response(conn, username, strategy, symbol, now_str, f):
    conn.execute("""INSERT INTO trade_responses (username, strategy, symbol, order_no, status_text, status_code, order_type, product, exchange,
                    price, qty, message, matched, created_at, broker_name, nord_no, stat, st_code, order_detail, response_json, exit_response_json, side, source)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                 (username, strategy, symbol, f.get("order_no"), f.get("status_text"), f.get("status_code"), f.get("order_type"), f.get("product"),
                  f.get("exchange"), f.get("price"), f.get("qty"), f.get("message"), f.get("matched"), now_str, f.get("broker_name"),
                  f.get("nord_no"), f.get("stat"), f.get("st_code"), f.get("order_detail"), f.get("response_json"), f.get("exit_response_json") or "",
                  f.get("side"), f.get("source")))


def _parse_json_field(s, default=None):
    if isinstance(s, (dict, list)):
        return s
    if s in (None, ""):
        return default
    try:
        v = json.loads(s)
        return v if v is not None else default
    except Exception:
        return default if default is not None else s


def _tr_public(r):
    d = row_dict(r)
    d["matched"] = bool(d.get("matched"))
    try:
        stc = int(float(d.get("status_code") or 0))
    except Exception:
        stc = 0
    rj = _parse_json_field(d.get("response_json"), None)
    ej = _parse_json_field(d.get("exit_response_json"), None)
    stat = d.get("stat") or ("Ok" if (d.get("status_text") or "").lower() in ("ok", "accepted", "complete") else (d.get("status_text") or "Error"))
    st_code = str(d.get("st_code") or (stc or (200 if stat == "Ok" else 400)))
    nord = d.get("nord_no") or d.get("order_no") or "-"
    detail = d.get("order_detail") or "%s | %s | %s | qty %s @ %s" % (
        d.get("order_type") or "-", d.get("product") or "-", d.get("exchange") or "-",
        ("%g" % float(d["qty"])) if d.get("qty") not in (None, "") else "-",
        ("%.2f" % float(d["price"])) if d.get("price") not in (None, "") else "-")
    if not isinstance(rj, dict):
        rj = {"order_no": d.get("order_no"), "status": d.get("status_text"), "status_code": d.get("status_code"),
              "message": d.get("message"), "price": d.get("price"), "qty": d.get("qty"), "symbol": d.get("symbol")}
    d["nOrdNo"] = nord; d["stat"] = stat; d["stCode"] = st_code; d["Orderdetail"] = detail
    d["Response"] = rj; d["ExitResponse"] = ej if isinstance(ej, dict) else None
    d["nord_no"] = nord; d["stat"] = stat; d["st_code"] = st_code; d["order_detail"] = detail
    d["side"] = d.get("side") or ""
    d["broker_name"] = d.get("broker_name") or ""
    d["source"] = d.get("source") or ("legacy" if not d.get("response_json") else "engine")
    return d


def _smtp_send(to_addr, subject, body, kind="test"):
    host = (get_setting("smtp_host", "") or "").strip()
    try:
        port = int(float(get_setting("smtp_port", "587") or 587))
    except Exception:
        port = 587
    user = get_setting("smtp_user", "") or ""
    pwd = get_setting("smtp_pass", "") or ""
    frm = (get_setting("smtp_from", "") or user or "").strip()
    tls = get_setting("smtp_tls", "1") == "1"
    status, err = "FAILED", ""
    if not host or not frm or not (to_addr or "").strip():
        err = "SMTP is not configured (set SMTP host, From address and recipient in System Settings)"
    else:
        try:
            msg = _MIMEText(body, "plain", "utf-8")
            msg["Subject"] = subject
            msg["From"] = frm
            msg["To"] = to_addr
            with _smtplib.SMTP(host, port, timeout=10) as srv:
                if tls:
                    try:
                        srv.starttls()
                    except Exception:
                        pass
                if user:
                    srv.login(user, pwd)
                srv.sendmail(frm, [to_addr], msg.as_string())
            status = "SENT"
        except Exception as e:
            err = "%s: %s" % (type(e).__name__, e)
    try:
        conn = db()
        conn.execute("INSERT INTO email_log (to_addr, subject, body, status, error, kind, created_at) VALUES (?,?,?,?,?,?,?)",
                     (to_addr or "", subject, (body or "")[:3000], status, err[:500], kind, ist_now().strftime("%Y-%m-%d %H:%M:%S")))
        conn.commit(); conn.close()
    except Exception:
        pass
    return status == "SENT", err


# ============================================================================
# Broker Advice — Trendlyne broker-consensus proxy/cache
# ============================================================================
BROKER_ADVICE_SOURCE_URL = os.environ.get(
    "BROKER_ADVICE_SOURCE_URL",
    "https://newpenal.deepmindinfotech.com/backend/trendlyne/cards?limit=10000&search=",
)
BROKER_ADVICE_CACHE_TTL = 15 * 60
try:
    BROKER_ADVICE_POLL_SECONDS = max(30, int(os.environ.get("BROKER_ADVICE_POLL_SECONDS", "60") or 60))
except Exception:
    BROKER_ADVICE_POLL_SECONDS = 60
_BROKER_ADVICE_LOCK = _threading.Lock()
_BROKER_ADVICE_SOURCE_LABEL = "Trendlyne broker-consensus feed via Master Research"
_BROKER_ADVICE_MEM = {
    "payload": None, "fetched_at": "", "fetched_ts": 0.0, "etag": "",
    "fingerprint": "", "data_updated_at": "", "last_checked_at": "", "revision": 0,
}


def _broker_advice_counts(items):
    counts = {"ALL": len(items), "BUY": 0, "ACCUMULATE": 0, "HOLD": 0, "SELL": 0}
    for item in items:
        cat = str((item or {}).get("category") or "").strip().upper()
        if cat in counts and cat != "ALL":
            counts[cat] += 1
    return counts


def _normalize_broker_advice(payload):
    if not isinstance(payload, dict):
        raise ValueError("Broker Advice upstream returned an invalid response")
    items = payload.get("data")
    if not isinstance(items, list):
        raise ValueError("Broker Advice upstream response has no stock list")
    return {
        "status": True,
        "data": items,
        "counts": _broker_advice_counts(items),
        "totalItems": len(items),
        "totalPages": 1,
    }


def _ensure_broker_advice_schema(conn):
    conn.execute(
        """CREATE TABLE IF NOT EXISTS broker_advice_cache (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            payload TEXT NOT NULL,
            fetched_at TEXT,
            fetched_ts REAL DEFAULT 0,
            source_url TEXT,
            etag TEXT DEFAULT '',
            fingerprint TEXT DEFAULT '',
            data_updated_at TEXT DEFAULT '',
            last_checked_at TEXT DEFAULT '',
            revision INTEGER DEFAULT 0
        )"""
    )
    cols = {r[1] for r in conn.execute("PRAGMA table_info(broker_advice_cache)").fetchall()}
    for name, ddl in (
        ("etag", "TEXT DEFAULT ''"),
        ("fingerprint", "TEXT DEFAULT ''"),
        ("data_updated_at", "TEXT DEFAULT ''"),
        ("last_checked_at", "TEXT DEFAULT ''"),
        ("revision", "INTEGER DEFAULT 0"),
    ):
        if name not in cols:
            try:
                conn.execute("ALTER TABLE broker_advice_cache ADD COLUMN %s %s" % (name, ddl))
            except Exception:
                pass


def _fetch_broker_advice_upstream(etag=""):
    """Fetch upstream with If-None-Match; returns (payload, etag, sha256, not_modified)."""
    import hashlib as _hashlib
    headers = {
        "User-Agent": "Mozilla/5.0 (Aries Broker Advice)",
        "Accept": "application/json",
        "Accept-Encoding": "identity",
        "Referer": "https://software.masterresearch.co.in/",
    }
    if etag:
        headers["If-None-Match"] = etag
    req = _urllib_request.Request(BROKER_ADVICE_SOURCE_URL, headers=headers)
    try:
        resp = _urllib_request.urlopen(req, timeout=30)
    except Exception as exc:
        if getattr(exc, "code", None) == 304:
            return None, etag, "", True
        raise
    with resp:
        raw = resp.read(20 * 1024 * 1024)
        response_etag = str(resp.headers.get("ETag") or "")
    parsed = json.loads(raw.decode("utf-8", "replace"))
    return _normalize_broker_advice(parsed), response_etag or etag, _hashlib.sha256(raw).hexdigest(), False


def _broker_advice_state_from_row(row, now_ts=None):
    if not row:
        return None
    try:
        payload = json.loads(row["payload"])
    except Exception:
        return None
    keys = set(row.keys())
    fetched_at = row["fetched_at"] or ""
    return {
        "payload": payload,
        "fetched_at": fetched_at,
        "fetched_ts": float(row["fetched_ts"] or now_ts or _time.time()),
        "etag": (row["etag"] if "etag" in keys else "") or "",
        "fingerprint": (row["fingerprint"] if "fingerprint" in keys else "") or "",
        "data_updated_at": ((row["data_updated_at"] if "data_updated_at" in keys else "") or fetched_at),
        "last_checked_at": ((row["last_checked_at"] if "last_checked_at" in keys else "") or fetched_at),
        "revision": int((row["revision"] if "revision" in keys else 0) or 0),
    }


def _broker_advice_meta(state, *, stale=False, warning="", changed=False):
    return {
        "payload": state["payload"],
        "fetched_at": state.get("fetched_at") or "",
        "fetched_ts": float(state.get("fetched_ts") or 0.0),
        "etag": state.get("etag") or "",
        "fingerprint": state.get("fingerprint") or "",
        "data_updated_at": state.get("data_updated_at") or state.get("fetched_at") or "",
        "last_checked_at": state.get("last_checked_at") or state.get("fetched_at") or "",
        "revision": int(state.get("revision") or 0),
        "stale": bool(stale),
        "warning": warning,
        "changed": bool(changed),
        "source": _BROKER_ADVICE_SOURCE_LABEL,
    }


def _refresh_broker_advice(force_network=True):
    """Conditional GET upstream; update cache + revision only when stock data changed."""
    with _BROKER_ADVICE_LOCK:
        now_ts = _time.time()
        conn = db()
        try:
            _ensure_broker_advice_schema(conn)
            row = conn.execute("SELECT * FROM broker_advice_cache WHERE id=1").fetchone()
        finally:
            conn.close()
        if _BROKER_ADVICE_MEM.get("payload"):
            current = dict(_BROKER_ADVICE_MEM)
        else:
            current = _broker_advice_state_from_row(row, now_ts)

        try:
            fetched, etag, fingerprint, not_modified = _fetch_broker_advice_upstream(
                (current or {}).get("etag") or ""
            )
            checked_at = ist_now().strftime("%Y-%m-%d %H:%M:%S")
            if not_modified and current:
                current["last_checked_at"] = checked_at
                current["stale"] = False
                current["warning"] = ""
                conn = db()
                try:
                    _ensure_broker_advice_schema(conn)
                    conn.execute(
                        "UPDATE broker_advice_cache SET last_checked_at=?, source_url=? WHERE id=1",
                        (checked_at, BROKER_ADVICE_SOURCE_URL),
                    )
                    conn.commit()
                finally:
                    conn.close()
                _BROKER_ADVICE_MEM.update({k: current.get(k) for k in (
                    "payload", "fetched_at", "fetched_ts", "etag", "fingerprint",
                    "data_updated_at", "last_checked_at", "revision",
                )})
                return _broker_advice_meta(current, changed=False)

            changed = bool(
                not current or not current.get("payload") or
                (fingerprint and fingerprint != (current.get("fingerprint") or ""))
            )
            if changed:
                revision = int((current or {}).get("revision") or 0) + 1
                new_state = {
                    "payload": fetched,
                    "fetched_at": checked_at,
                    "fetched_ts": now_ts,
                    "etag": etag,
                    "fingerprint": fingerprint,
                    "data_updated_at": checked_at,
                    "last_checked_at": checked_at,
                    "revision": revision,
                }
                encoded = json.dumps(fetched, ensure_ascii=False)
                conn = db()
                try:
                    _ensure_broker_advice_schema(conn)
                    conn.execute(
                        """INSERT OR REPLACE INTO broker_advice_cache
                           (id,payload,fetched_at,fetched_ts,source_url,etag,fingerprint,
                            data_updated_at,last_checked_at,revision)
                           VALUES (1,?,?,?,?,?,?,?,?,?)""",
                        (encoded, checked_at, now_ts, BROKER_ADVICE_SOURCE_URL, etag,
                         fingerprint, checked_at, checked_at, revision),
                    )
                    conn.commit()
                finally:
                    conn.close()
                _BROKER_ADVICE_MEM.update(new_state)
                return _broker_advice_meta(new_state, changed=True)

            # Upstream returned 200 with the same content: update validator/check time only.
            if current:
                current["etag"] = etag or current.get("etag") or ""
                current["last_checked_at"] = checked_at
                current["stale"] = False
                current["warning"] = ""
                conn = db()
                try:
                    _ensure_broker_advice_schema(conn)
                    conn.execute(
                        """UPDATE broker_advice_cache
                           SET etag=?, fingerprint=?, last_checked_at=?, source_url=? WHERE id=1""",
                        (current["etag"], fingerprint or current.get("fingerprint") or "", checked_at,
                         BROKER_ADVICE_SOURCE_URL),
                    )
                    conn.commit()
                finally:
                    conn.close()
                _BROKER_ADVICE_MEM.update({k: current.get(k) for k in (
                    "payload", "fetched_at", "fetched_ts", "etag", "fingerprint",
                    "data_updated_at", "last_checked_at", "revision",
                )})
                return _broker_advice_meta(current, changed=False)
            raise ValueError("Upstream returned no usable Broker Advice data")
        except Exception as exc:
            # Serve cached data (even if old) rather than breaking the page.
            warning = "Upstream refresh failed; showing cached data: %s" % str(exc)[:180]
            if current and current.get("payload"):
                return _broker_advice_meta(current, stale=True, warning=warning, changed=False)
            if row:
                cached = _broker_advice_state_from_row(row, now_ts)
                if cached:
                    _BROKER_ADVICE_MEM.update(cached)
                    return _broker_advice_meta(cached, stale=True, warning=warning, changed=False)
            raise


def _get_broker_advice_payload(force=False):
    """Return current snapshot from memory/DB; fetch only if missing, stale or forced."""
    if not force and _BROKER_ADVICE_MEM.get("payload"):
        age = _time.time() - float(_BROKER_ADVICE_MEM.get("fetched_ts") or 0)
        if age < BROKER_ADVICE_CACHE_TTL:
            return _broker_advice_meta(dict(_BROKER_ADVICE_MEM), changed=False)
    if not force:
        with _BROKER_ADVICE_LOCK:
            conn = db()
            try:
                _ensure_broker_advice_schema(conn)
                row = conn.execute("SELECT * FROM broker_advice_cache WHERE id=1").fetchone()
            finally:
                conn.close()
            state = _broker_advice_state_from_row(row)
            if state:
                _BROKER_ADVICE_MEM.update(state)
                age = _time.time() - float(state.get("fetched_ts") or 0)
                if age < BROKER_ADVICE_CACHE_TTL:
                    return _broker_advice_meta(state, changed=False)
    return _refresh_broker_advice(force_network=True)


def _broker_advice_worker_loop():
    _time.sleep(4.0)
    while True:
        try:
            _refresh_broker_advice(force_network=True)
        except Exception:
            pass
        _time.sleep(BROKER_ADVICE_POLL_SECONDS)


# ============================================================================
# Request handler
# ============================================================================
class Handler(BaseHTTPRequestHandler):
    server_version = "AriesPanel"

    def version_string(self):
        return "AriesPanel"

    def log_message(self, fmt, *args):
        pass

    SECURITY_HEADERS = {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Permissions-Policy": "geolocation=(), microphone=(), camera=(), payment=()",
        "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
        "Content-Security-Policy": (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' data: https://fonts.gstatic.com; "
            "img-src 'self' data: https:; "
            "connect-src 'self' https: wss: ws:; "
            "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
        ),
    }

    # ---------- low-level helpers ----------
    def _send(self, status, payload, content_type="application/json", extra_headers=None):
        if isinstance(payload, (dict, list)):
            body = json.dumps(payload).encode("utf-8")
        elif isinstance(payload, str):
            body = payload.encode("utf-8")
        else:
            body = payload
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        headers = dict(self.SECURITY_HEADERS)
        if extra_headers:
            headers.update({str(k): str(v) for k, v in extra_headers.items()})
        for hk, hv in headers.items():
            self.send_header(hk, hv)
        self.end_headers()
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def _json_body(self):
        try:
            n = int(self.headers.get("Content-Length", 0) or 0)
            if n <= 0:
                return {}
            raw = self.rfile.read(n)
            return json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            return {}

    def _current_user(self):
        auth = self.headers.get("Authorization", "")
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else None
        self._auth_error = None
        if not token:
            return None, None
        conn = db()
        row = conn.execute("SELECT s.expires_at AS _exp, s.created_at AS _cre, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?", (token,)).fetchone()
        if not row:
            conn.close()
            self._auth_error = "Session expired or invalid — please sign in again."
            return None, None
        now = ist_now()
        now_s = now.strftime("%Y-%m-%d %H:%M:%S")
        expired = False
        exp = row["_exp"]
        cre = row["_cre"] or now_s
        if exp:
            try:
                expired = datetime.strptime(str(exp)[:19], "%Y-%m-%d %H:%M:%S") <= now
            except Exception:
                expired = False
        try:
            if datetime.strptime(str(cre)[:19], "%Y-%m-%d %H:%M:%S") + timedelta(days=7) <= now:
                expired = True
        except Exception:
            pass
        if expired:
            conn.execute("DELETE FROM sessions WHERE token=?", (token,))
            conn.commit()
            conn.close()
            self._auth_error = "Session expired — please sign in again."
            return None, None
        try:
            conn.execute("UPDATE sessions SET last_seen=?, expires_at=? WHERE token=?", (now_s, _ist_now_s(_session_ttl_hours()), token))
            conn.commit()
        except Exception:
            pass
        conn.close()
        self._current_token = token
        return token, row

    def _require(self, roles=None):
        token, user = self._current_user()
        if not user:
            self._send(401, {"Status": False, "status": False, "message": getattr(self, "_auth_error", None) or "Missing Authentication Token"})
            return None
        if roles and user["role"] not in roles:
            self._send(403, {"Status": False, "status": False, "message": "Admin privileges required"})
            return None
        return user

    # ---------- WebSocket quote stream ----------
    def _serve_ws(self):
        key = self.headers.get("Sec-WebSocket-Key", "")
        if not key:
            return self._send(400, {"Status": False, "message": "WebSocket key missing"})
        accept = _ws_accept_key(key)
        try:
            self.wfile.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n").encode("ascii"))
            self.wfile.flush()
        except Exception:
            self.close_connection = True
            return
        sock = self.connection
        buf = b""
        last = 0.0
        try:
            _ws_send_frame(sock, json.dumps({"type": "hello", "stream": "quotes", "interval_ms": 1000, "market_open": nse_market_open_now()}))
            while True:
                now = _time.time()
                if now - last >= 1.0:
                    try:
                        _ws_send_frame(sock, json.dumps(build_ws_quotes_payload()))
                    except Exception:
                        break
                    last = now
                try:
                    r, _, _ = _select.select([sock], [], [], 0.05)
                except Exception:
                    break
                if not r:
                    continue
                try:
                    chunk = sock.recv(4096)
                except Exception:
                    break
                if not chunk:
                    break
                buf += chunk
                frames, buf = _ws_parse_frames(buf)
                closed = False
                for opcode, payload in frames:
                    if opcode == 0x8:
                        try:
                            _ws_send_frame(sock, b"", opcode=0x8)
                        except Exception:
                            pass
                        closed = True
                        break
                    if opcode == 0x9:
                        try:
                            _ws_send_frame(sock, payload, opcode=0xA)
                        except Exception:
                            pass
                if closed:
                    break
        except Exception:
            pass
        finally:
            self.close_connection = True

    # ---------- static files ----------
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path == "/ws/quotes" and self.headers.get("Upgrade", "").lower() == "websocket":
            return self._serve_ws()
        if path.startswith("/backend/"):
            return self._api("GET", path, {}, dict(urllib.parse.parse_qs(parsed.query)))
        # static — prefer the built React frontend (frontend/dist) when present,
        # falling back to the legacy public/ SPA otherwise.
        dist_index = os.path.join(FRONTEND_DIST, "index.html")
        has_spa = os.path.isfile(dist_index)
        spa_entry = dist_index if has_spa else os.path.join(PUBLIC_DIR, "index.html")
        if path in ("/", "/index.html"):
            return self._file(spa_entry, "text/html; charset=utf-8")
        # Single-segment React routes must not be mistaken for Aries-style /<username> broker callbacks.
        single_segment_spa = ("/login", "/forgot-password", "/broker-guides", "/broker-advice", "/favicon.ico")
        m_user = re.match(r"^/([A-Za-z0-9_-]{3,32})/?$", path)
        if m_user and path != "/assets" and path not in single_segment_spa:
            q = dict(urllib.parse.parse_qs(parsed.query))
            q["_path_username"] = [m_user.group(1)]
            proto = (self.headers.get("X-Forwarded-Proto") or "http").split(",")[0].strip() or "http"
            host = self.headers.get("Host") or ("localhost:%d" % DEFAULT_PORT)
            q["_redirect_uri"] = [proto + "://" + host + path]
            return self.api_broker_callback(q)
        if path.startswith("/assets/") or path.startswith("/docs/"):
            base_prefix = "/assets/" if path.startswith("/assets/") else "/docs/"
            rel = path[len(base_prefix):]
            safe = os.path.normpath(rel).replace("\\", "/")
            if safe.startswith("..") or os.path.isabs(safe):
                return self._send(404, "Not found", "text/plain")
            if has_spa:
                candidate = os.path.join(FRONTEND_DIST, base_prefix.strip("/"), safe)
                if os.path.isfile(candidate):
                    return self._file(candidate)
            fpath = os.path.join(PUBLIC_DIR, base_prefix.strip("/"), safe)
            if not os.path.isfile(fpath) and base_prefix == "/assets/":
                # Legacy app assets (app.js / styles.css) live directly under public/
                fpath = os.path.join(PUBLIC_DIR, safe)
            return self._file(fpath)
        # History-API SPA fallback for the React router (/admin/*, /user/*, etc.).
        if has_spa and "." not in os.path.basename(path):
            return self._file(dist_index, "text/html; charset=utf-8")
        return self._send(404, "Not found", "text/plain")

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/backend/"):
            body = self._json_body()
            return self._api("POST", parsed.path, body, dict(urllib.parse.parse_qs(parsed.query)))
        self._send(404, {"status": False, "message": "Not found"})

    def do_PUT(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/backend/"):
            body = self._json_body()
            return self._api("PUT", parsed.path, body, dict(urllib.parse.parse_qs(parsed.query)))
        self._send(404, {"status": False, "message": "Not found"})

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/backend/"):
            body = self._json_body()
            return self._api("DELETE", parsed.path, body, dict(urllib.parse.parse_qs(parsed.query)))
        self._send(404, {"status": False, "message": "Not found"})

    def _file(self, fpath, ctype=None):
        if not os.path.isfile(fpath):
            return self._send(404, "Not found", "text/plain")
        if ctype is None:
            ext = os.path.splitext(fpath)[1].lower()
            ctype = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
                     ".mjs": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                     ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
                     ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon",
                     ".woff": "font/woff", ".woff2": "font/woff2", ".map": "application/json",
                     ".pdf": "application/pdf"}.get(ext, "application/octet-stream")
        with open(fpath, "rb") as f:
            data = f.read()
        self._send(200, data, ctype)

    # ========================================================================
    # API router
    # ========================================================================
    def _api(self, method, path, body, query):
        try:
            return self._route(method, path, body, query)
        except Exception:  # noqa
            import traceback
            traceback.print_exc()
            self._send(500, {"status": False, "Status": False, "message": "Internal server error — please try again or contact support."})

    def _route(self, method, path, body, query):
        p = path[len("/backend"):]
        p = "/" + p.strip("/") if p.strip("/") else "/"
        key = (method, p)

        # ---------------- public ----------------
        if key == ("POST", "/login"):
            return self.api_login(body)
        if key == ("POST", "/register"):
            return self.api_register(body)
        if key == ("POST", "/forgot-password"):
            return self.api_forgot_password(body)
        if key == ("POST", "/reset-password"):
            return self.api_reset_password(body)
        if method == "GET" and p.lower() == "/broker/dhan":
            return self.api_dhan_callback(query)
        if method == "GET" and (p == "/broker/callback" or p.startswith("/broker/callback/")):
            if p.startswith("/broker/callback/"):
                query = dict(query)
                query["_path_username"] = [urllib.parse.unquote(p[len("/broker/callback/"):].strip("/"))]
                proto = (self.headers.get("X-Forwarded-Proto") or "http").split(",")[0].strip() or "http"
                host = self.headers.get("Host") or ("localhost:%d" % DEFAULT_PORT)
                query["_redirect_uri"] = [proto + "://" + host + p]
            return self.api_broker_callback(query)
        if key == ("GET", "/plans"):
            return self.api_plans()
        if key == ("GET", "/verify_session"):
            return self.api_verify()
        if key == ("POST", "/logout"):
            return self.api_logout()
        if key == ("GET", "/liveprices"):
            return self.api_liveprices()
        if key == ("GET", "/GetTheme") or key == ("GET", "/branding"):
            return self.api_get_theme()
        if key == ("GET", "/Companyname"):
            return self._send(200, {"Status": True, "CompanyName": get_setting("company_name", COMPANY) or COMPANY})
        # Broker connection guides + per-broker PDF downloads (public documentation)
        if key == ("GET", "/broker/guides"):
            guides = _bds.guides_summary() if _bds is not None else []
            return self._send(200, {"Status": True, "guides": guides})
        if method == "GET" and p.startswith("/broker-guide/"):
            rest = urllib.parse.unquote(p[len("/broker-guide/"):].strip("/"))
            if _bds is None:
                return self._send(404, {"Status": False, "message": "Broker guides unavailable"})
            if rest.lower().endswith(".pdf"):
                code = rest[:-4]
                return self.api_broker_guide_pdf(code)
            return self._send(200, {"Status": True, "Data": _bds.guide_payload(rest)})

        # ---------------- everything below needs auth ----------------
        user = self._require()
        if not user:
            return
        role = user["role"]
        # Forced password change for seeded/default-password accounts
        try:
            must_pw = bool(user["must_change_password"])
        except Exception:
            must_pw = False
        if must_pw:
            pw_allowed = {
                ("GET", "/verify_session"), ("POST", "/logout"), ("GET", "/liveprices"),
                ("POST", "/change-password"), ("GET", "/profile"), ("GET", "/plans"),
                ("GET", "/updates"), ("GET", "/settings"), ("GET", "/Companyname"), ("GET", "/verify_session"),
            }
            if key not in pw_allowed:
                return self._send(403, {"Status": False, "status": False, "code": "PASSWORD_CHANGE_REQUIRED",
                                        "message": "You must change your default password before continuing."})
        # Subscription gate: clients need an active subscription to use the panel
        if role == "user" and not subscription_active(user):
            sub_allowed = {
                ("GET", "/verify_session"), ("POST", "/logout"), ("GET", "/liveprices"),
                ("GET", "/plans"), ("GET", "/plan-requests"), ("POST", "/plan-request"),
                ("POST", "/payment/order"), ("POST", "/payment/verify"), ("POST", "/subscribe/free"),
                ("GET", "/payment/info"), ("GET", "/payment/history"),
                ("GET", "/settings"), ("GET", "/tickets"), ("POST", "/tickets"), ("GET", "/updates"),
                ("GET", "/profile"), ("PUT", "/profile"), ("POST", "/profile"), ("POST", "/change-password"),
            }
            if key not in sub_allowed and not (method == "GET" and p.startswith("/TradingStatus/")):
                return self._send(403, {"Status": False, "status": False, "code": "SUBSCRIPTION_REQUIRED",
                                        "message": "Active subscription required — choose a plan and complete payment to unlock the panel."})
        # AdminPermission: per-module view/edit restrictions for admin/subadmin accounts
        if role in ("admin", "subadmin"):
            denied = self._module_denied(user, method, p)
            if denied:
                return self._send(403, {"Status": False, "status": False, "code": "PERMISSION_DENIED", "module": denied[0],
                                        "message": "Your account does not have '%s' permission for module: %s" % (denied[1], denied[0])})

        # live NSE market indices (all roles)
        if key == ("GET", "/livemarket"): return self.api_livemarket(user)
        # Broker Advice stock consensus (all active roles)
        if key == ("GET", "/broker-advice/cards"): return self.api_broker_advice_cards(query, user)
        if key == ("GET", "/broker-advice/status"): return self.api_broker_advice_status(user)
        # live commodity market (all roles)
        if key == ("GET", "/commoditymarket"): return self.api_commoditymarket(user)
        # Increnzo-style Signal Copy + Rule Strategy engine
        if p.startswith("/inc/"):
            return self.api_inc_route(method, p[len("/inc/"):], body, query, user)

        # dashboard / common
        if key == ("GET", "/admindashboardData"): return self.api_admin_dashboard(user)
        if key == ("POST", "/admindashboardtrade"): return self.api_admin_analytics(body, user)
        if key == ("GET", "/subadmindashboard"): return self.api_subadmin_dashboard(user)
        if key == ("GET", "/userdashboard"): return self.api_user_dashboard(user)
        if key == ("POST", "/ActivityLogs") or key == ("GET", "/activity"): return self.api_activity(user)
        if key == ("GET", "/MainStrategy/Admin"):
            return self._send(200, {"Data": ["Scalping", "Option Strategy", "Pattern", "ChartingPlatform"], "Status": True})

        # clients
        if key == ("GET", "/clients"): return self.api_clients(user)
        if key == ("POST", "/addnewclient"): return self.api_client_create(body, user)
        if key == ("PUT", "/updateclient"): return self.api_client_update(body, user)
        if key == ("DELETE", "/deleteclient"): return self.api_client_delete(body, query, user)

        # subadmins
        if key == ("GET", "/subadmins"): return self.api_subadmins(user)
        if key == ("POST", "/addSubadmin"): return self.api_subadmin_create(body, user)

        # engine worker / positions / orders
        if key == ("GET", "/engine/status"): return self.api_engine_status(user)
        if key == ("PUT", "/engine/config"): return self.api_engine_config(body, user)
        if key == ("POST", "/engine/run"): return self.api_engine_run(body, user)
        if key == ("GET", "/positions"): return self.api_positions(query, user)
        if key == ("POST", "/positions/close"): return self.api_position_close(body, user)
        if key == ("GET", "/orders"): return self.api_orders(query, user)

        # admin-sent trades (Admin Signal)
        if key == ("GET", "/admin-trades"): return self.api_admin_trades_list(user)
        if key == ("POST", "/admin-trades/send"): return self.api_admin_trade_send(body, user)
        if key == ("POST", "/admin-trades/close"): return self.api_admin_trade_close(body, user)
        if key == ("GET", "/user/admin-trades"): return self.api_user_admin_trades(user)

        # broker / demat connection
        if key == ("GET", "/Brokernamelist") or key == ("GET", "/BrokerList"): return self.api_brokernamelist(user)
        if key == ("POST", "/Broker"): return self.api_broker_save(body, user)
        if key == ("POST", "/ConnectBroker"): return self.api_connect_broker(body, user)
        if key == ("GET", "/AdminBroker"): return self.api_admin_broker(user)

        # subscriptions / payments
        if key == ("GET", "/payment/info"): return self.api_payment_info(user)
        if key == ("POST", "/payment/order"): return self.api_payment_order(body, user)
        if key == ("POST", "/payment/verify"): return self.api_payment_verify(body, user)
        if key == ("POST", "/subscribe/free"): return self.api_subscribe_free(body, user)
        if key == ("GET", "/payment/history"): return self.api_payment_history(user)
        if key == ("GET", "/payments"): return self.api_payments(user)
        if key == ("GET", "/payment/config"): return self.api_payment_config_get(user)
        if key == ("PUT", "/payment/config"): return self.api_payment_config_save(body, user)

        # plans / requests / wallet / settings
        if key == ("GET", "/plans"): return self.api_plans()
        if key == ("POST", "/addnewplan"): return self.api_plan_create(body, user)
        if key == ("GET", "/plan-requests"): return self.api_plan_requests(user)
        if key == ("POST", "/plan-request"): return self.api_plan_request(body, user)
        if key == ("PUT", "/plan-requests/review"): return self.api_plan_review(body, user)
        if key == ("GET", "/wallet"): return self.api_wallet(user)
        if key == ("GET", "/settings"): return self.api_settings_get(user)
        if key == ("PUT", "/settings"): return self.api_settings_update(body, user)
        if key == ("GET", "/scripts/all"): return self.api_all_scripts(user)

        # strategy groups & scripts
        if key == ("GET", "/admingrouptable"): return self.api_groups(user)
        if key == ("POST", "/adminstrategiesgroup"): return self.api_group_create(body, user)
        if key == ("DELETE", "/deletegroup"): return self.api_group_delete(body, query, user)
        if key == ("POST", "/groupstrategies"): return self.api_group_strategies(body, user)
        if key == ("POST", "/Option_Detail"): return self.api_option_detail(body)
        if key == ("POST", "/AdminAddscript") or key == ("POST", "/Addscript"): return self.api_script_create(body, user)
        if key == ("POST", "/Continue"): return self.api_script_toggle(body, True, user)
        if key == ("POST", "/Discontinue"): return self.api_script_toggle(body, False, user)
        if key == ("POST", "/Squareoff"): return self.api_script_squareoff(body, user)

        # tags
        if key == ("GET", "/StrategyTag") or key == ("GET", "/StrategyTagdata"): return self.api_tags(user)
        if key == ("POST", "/ChartingStretegyTag"): return self.api_tag_create(body, user)

        # signals
        if key == ("GET", "/ChartingPlatformSegment"):
            return self._send(200, {"Status": True, "Segment": ["NFO", "Cash", "BFO", "MCX"]})
        if key == ("POST", "/AdminChartingPlatformData1") or key == ("GET", "/signals"): return self.api_signals(body, query, user)
        if key == ("POST", "/signals"): return self.api_signal_create(body, user)
        if key == ("POST", "/signals/generate"): return self.api_signal_generate(body, user)

        # ChartingPlatform Bot settings (NSE_Option / BSE_Option cards)
        if key == ("POST", "/ChartingPlatformStatus"): return self.api_charting_status_save(body, user)
        if key == ("POST", "/GetSym"): return self.api_get_sym(body, user)
        if key == ("GET", "/GetLotSize"):
            return self._send(200, {"Status": True, "LotSize": 100, "Data": [{"LotSize": 100}]})
        if key == ("GET", "/user/charting-signals"): return self.api_user_charting_signals(query, user)

        # trade history / analytics
        if key == ("POST", "/Tradehistory") or key == ("GET", "/trades"): return self.api_trades(body, query, user)
        if key == ("GET", "/traderesponse") or key == ("POST", "/Traderesponse"): return self.api_trade_responses(query, user)
        if key == ("GET", "/netpnl") or key == ("POST", "/netpnl"): return self.api_netpnl(user)

        # backtest / quant engine / option chain / forge
        if key == ("POST", "/backtest/run"): return self.api_bt_run(body, user)
        if key == ("GET", "/backtest/jobs"): return self.api_bt_jobs(user)
        if key == ("GET", "/backtest/saved"): return self.api_bt_saved(user)
        if key == ("POST", "/backtest/save"): return self.api_bt_save(body, user)
        if key == ("GET", "/backtest/data-bounds"): return self._send(200, {"Status": True, "start_date": "2024-01-01", "end_date": "2026-12-17"})
        if key == ("GET", "/backtest/strategies"): return self.api_bt_strategies(user)
        if key == ("POST", "/backtest/strategies"): return self.api_bt_strategy_create(body, user)
        if key == ("GET", "/optionchain"): return self.api_optionchain(query, user)

        # admin: strategy today (day-wise entries/exits + test trades)
        if key == ("GET", "/strategy-today"): return self.api_strategy_today(query, user)
        if key == ("GET", "/strategy-today/trades"): return self.api_strategy_today_trades(query, user)
        if key == ("POST", "/strategy-today/test"): return self.api_strategy_today_test(body, user)
        if key == ("GET", "/strategy-win-rate"): return self.api_strategy_win_rate(query, user)
        if key == ("GET", "/strategy-win-rate/trades"): return self.api_strategy_win_rate_trades(query, user)

        # account pages / profile / password / reports
        if key == ("GET", "/profile"): return self.api_profile_get(user, query)
        if key in (("PUT", "/profile"), ("POST", "/profile")): return self.api_profile_update(body, user)
        if key == ("POST", "/change-password"): return self.api_change_password(body, user)
        if key == ("GET", "/account/transaction-requests/all"): return self.api_tx_requests_all(query, user)
        if key in (("PUT", "/transaction-requests/review"), ("POST", "/transaction-requests/review")): return self.api_tx_request_review(body, user)

        # superadmin panel
        if key == ("GET", "/superadmin/overview"): return self.api_sa_overview(user)
        if key == ("GET", "/superadmin/admins"): return self.api_sa_admins(query, user)
        if key == ("POST", "/superadmin/admins"): return self.api_sa_admin_save(body, user)
        if key == ("GET", "/superadmin/amounts"): return self.api_sa_amounts(query, user)
        if key == ("GET", "/superadmin/offers"): return self.api_sa_offers(query, user)
        if key == ("POST", "/superadmin/offers"): return self.api_sa_offer_save(body, user)
        if key == ("GET", "/superadmin/broker-responses"): return self.api_sa_broker_responses(query, user)
        if key == ("GET", "/superadmin/panel-count"): return self.api_sa_panel_count(query, user)
        if key == ("POST", "/superadmin/client-update"): return self.api_sa_client_update(body, user)
        if key == ("GET", "/superadmin/api-info"): return self.api_sa_api_info(query, user)
        if key == ("POST", "/superadmin/api-keys"): return self.api_sa_api_key_create(body, user)
        if key == ("GET", "/permissions"): return self.api_permissions_get(query, user)
        if key == ("PUT", "/permissions") or key == ("POST", "/permissions"): return self.api_permissions_save(body, user)

        # branding / themes
        if key == ("PUT", "/branding") or key == ("POST", "/branding"): return self.api_branding_save(body, user)

        # option chain terminal / manual trade control
        if key == ("POST", "/optionchain/trade") or key == ("POST", "/StrategyTradeControl"): return self.api_optionchain_trade(body, user)

        # reconciliation / MatchPosition
        if key == ("GET", "/reconciliation"): return self.api_reconciliation(query, user)
        if key == ("POST", "/reconciliation/match") or key == ("POST", "/MatchPosition"): return self.api_match_position(body, user)

        # Q&A + bug reports
        if key == ("GET", "/qa"): return self.api_qa_list(query, user)
        if key == ("POST", "/qa"): return self.api_qa_create(body, user)
        if key in (("PUT", "/qa/answer"), ("POST", "/qa/answer")): return self.api_qa_answer(body, user)
        if key == ("GET", "/bugs"): return self.api_bugs_list(query, user)
        if key == ("POST", "/bugs"): return self.api_bug_create(body, user)
        if key in (("PUT", "/bugs/update"), ("POST", "/bugs/update")): return self.api_bug_update(body, user)

        # panel track advanced
        if key == ("POST", "/panels/create"): return self.api_panel_create(body, user)
        if key in (("POST", "/panels/delete"), ("DELETE", "/panels/delete")): return self.api_panel_delete(body, query, user)
        if key == ("POST", "/panels/data-feed"): return self.api_panel_data_feed(body, user)

        # analytics, reports, notifications, system/SMTP, exports
        if key == ("GET", "/analytics/overview"): return self.api_analytics_overview(query, user)
        if key == ("GET", "/reports/client-activity"): return self.api_client_activity(query, user)
        if key == ("GET", "/reports/user-logs"): return self.api_user_logs(query, user)
        if key == ("GET", "/reports/service"): return self.api_service_reports(query, user)
        if key == ("GET", "/notifications"): return self.api_notifications(query, user)
        if key == ("GET", "/system/settings"): return self.api_system_settings_get(user)
        if key in (("PUT", "/system/settings"), ("POST", "/system/settings")): return self.api_system_settings_save(body, user)
        if key == ("POST", "/system/test-email"): return self.api_system_test_email(body, user)
        if key == ("POST", "/notifications/expiry/send"): return self.api_expiry_alerts_send(body, user)
        if key == ("POST", "/export"): return self.api_export(body, user)

        # admin: AI research (TradingAgents)
        if key == ("GET", "/ai-research/status"): return self.api_ai_status(user)
        if key == ("PUT", "/ai-research/config"): return self.api_ai_config(body, user)
        if key == ("POST", "/ai-research/run"): return self.api_ai_run(body, user)
        if key == ("GET", "/ai-research/jobs"): return self.api_ai_jobs(user)
        if key == ("POST", "/ai-research/to-signal"): return self.api_ai_to_signal(body, user)

        # admin: Vibe Trading (HKUDS/Vibe-Trading Git repo)
        if key == ("GET", "/vibe-trading/status"): return self.api_vt_status(user)
        if key == ("PUT", "/vibe-trading/config"): return self.api_vt_config(body, user)
        if key == ("POST", "/vibe-trading/test"): return self.api_vt_test(body, user)
        if key == ("POST", "/vibe-trading/run"): return self.api_vt_run(body, user)
        if key == ("GET", "/vibe-trading/jobs"): return self.api_vt_jobs(user)

        # admin: coupons
        if key == ("GET", "/coupons"): return self.api_coupons(query, user)
        if key == ("POST", "/coupons"): return self.api_coupon_create(body, user)

        # panels
        if key == ("GET", "/panels") or key == ("POST", "/PanelTrackAll"): return self.api_panels(query, user)
        if key == ("PUT", "/panels/update"): return self.api_panel_update(body, user)

        # tickets / updates
        if key == ("GET", "/tickets"): return self.api_tickets(user)
        if key == ("POST", "/tickets"): return self.api_ticket_create(body, user)
        if key == ("PUT", "/tickets/reply"): return self.api_ticket_reply(body, user)
        if key == ("GET", "/updates"): return self.api_updates()
        if key == ("POST", "/updates"): return self.api_update_create(body, user)

        # user scripts (allotted strategies)
        if key == ("GET", "/user/scripts"): return self.api_user_scripts(user)
        if key == ("POST", "/user/script-toggle"): return self.api_user_script_toggle(body, user)

        if method == "GET" and p.startswith("/backtest/results/"):
            return self.api_bt_result(p.rsplit("/", 1)[-1], user)
        if method == "DELETE" and p.startswith("/backtest/strategies/"):
            return self.api_bt_strategy_delete(p.rsplit("/", 1)[-1], user)
        if method == "DELETE" and p.startswith("/coupons/"):
            return self.api_coupon_delete(p.rsplit("/", 1)[-1], user)
        if method == "DELETE" and p.startswith("/superadmin/admins/"):
            return self.api_sa_admin_delete(p.rsplit("/", 1)[-1], user)
        if method == "DELETE" and p.startswith("/superadmin/offers/"):
            return self.api_sa_offer_delete(p.rsplit("/", 1)[-1], user)
        if method == "DELETE" and p.startswith("/superadmin/api-keys/"):
            return self.api_sa_api_key_revoke(p.rsplit("/", 1)[-1], user)
        if method == "GET" and p.startswith("/ai-research/results/"):
            return self.api_ai_result(p.rsplit("/", 1)[-1], user)
        if method == "GET" and p.startswith("/vibe-trading/results/"):
            return self.api_vt_result(p.rsplit("/", 1)[-1], user)
        if method == "GET" and p.startswith("/admin-trades/"):
            return self.api_admin_trade_detail(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/ChartingPlatformData/"):
            return self.api_charting_data(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/ChartingPlatformStats/"):
            return self.api_charting_stats(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/TradingStatus/"):
            return self.api_trading_status(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/Dhan/"):
            return self.api_dhan_login(urllib.parse.unquote(p[len("/Dhan/"):].strip("/")), user)
        if method == "GET" and p.startswith("/BrokerDhanCredentials/"):
            return self.api_broker_dhan_credentials(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/Broker/"):
            return self.api_broker_get(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/AdminBrokerAPIInfo/"):
            return self.api_admin_broker_info(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/brokerpositions/"):
            return self.api_broker_positions_live(urllib.parse.unquote(p.rsplit("/", 1)[-1]), user)
        if method == "GET" and p.startswith("/broker/redirect-url/"):
            return self.api_broker_redirect_url(urllib.parse.unquote(p[len("/broker/redirect-url/"):].strip("/")), user)
        if method == "DELETE" and p.startswith("/ai-research/jobs/"):
            return self.api_ai_delete(p.rsplit("/", 1)[-1], user)
        if method == "DELETE" and p.startswith("/vibe-trading/jobs/"):
            return self.api_vt_delete(p.rsplit("/", 1)[-1], user)
        # client IP page helper
        if key == ("GET", "/clientip"): return self.api_client_ip(user)
        if key == ("GET", "/user/tags"): return self.api_user_tags(user)

        return self._send(404, {"status": False, "Status": False, "message": f"Unknown endpoint {method} {path}"})

    # ========================================================================
    # Auth handlers
    # ========================================================================
    def api_login(self, body):
        username = str(body.get("Username") or body.get("username") or "").strip()
        password = str(body.get("password") or body.get("Password") or "")
        ip = self._client_ip()
        try:
            max_attempts = max(1, int(float(get_setting("login_max_attempts", "5") or 5)))
            lock_sec = max(30, int(float(get_setting("login_lockout_seconds", "900") or 900)))
        except Exception:
            max_attempts, lock_sec = 5, 900
        rl_key = "login:%s:%s" % (ip, username.lower()[:48])
        cnt, retry = rate_limit_count(rl_key, lock_sec)
        if cnt >= max_attempts:
            return self._send(429, {"Status": False, "status": False, "retry_after": retry,
                                    "message": "Too many failed login attempts. Try again in %d seconds." % retry})
        conn = db()
        u = conn.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        if not u or not verify_password(password, u["password"]):
            conn.close()
            hit, retry2 = rate_limit_hit(rl_key, lock_sec)
            left = max(0, max_attempts - hit)
            msg = "Invalid credentials" + ((" — %d attempt%s left" % (left, "" if left == 1 else "s")) if left else "")
            return self._send(200, {"Status": False, "status": False, "message": msg, "attempts_left": left})
        if not is_password_hashed(u["password"]):
            conn.execute("UPDATE users SET password=? WHERE id=?", (hash_password(password), u["id"]))
        rate_limit_reset(rl_key)
        # single active session, server-side expiry (sliding TTL)
        token, exp_s = create_session(conn, u["id"], ip)
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (u["name"] or u["username"], u["role"].capitalize(), "Login",
                      ist_now().strftime("%Y-%m-%d %H:%M:%S")))
        conn.commit()
        conn.close()
        d = user_public_full(u)
        out = {"Status": True, "status": True, "token": token, "user": d,
               "service_end_date": u["service_end"], "subscription_active": d["subscription_active"],
               "subscription_required": d["subscription_required"], "session_expires_at": exp_s}
        return self._send(200, out)

    def api_verify(self):
        token, user = self._current_user()
        if not user:
            return self._send(401, {"Status": False, "status": False, "message": getattr(self, "_auth_error", None) or "Missing Authentication Token"})
        d = user_public_full(user)
        return self._send(200, {"Status": True, "status": True, "user": d, "Role": user["role"],
                                "subscription_active": d["subscription_active"], "subscription_required": d["subscription_required"]})

    def api_logout(self):
        token, user = self._current_user()
        if token:
            conn = db()
            conn.execute("DELETE FROM sessions WHERE token=?", (token,))
            if user:
                conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                             (user["name"] or user["username"], user["role"].capitalize(), "Logout",
                              ist_now().strftime("%Y-%m-%d %H:%M:%S")))
            conn.commit()
            conn.close()
        return self._send(200, {"Status": True})

    def api_liveprices(self):
        payload = build_nse_market_payload()
        if payload:
            slim = {k: v for k, v in payload.items() if k not in ("indices", "dates")}
            return self._send(200, slim)
        return self._send(200, simulated_live_payload())

    def api_livemarket(self, user):
        payload = build_nse_market_payload()
        if payload:
            return self._send(200, payload)
        return self._send(200, simulated_live_payload())

    def api_commoditymarket(self, user):
        return self._send(200, build_commodity_market_payload())

    # ========================================================================
    # Dashboards
    # ========================================================================
    def api_admin_dashboard(self, user):
        conn = db()
        rows = conn.execute("SELECT * FROM users WHERE role='user'").fetchall()
        acct = {"live": {"total": 0, "active": 0, "expired": 0},
                "demo": {"total": 0, "active": 0, "expired": 0},
                "trial": {"total": 0, "active": 0, "expired": 0}}
        for r in rows:
            t = r["account_type"]
            if t == "trial3":
                t = "trial"
            if t not in acct:
                t = "live"
            acct[t]["total"] += 1
            if effective_client_status(r) == "active":
                acct[t]["active"] += 1
            else:
                acct[t]["expired"] += 1
        # revenue: sum of plan prices for active clients
        plans = {p["id"]: p for p in conn.execute("SELECT * FROM plans").fetchall()}
        revenue = 0.0
        for r in rows:
            if effective_client_status(r) == "active" and r["plan_id"] in plans:
                p = plans[r["plan_id"]]
                # 90-day plans count as 3 cycles for a bigger number
                revenue += p["price"] * max(1, round(p["duration_days"] / 30)) if p["duration_days"] >= 90 else p["price"]
        activity = [row_dict(a) for a in conn.execute("SELECT user, role, action, created_at FROM activity_logs ORDER BY id DESC LIMIT 12").fetchall()]
        trades_count = conn.execute("SELECT COUNT(*) c FROM trades WHERE COALESCE(is_test,0)=0").fetchone()["c"]
        conn.close()
        return self._send(200, {
            "Status": True, "accounts": acct, "total_clients": len(rows),
            "revenue": round(revenue), "recent_activity": activity, "total_trades": trades_count,
        })

    def api_admin_analytics(self, body, user):
        frm = normalize_date(body.get("From_date", "")) or "2026-12-01"
        to = normalize_date(body.get("To_date", "")) or "2026-12-17"
        conn = db()
        rows = conn.execute("SELECT * FROM trades WHERE COALESCE(is_test,0)=0").fetchall()
        conn.close()
        # restrict subadmin to own clients
        if user["role"] == "subadmin":
            c2 = db()
            mine = {r["username"] for r in c2.execute("SELECT username FROM users WHERE subadmin_id=?", (user["id"],)).fetchall()}
            c2.close()
            rows = [r for r in rows if r["username"] in mine]
        frm_dt = parse_dt(frm)
        to_dt = parse_dt(to) + timedelta(days=1)
        cols = ["Scalping", "Option Strategy", "Pattern", "ChartingPlatform"]
        out = {"total": {c: 0 for c in cols}, "mock": {c: 0 for c in cols}, "live": {c: 0 for c in cols}}
        total_pnl = 0.0
        for r in rows:
            dt = parse_dt(r["created_at"])
            if not (frm_dt <= dt < to_dt):
                continue
            fam = r["strategy_family"]
            if fam not in cols:
                continue
            out["total"][fam] += 1
            if str(r["execution_mode"]).lower().startswith("mock"):
                out["mock"][fam] += 1
            else:
                out["live"][fam] += 1
            total_pnl += r["pnl"] or 0
        out["total_pnl"] = round(total_pnl, 2)
        return self._send(200, {"Status": True, **out})

    def api_subadmin_dashboard(self, user):
        conn = db()
        clients = conn.execute("SELECT * FROM users WHERE role='user' AND subadmin_id=?", (user["id"],)).fetchall()
        names = {c["username"] for c in clients}
        trades = [t for t in conn.execute("SELECT * FROM trades WHERE COALESCE(is_test,0)=0").fetchall() if t["username"] in names]
        active = sum(1 for c in clients if effective_client_status(c) == "active")
        pnl = round(sum(t["pnl"] or 0 for t in trades), 2)
        conn.close()
        return self._send(200, {
            "Status": True, "clients": len(clients), "active": active, "expired": len(clients) - active,
            "trades": len(trades), "pnl": pnl,
            "recent": [{"username": t["username"], "family": t["strategy_family"], "strategy": t["strategy_name"],
                        "pnl": t["pnl"], "created_at": t["created_at"]} for t in sorted(trades, key=lambda x: x["created_at"], reverse=True)[:8]],
        })

    def api_user_dashboard(self, user):
        conn = db()
        plan = conn.execute("SELECT * FROM plans WHERE id=?", (user["plan_id"],)).fetchone()
        scripts = self._user_scripts_rows(conn, user["id"])
        trades = conn.execute("SELECT * FROM trades WHERE username=? AND COALESCE(is_test,0)=0 ORDER BY created_at DESC", (user["username"],)).fetchall()
        recent = [row_dict(t) for t in trades[:6]]
        pnl = round(sum(t["pnl"] or 0 for t in trades), 2)
        clot = _client_lot(conn, user["username"])
        conn.close()
        return self._send(200, {
            "Status": True,
            "user": user_public(user),
            "plan": {"id": plan["id"], "name": plan["name"], "price": plan["price"], "categories": json.loads(plan["categories"]), "description": plan["description"]} if plan else None,
            "status": effective_client_status(user),
            "lot": clot,
            "scripts": scripts,
            "stats": {"total_scripts": len(scripts), "active_scripts": sum(1 for s in scripts if s["active"]),
                      "trades": len(trades), "pnl": pnl},
            "recent_trades": recent,
        })

    # ========================================================================
    # Clients / subadmins
    # ========================================================================
    def api_clients(self, user):
        conn = db()
        plans = {p["id"]: p["name"] for p in conn.execute("SELECT id, name FROM plans").fetchall()}
        subs = {u["id"]: u["name"] for u in conn.execute("SELECT id, name FROM users WHERE role='subadmin'").fetchall()}
        if user["role"] == "subadmin":
            rows = conn.execute("SELECT * FROM users WHERE role='user' AND subadmin_id=? ORDER BY id", (user["id"],)).fetchall()
        elif user["role"] in ("admin", "superadmin"):
            rows = conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall()
        else:
            rows = []
        tags_rows = conn.execute("SELECT ut.user_id, t.name FROM user_tags ut JOIN strategy_tags t ON t.id=ut.tag_id").fetchall()
        tags_by_user = {}
        for tr in tags_rows:
            tags_by_user.setdefault(tr["user_id"], []).append(tr["name"])
        cs_rows = conn.execute("SELECT user_id, script_id FROM client_scripts").fetchall()
        scripts_by_user = {}
        for cr in cs_rows:
            scripts_by_user.setdefault(cr["user_id"], []).append(cr["script_id"])
        panel_lots = {}
        for pr in conn.execute("SELECT username, lot FROM panels").fetchall():
            try:
                panel_lots[str(pr["username"] or "").lower()] = max(1, min(100, int(round(float(pr["lot"] or 1)))))
            except Exception:
                panel_lots[str(pr["username"] or "").lower()] = 1
        out = []
        for r in rows:
            d = user_public(r)
            d["lot"] = panel_lots.get(str(r["username"] or "").lower(), 1)
            d["plan_name"] = plans.get(r["plan_id"], "-")
            d["subadmin_name"] = subs.get(r["subadmin_id"], "-")
            d["status"] = effective_client_status(r)
            d["auto_deactivate"] = bool(_user_auto_deactivate(r))
            try:
                d["validity_cycle"] = r["validity_cycle"] or "Custom"
            except Exception:
                d["validity_cycle"] = "Custom"
            try:
                d["days_left"] = (datetime.strptime(str(r["service_end"] or "")[:10], "%Y-%m-%d").date() - datetime.strptime(TODAY, "%Y-%m-%d").date()).days
            except Exception:
                d["days_left"] = None
            d["tags"] = tags_by_user.get(r["id"], [])
            d["ip_address"] = r["ip_address"] or "-"
            d["created_at"] = r["created_at"]
            d["script_ids"] = scripts_by_user.get(r["id"], [])
            d["wallet"] = r["wallet"] or 0
            out.append(d)
        conn.close()
        return self._send(200, {"Status": True, "Data": out})

    def _save_client_tags(self, conn, user_id, tag_names):
        conn.execute("DELETE FROM user_tags WHERE user_id=?", (user_id,))
        for name in tag_names or []:
            t = conn.execute("SELECT id FROM strategy_tags WHERE name=?", (name,)).fetchone()
            if not t:
                cur = conn.execute("INSERT INTO strategy_tags (name, created_by, created_at) VALUES (?,?,?)", (name, "admin", _now(0)))
                tid = cur.lastrowid
            else:
                tid = t["id"]
            conn.execute("INSERT OR IGNORE INTO user_tags (user_id, tag_id) VALUES (?,?)", (user_id, tid))

    def api_client_create(self, body, user):
        if user["role"] not in ("admin", "subadmin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        username = str(body.get("username") or "").strip().lower()
        if not USERNAME_RE.match(username):
            return self._send(200, {"Status": False, "message": "Username must be 3-30 characters — letters, numbers, dot, dash or underscore only (no spaces)"})
        email = str(body.get("email") or "").strip()
        if email and not EMAIL_RE.match(email):
            return self._send(200, {"Status": False, "message": "Enter a valid email address"})
        raw_pw = str(body.get("password") or "").strip()
        must_change = 0
        generated_pw = False
        if raw_pw:
            prob = password_problem(raw_pw)
            if prob:
                return self._send(200, {"Status": False, "message": prob})
        else:
            raw_pw = generate_temp_password(12)
            must_change = 1
            generated_pw = True
        conn = db()
        try:
            if conn.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone():
                return self._send(200, {"Status": False, "message": "This username already exists"})
            try:
                plan_id = int(body.get("plan_id") or 1)
            except Exception:
                plan_id = 1
            plan = conn.execute("SELECT * FROM plans WHERE id=?", (plan_id,)).fetchone()
            if not plan:
                return self._send(200, {"Status": False, "message": "Selected plan does not exist"})
            acc_type = str(body.get("account_type") or "live").strip()
            if acc_type not in ACCOUNT_TYPES:
                return self._send(200, {"Status": False, "message": "Account type must be live, demo or trial3"})
            # SubAdmin may only create clients under their own scope.
            sub_id = user["id"] if user["role"] == "subadmin" else (body.get("subadmin_id") or None)
            if sub_id:
                if not conn.execute("SELECT id FROM users WHERE id=? AND role='subadmin'", (sub_id,)).fetchone():
                    return self._send(200, {"Status": False, "message": "SubAdmin not found"})
            try:
                wallet = float(body.get("wallet") or 0)
            except Exception:
                wallet = 0.0
            if wallet < 0 or wallet > 100000000:
                return self._send(200, {"Status": False, "message": "Wallet balance is out of range"})
            try:
                client_lot = max(1, min(100, int(round(float(body.get("lot") or 1)))))
            except Exception:
                client_lot = 1
            cycle = str(body.get("validity_cycle") or "Custom").strip()
            if cycle not in ("Monthly", "Quarterly", "Yearly", "Custom"):
                cycle = "Custom"
            auto_deact = 1 if str(body.get("auto_deactivate", "1")).lower() not in ("0", "false", "off", "no") else 0
            if cycle in VALIDITY_DAYS:
                service_end = validity_end_date(cycle)
            else:
                raw_se = normalize_date(str(body.get("service_end") or ""))
                if raw_se and not valid_date_str(raw_se):
                    return self._send(200, {"Status": False, "message": "Service End Date must be a valid date (YYYY-MM-DD)"})
                service_end = raw_se or (datetime.strptime(TODAY, "%Y-%m-%d") + timedelta(days=30)).strftime("%Y-%m-%d")
            cur = conn.execute("""INSERT INTO users (username,password,name,role,email,phone,subadmin_id,plan_id,account_type,service_end,live_trading,live_trading_date,ip_address,wallet,created_at,auto_deactivate,validity_cycle,must_change_password)
                                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                               (username, hash_password(raw_pw), body.get("name") or username.title(), "user", email,
                                str(body.get("phone") or "")[:20], sub_id, plan["id"], acc_type, service_end,
                                1 if body.get("live_trading") else 0,
                                _live_trading_today() if body.get("live_trading") else None,
                                body.get("ip_address") or f"103.21.45.{random.randint(20, 99)}", wallet, _now(0),
                                auto_deact, cycle, must_change))
            uid = cur.lastrowid
            self._save_client_tags(conn, uid, body.get("tags") or [])
            if wallet:
                conn.execute("INSERT INTO wallet_transactions (user_id, username, amount, note, created_at) VALUES (?,?,?,?,?)",
                             (uid, username, wallet, "Wallet opening balance", _now(0)))
            if "script_ids" in body and body.get("script_ids") is not None:
                sel_scripts = []
                for x in body.get("script_ids") or []:
                    try:
                        sel_scripts.append(int(x))
                    except Exception:
                        pass
            else:
                sel_scripts = random.sample([s["id"] for s in conn.execute("SELECT id FROM scripts ORDER BY id").fetchall()], min(3, conn.execute("SELECT COUNT(*) FROM scripts").fetchone()[0]))
            for sid in sel_scripts:
                if conn.execute("SELECT id FROM scripts WHERE id=?", (sid,)).fetchone():
                    conn.execute("INSERT INTO client_scripts (user_id, script_id, active, allotted_at) VALUES (?,?,?,?)", (uid, sid, 1, _now(0)))
            conn.execute("INSERT INTO panels (username,plan,trading_status,admin_status,running_trade,trade_per_day,max_profit,max_loss,notes,updated_at,lot) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                         (username, plan["name"], "Off", "Off", 0, 5, 2500, 1500, "New panel", _now(0), client_lot))
            try:
                _sync_client_lot(conn, username, client_lot)
            except Exception:
                pass
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(),
                          f"Created client {username} · {cycle} validity (till {service_end}) · auto-deactivate {'ON' if auto_deact else 'OFF'}", _now(0)))
            conn.commit()
            msg = "Client created successfully"
            if generated_pw:
                msg += " — temporary password for @%s: %s (shown once; must change on first login)" % (username, raw_pw)
            return self._send(200, {"Status": True, "message": msg, "id": uid, "username": username,
                                    "service_end": service_end, "validity_cycle": cycle, "auto_deactivate": bool(auto_deact),
                                    "lot": client_lot, "must_change_password": bool(must_change),
                                    "temporary_password": raw_pw if generated_pw else ""})
        finally:
            conn.close()

    def api_client_update(self, body, user):
        if user["role"] not in ("admin", "subadmin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        cid = body.get("id")
        conn = db()
        row = conn.execute("SELECT * FROM users WHERE id=? AND role='user'", (cid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Client not found"})
        if user["role"] == "subadmin" and row["subadmin_id"] != user["id"] and row["id"] != user["id"]:
            conn.close()
            return self._send(403, {"Status": False, "message": "You can only manage your own clients"})
        body2 = dict(body)
        cyc = str(body.get("validity_cycle") or "").strip()
        if cyc in VALIDITY_DAYS:
            body2["service_end"] = validity_end_date(cyc)
        if "plan_id" in body2 and body2["plan_id"] not in (None, ""):
            pl = conn.execute("SELECT id FROM plans WHERE id=?", (body2["plan_id"],)).fetchone()
            if not pl:
                conn.close()
                return self._send(200, {"Status": False, "message": "Selected plan does not exist"})
            body2["plan_id"] = pl["id"]
        if "account_type" in body2 and body2["account_type"] not in (None, ""):
            if str(body2["account_type"]) not in ACCOUNT_TYPES:
                conn.close()
                return self._send(200, {"Status": False, "message": "Account type must be live, demo or trial3"})
        if "service_end" in body2 and body2["service_end"] not in (None, ""):
            se_norm = normalize_date(str(body2["service_end"]))
            if not valid_date_str(se_norm):
                conn.close()
                return self._send(200, {"Status": False, "message": "Service End Date must be a valid date (YYYY-MM-DD)"})
            body2["service_end"] = se_norm
        if "email" in body2 and str(body2.get("email") or "").strip() and not EMAIL_RE.match(str(body2["email"]).strip()):
            conn.close()
            return self._send(200, {"Status": False, "message": "Enter a valid email address"})
        clear_must_pw = False
        if "password" in body2 and body2["password"] not in (None, ""):
            prob = password_problem(body2["password"])
            if prob:
                conn.close()
                return self._send(200, {"Status": False, "message": prob})
            clear_must_pw = True
        if "subadmin_id" in body2 and user["role"] == "subadmin":
            body2.pop("subadmin_id", None)
        if "subadmin_id" in body2 and body2["subadmin_id"] not in (None, ""):
            if not conn.execute("SELECT id FROM users WHERE id=? AND role='subadmin'", (body2["subadmin_id"],)).fetchone():
                conn.close()
                return self._send(200, {"Status": False, "message": "SubAdmin not found"})
        fields = ["name", "email", "phone", "plan_id", "account_type", "service_end", "live_trading", "subadmin_id", "password", "validity_cycle"]
        sets, vals = [], []
        for f in fields:
            if f in body2 and body2[f] is not None and body2[f] != "":
                sets.append(f"{f}=?")
                if f == "live_trading":
                    lv = 1 if body2[f] else 0
                    vals.append(lv)
                    if lv:
                        sets.append("live_trading_date=?")
                        vals.append(_live_trading_today())
                    else:
                        sets.append("live_trading_date=NULL")
                elif f == "password":
                    vals.append(hash_password(body2[f]))
                elif f == "validity_cycle":
                    vals.append(body2[f] if body2[f] in ("Monthly", "Quarterly", "Yearly", "Custom") else "Custom")
                else:
                    vals.append(body2[f])
        if clear_must_pw:
            sets.append("must_change_password=0")
        if "auto_deactivate" in body and body.get("auto_deactivate") not in (None, ""):
            sets.append("auto_deactivate=?")
            vals.append(1 if str(body.get("auto_deactivate")).lower() in ("1", "true", "on", "yes") else 0)
        if "auto_deactivate" in body and body.get("auto_deactivate") in (None, ""):
            pass
        if body.get("password"):
            conn.execute("DELETE FROM sessions WHERE user_id=?", (cid,))
        if body.get("name") is None and "name" not in body:
            pass
        if sets:
            vals.append(cid)
            conn.execute(f"UPDATE users SET {', '.join(sets)} WHERE id=?", vals)
        if "tags" in body and body["tags"] is not None:
            self._save_client_tags(conn, cid, body["tags"])
        if "tags_reset" in body:
            self._save_client_tags(conn, cid, [])
        if "wallet" in body and body["wallet"] is not None and str(body["wallet"]) != "":
            try:
                new_w = float(body["wallet"])
            except Exception:
                new_w = float(row["wallet"] or 0)
            old_w = float(row["wallet"] or 0)
            if abs(new_w - old_w) > 1e-9:
                conn.execute("UPDATE users SET wallet=? WHERE id=?", (new_w, cid))
                conn.execute("INSERT INTO wallet_transactions (user_id, username, amount, note, created_at) VALUES (?,?,?,?,?)",
                             (cid, row["username"], round(new_w - old_w, 2), f"Admin adjustment ({user['username']})", _now(0)))
        if "script_ids" in body and body["script_ids"] is not None:
            wanted = set(int(x) for x in body.get("script_ids"))
            existing = {r["script_id"]: r for r in conn.execute("SELECT * FROM client_scripts WHERE user_id=?", (cid,)).fetchall()}
            for sid, r in existing.items():
                if sid not in wanted:
                    conn.execute("DELETE FROM client_scripts WHERE id=?", (r["id"],))
            for sid in wanted:
                if sid not in existing and conn.execute("SELECT id FROM scripts WHERE id=?", (sid,)).fetchone():
                    conn.execute("INSERT INTO client_scripts (user_id, script_id, active, allotted_at) VALUES (?,?,?,?)", (cid, sid, 1, _now(0)))
        if "lot" in body and body["lot"] not in (None, ""):
            try:
                new_lot = max(1, min(100, int(round(float(body["lot"])))))
            except Exception:
                new_lot = 1
            old_lot = None
            try:
                old_p = conn.execute("SELECT lot FROM panels WHERE lower(username)=lower(?)", (row["username"],)).fetchone()
                if old_p is not None and old_p["lot"] is not None:
                    old_lot = int(round(float(old_p["lot"])))
            except Exception:
                old_lot = None
            _sync_client_lot(conn, row["username"], new_lot, old_lot=old_lot)
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Updated client {row['username']}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Client updated successfully"})

    def api_client_delete(self, body, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        cid = body.get("id") or (query.get("id") or [None])[0]
        conn = db()
        row = conn.execute("SELECT * FROM users WHERE id=? AND role='user'", (cid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Client not found"})
        conn.execute("DELETE FROM users WHERE id=?", (cid,))
        conn.execute("DELETE FROM user_tags WHERE user_id=?", (cid,))
        conn.execute("DELETE FROM client_scripts WHERE user_id=?", (cid,))
        conn.execute("DELETE FROM panels WHERE username=?", (row["username"],))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Deleted client {row['username']}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Client deleted"})

    def api_subadmins(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = conn.execute("SELECT * FROM users WHERE role='subadmin' ORDER BY id").fetchall()
        out = []
        for r in rows:
            cnt = conn.execute("SELECT COUNT(*) c FROM users WHERE role='user' AND subadmin_id=?", (r["id"],)).fetchone()["c"]
            out.append({"id": r["id"], "username": r["username"], "name": r["name"], "email": r["email"],
                        "phone": r["phone"], "clients": cnt, "created_at": r["created_at"]})
        conn.close()
        return self._send(200, {"Status": True, "Data": out})

    def api_subadmin_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        username = str(body.get("username") or "").strip().lower()
        if not USERNAME_RE.match(username):
            return self._send(200, {"Status": False, "message": "Username must be 3-30 characters — letters, numbers, dot, dash or underscore only (no spaces)"})
        email = str(body.get("email") or "").strip()
        if email and not EMAIL_RE.match(email):
            return self._send(200, {"Status": False, "message": "Enter a valid email address"})
        raw_pw = str(body.get("password") or "").strip()
        must_change = 0
        generated_pw = False
        if raw_pw:
            prob = password_problem(raw_pw)
            if prob:
                return self._send(200, {"Status": False, "message": prob})
        else:
            raw_pw = generate_temp_password(12)
            must_change = 1
            generated_pw = True
        conn = db()
        try:
            if conn.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone():
                return self._send(200, {"Status": False, "message": "Username already exists"})
            conn.execute("INSERT INTO users (username,password,name,role,email,phone,created_at,must_change_password) VALUES (?,?,?,?,?,?,?,?)",
                         (username, hash_password(raw_pw), body.get("name") or username.title(), "subadmin",
                          email, str(body.get("phone") or "")[:20], _now(0), must_change))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(), f"Created subadmin {username}", _now(0)))
            conn.commit()
            msg = "Subadmin created successfully"
            if generated_pw:
                msg += " — temporary password for @%s: %s (shown once; must change on first login)" % (username, raw_pw)
            return self._send(200, {"Status": True, "message": msg,
                                    "temporary_password": raw_pw if generated_pw else ""})
        finally:
            conn.close()

    # ========================================================================
    # Plans
    # ========================================================================
    def api_plans(self):
        conn = db()
        rows = conn.execute("SELECT * FROM plans ORDER BY id").fetchall()
        conn.close()
        out = []
        for r in rows:
            d = row_dict(r)
            d["categories"] = json.loads(r["categories"] or "[]")
            out.append(d)
        return self._send(200, {"Status": True, "Data": out})

    def api_plan_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        name = str(body.get("name") or "").strip()
        if len(name) < 2 or len(name) > 60:
            return self._send(200, {"Status": False, "message": "Plan name must be 2-60 characters"})
        try:
            price = float(body.get("price") if body.get("price") not in (None, "") else 0)
        except Exception:
            return self._send(200, {"Status": False, "message": "Price must be a number"})
        if price < 0 or price > 10000000:
            return self._send(200, {"Status": False, "message": "Price must be between 0 and 1,00,00,000"})
        try:
            duration = int(float(body.get("duration_days") if body.get("duration_days") not in (None, "") else 30))
        except Exception:
            return self._send(200, {"Status": False, "message": "Duration must be a whole number of days"})
        if duration < 1 or duration > 3650:
            return self._send(200, {"Status": False, "message": "Duration must be between 1 and 3650 days"})
        cats = body.get("categories") or ["Scalping"]
        if not isinstance(cats, list):
            cats = ["Scalping"]
        cats = [str(c)[:40] for c in cats][:20]
        desc = str(body.get("description") or "")[:1000]
        conn = db()
        try:
            if conn.execute("SELECT id FROM plans WHERE lower(name)=lower(?)", (name,)).fetchone():
                return self._send(200, {"Status": False, "message": "A plan with this name already exists"})
            conn.execute("INSERT INTO plans (name, price, duration_days, categories, description) VALUES (?,?,?,?,?)",
                         (name, round(price, 2), duration, json.dumps(cats), desc))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(), "Added plan %s (Rs %g / %d days)" % (name, price, duration), _now(0)))
            conn.commit()
            return self._send(200, {"Status": True, "message": "Plan created successfully"})
        finally:
            conn.close()

    # ========================================================================
    # Plan requests / wallet / settings / all scripts / signal create
    # ========================================================================
    def api_wallet(self, user):
        conn = db()
        u = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        txns = conn.execute("SELECT * FROM wallet_transactions WHERE user_id=? ORDER BY id DESC LIMIT 25", (user["id"],)).fetchall()
        conn.close()
        return self._send(200, {"Status": True, "wallet": (u["wallet"] if u else 0) or 0, "transactions": [row_dict(t) for t in txns]})

    def _settings_dict(self, conn):
        return {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM settings").fetchall()}

    def api_settings_get(self, user):
        conn = db()
        st = self._settings_dict(conn)
        conn.close()
        # Public/shared settings whitelist only. Never expose SMTP, Razorpay or
        # other secret-bearing values through this endpoint.
        safe_keys = ("data_start_time", "data_feed", "auto_login", "ip_price", "disclaimer",
                     "company_name", "active_theme", "logo_url", "favicon_url", "brand_color")
        data = {k: st.get(k, "") for k in safe_keys if k in st}
        return self._send(200, {"Status": True, "Data": data})

    def api_settings_update(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        allowed = ["data_start_time", "data_feed", "auto_login", "ip_price", "disclaimer", "company_name",
                   "active_theme", "logo_url", "favicon_url", "brand_color"]
        for k in allowed:
            if k in body and body[k] is not None:
                conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)", (k, str(body[k])))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Updated system settings", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Settings saved"})

    def api_plan_requests(self, user):
        conn = db()
        rows = conn.execute("""SELECT pr.*, p.name AS plan_name, p.price AS plan_price, p.duration_days AS plan_duration, u.name AS user_name
                                 FROM plan_requests pr LEFT JOIN plans p ON p.id=pr.plan_id LEFT JOIN users u ON u.username=pr.username
                                 ORDER BY pr.id DESC""").fetchall()
        if user["role"] == "user":
            rows = [r for r in rows if r["username"] == user["username"]]
        elif user["role"] == "subadmin":
            mine = {r["username"] for r in conn.execute("SELECT username FROM users WHERE role='user' AND subadmin_id=?", (user["id"],)).fetchall()}
            rows = [r for r in rows if r["username"] in mine]
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})

    def api_plan_request(self, body, user):
        if user["role"] != "user":
            return self._send(403, {"Status": False, "message": "Only clients can request a plan upgrade"})
        plan_id = body.get("plan_id")
        note = str(body.get("note") or "").strip()
        conn = db()
        plan = conn.execute("SELECT * FROM plans WHERE id=?", (plan_id,)).fetchone()
        if not plan:
            conn.close()
            return self._send(404, {"Status": False, "message": "Plan not found"})
        if conn.execute("SELECT id FROM plan_requests WHERE username=? AND plan_id=? AND status='Pending'", (user["username"], plan_id)).fetchone():
            conn.close()
            return self._send(200, {"Status": False, "message": "You already have a pending request for this plan"})
        conn.execute("INSERT INTO plan_requests (username, plan_id, status, note, review_note, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
                     (user["username"], plan_id, "Pending", note, "", _now(0), _now(0)))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "User", f"Requested plan {plan['name']}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": f"Plan request sent to admin for {plan['name']}"})

    def api_plan_review(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        rid = body.get("id")
        action = str(body.get("action") or "").lower()
        review_note = str(body.get("note") or "").strip()
        conn = db()
        req = conn.execute("SELECT * FROM plan_requests WHERE id=?", (rid,)).fetchone()
        if not req:
            conn.close()
            return self._send(404, {"Status": False, "message": "Request not found"})
        if req["status"] != "Pending":
            conn.close()
            return self._send(200, {"Status": False, "message": "Request already reviewed"})
        if action == "approve":
            plan = conn.execute("SELECT * FROM plans WHERE id=?", (req["plan_id"],)).fetchone()
            u = conn.execute("SELECT * FROM users WHERE username=?", (req["username"],)).fetchone()
            if not plan or not u:
                conn.close()
                return self._send(404, {"Status": False, "message": "User or plan not found"})
            new_end = activate_subscription(conn, u, plan, note=review_note or "Plan request approved", by=user["name"] or user["username"])
            conn.execute("UPDATE plan_requests SET status='Approved', review_note=?, updated_at=? WHERE id=?",
                         (review_note or "Approved by admin", _now(0), rid))
            msg = f"Plan approved — {req['username']} now on {plan['name']} till {new_end}"
        else:
            conn.execute("UPDATE plan_requests SET status='Rejected', review_note=?, updated_at=? WHERE id=?",
                         (review_note or "Rejected by admin", _now(0), rid))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(), f"Rejected plan request #{rid} ({req['username']})", _now(0)))
            msg = "Plan request rejected"
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": msg})

    def api_all_scripts(self, user):
        if user["role"] not in ("admin", "subadmin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = conn.execute("""SELECT s.id, s.main_strategy, s.strategy, s.symbol, s.exchange, s.owner, s.trading, s.group_id, g.group_name
                                 FROM scripts s LEFT JOIN groups g ON g.id = s.group_id ORDER BY s.main_strategy, s.id""").fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})

    # ========================================================================
    # ChartingPlatform Bot settings (Aries-style NSE_Option / BSE_Option cards)
    # ========================================================================
    def _charting_target_user(self, user, target):
        target = str(target or "").strip()
        if not target:
            target = user["username"]
        conn = db()
        tu = conn.execute("SELECT * FROM users WHERE lower(username)=lower(?)", (target,)).fetchone()
        conn.close()
        if not tu:
            return None, "User not found"
        if user["role"] not in ("admin", "superadmin"):
            if user["role"] == "subadmin":
                if tu["username"].lower() != user["username"].lower() and tu["subadmin_id"] != user["id"]:
                    return None, "Not allowed"
            elif tu["username"].lower() != user["username"].lower():
                return None, "Not allowed"
        return tu, None

    def api_charting_data(self, target, user):
        tu, err = self._charting_target_user(user, target)
        if err:
            return self._send(403 if err == "Not allowed" else 404, {"Status": False, "message": err})
        username = tu["username"]
        conn = db()
        saved = {r["segment"]: r for r in conn.execute(
            "SELECT * FROM charting_settings WHERE lower(username)=lower(?)", (username,)).fetchall()}
        client = []
        for seg in CHARTING_SEGMENTS:
            if seg in saved:
                client.append(_charting_public(saved[seg]))
            else:
                client.append(_charting_defaults(conn, username, seg))
        clot = _client_lot(conn, username)
        for item in client:
            item["Lot"] = clot
            item["Quantity"] = clot
        tags = _charting_tag_options(conn, username)
        stats = _charting_stats(conn, username)
        conn.close()
        return self._send(200, {"Status": True, "Username": username, "Client": client,
                                "Segments": list(CHARTING_SEGMENTS.keys()), "Tags": tags, "Stats": stats})

    def api_charting_stats(self, target, user):
        tu, err = self._charting_target_user(user, target)
        if err:
            return self._send(403 if err == "Not allowed" else 404, {"Status": False, "message": err})
        conn = db()
        stats = _charting_stats(conn, tu["username"])
        conn.close()
        return self._send(200, {"Status": True, "Data": stats, "Username": tu["username"]})

    def api_get_sym(self, body, user):
        exchange = str(body.get("Exchange") or "").strip().upper()
        instrument = str(body.get("Instrument") or "").strip().upper()
        return self._send(200, {"Status": True, "Exchange": exchange, "Instrument": instrument,
                                "Symbol": _charting_instrument_symbols(exchange, instrument)})

    def api_charting_status_save(self, body, user):
        target = body.get("Username") or user["username"]
        tu, err = self._charting_target_user(user, target)
        if err:
            return self._send(403 if err == "Not allowed" else 404, {"Status": False, "message": err})
        username = tu["username"]
        seg = _charting_norm_segment(body.get("Segment"))
        if not seg:
            return self._send(200, {"Status": False, "message": "Choose a valid segment (NSE_Option or BSE_Option)"})
        meta = CHARTING_SEGMENTS[seg]
        exchange = meta["exchange"]
        instrument = str(body.get("Instrument") or meta["instruments"][0]).strip().upper()
        if instrument not in meta["instruments"]:
            return self._send(200, {"Status": False, "message": "Choose a valid instrument: " + " / ".join(meta["instruments"])})

        def _f(v, default=0.0):
            try:
                if v is None or v == "":
                    return default
                return float(v)
            except Exception:
                return default

        raw_lot = body.get("Lot") if body.get("Lot") not in (None, "") else body.get("Quantity")
        lot = int(round(_f(raw_lot, 1)))
        if lot < 1:
            return self._send(200, {"Status": False, "message": "Lot must be at least 1."})
        if (tu["account_type"] or "live") == "demo" and lot > 1:
            return self._send(200, {"Status": False, "message": "Demo account can set maximum 1 Lot."})
        if lot > 100:
            return self._send(200, {"Status": False, "message": "Maximum 100 Lots allowed."})
        trade_count = int(round(_f(body.get("TradeCount"), 0)))
        if trade_count < 1:
            return self._send(200, {"Status": False, "message": "Trade/Day must be greater than 0."})
        running_trade = int(round(_f(body.get("RunningTrade"), 0)))
        if running_trade < 1:
            return self._send(200, {"Status": False, "message": "Running Trade must be greater than 0."})
        if body.get("MaxProfit") in (None, ""):
            return self._send(200, {"Status": False, "message": "Max Profit is required."})
        max_profit = _f(body.get("MaxProfit"), 0)
        if max_profit < 0:
            return self._send(200, {"Status": False, "message": "Max Profit cannot be negative."})
        if body.get("MaxLoss") in (None, ""):
            return self._send(200, {"Status": False, "message": "Max Loss is required."})
        max_loss = _f(body.get("MaxLoss"), 0)
        if max_loss < 0:
            return self._send(200, {"Status": False, "message": "Max Loss cannot be negative."})
        fund = max(0.0, _f(body.get("Fund"), 0))
        status = "On" if str(body.get("Status") or "").strip().lower() in ("on", "1", "true", "yes") else "Off"
        raw_as = body.get("ASStatus")
        if raw_as is None:
            raw_as = body.get("AdminStatus")
        if raw_as is None:
            raw_as = body.get("AdminSignal")
        admin_status = "On" if str(raw_as or "").strip().lower() in ("on", "1", "true", "yes") else "Off"
        exit_day = "Delivery" if str(body.get("ExitDay") or "").strip().lower().startswith("deliv") else "Intraday"

        conn = db()
        try:
            tags_all = _charting_tag_options(conn, username)
            raw_tags = body.get("Strategytag")
            if raw_tags is None:
                raw_tags = body.get("StrategyTag")
            if raw_tags is None:
                raw_tags = body.get("strategy_tags")
            if isinstance(raw_tags, str):
                s_tags = raw_tags.strip()
                if s_tags.startswith("["):
                    try:
                        raw_tags = json.loads(s_tags)
                    except Exception:
                        raw_tags = [x.strip() for x in s_tags.split(",") if x.strip()]
                elif s_tags:
                    raw_tags = [x.strip() for x in s_tags.split(",") if x.strip()]
                else:
                    raw_tags = []
            tags = []
            for t in (raw_tags or []):
                nm = str(t).strip()
                if nm and nm not in tags:
                    tags.append(nm)
            if tags_all:
                tags = [t for t in tags if t in tags_all]
                if not tags:
                    return self._send(200, {"Status": False, "message": "At least one strategy tag must be selected."})
            elif not tags:
                tags = []

            allowed_syms = _charting_instrument_symbols(exchange, instrument)
            symbol_lots = {}
            raw_sl = body.get("SymbolLots")
            if raw_sl is None:
                raw_sl = body.get("symbolLots")
            if isinstance(raw_sl, dict):
                for k, v in raw_sl.items():
                    sym = str(k).strip().upper()
                    if sym:
                        symbol_lots[sym] = max(1, int(round(_f(v, lot))))
            elif isinstance(raw_sl, list):
                for it in raw_sl:
                    if isinstance(it, dict):
                        sym = str(it.get("Symbol") or it.get("symbol") or "").strip().upper()
                        if sym:
                            symbol_lots[sym] = max(1, int(round(_f(it.get("Lot", it.get("lot", lot)), lot))))
            raw_syms = body.get("symbols")
            if raw_syms is None:
                raw_syms = body.get("Symbols")
            sym_list = []
            if isinstance(raw_syms, str):
                sym_list = [x.strip().upper() for x in raw_syms.split(",") if x.strip()]
            elif isinstance(raw_syms, (list, tuple)):
                sym_list = [str(x).strip().upper() for x in raw_syms if str(x).strip()]
            for sym in symbol_lots:
                if sym not in sym_list:
                    sym_list.append(sym)
            bad = [s for s in sym_list if s not in allowed_syms]
            if bad:
                return self._send(200, {"Status": False, "message": "Symbol(s) not available for %s %s: %s" % (exchange, instrument, ", ".join(bad))})
            sym_list = [s for s in sym_list if s in allowed_syms]
            symbol_lots = {s: int(symbol_lots.get(s, lot)) for s in sym_list}

            existing = conn.execute("SELECT * FROM charting_settings WHERE lower(username)=lower(?) AND segment=?",
                                    (username, seg)).fetchone()
            old_panel_lot = None
            try:
                _prow = conn.execute("SELECT lot FROM panels WHERE lower(username)=lower(?)", (username,)).fetchone()
                if _prow is not None and _prow["lot"] is not None:
                    old_panel_lot = int(round(float(_prow["lot"])))
            except Exception:
                old_panel_lot = None
            now_str = _now(0)
            if existing:
                row_id = existing["id"]
                conn.execute("""UPDATE charting_settings SET exchange=?, instrument=?, status=?, admin_status=?, lots=?, trade_count=?,
                                    max_profit=?, max_loss=?, running_trade=?, strategy_tags=?, symbols=?, symbol_lots=?, exit_day=?,
                                    fund=?, updated_at=? WHERE id=?""",
                             (exchange, instrument, status, admin_status, float(lot), trade_count, max_profit, max_loss,
                              running_trade, json.dumps(tags), json.dumps(sym_list), json.dumps(symbol_lots), exit_day,
                              fund, now_str, existing["id"]))
            else:
                cur_ins = conn.execute("""INSERT INTO charting_settings (username, segment, exchange, instrument, status, admin_status, lots,
                                    trade_count, max_profit, max_loss, running_trade, strategy_tags, symbols, symbol_lots, exit_day,
                                    fund, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                             (username, seg, exchange, instrument, status, admin_status, float(lot), trade_count, max_profit,
                              max_loss, running_trade, json.dumps(tags), json.dumps(sym_list), json.dumps(symbol_lots),
                              exit_day, fund, now_str, now_str))
                row_id = cur_ins.lastrowid
            try:
                _sync_client_lot(conn, username, lot, old_lot=old_panel_lot, sync_symbols=False)
            except Exception:
                pass
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (username, user["role"].capitalize(),
                          "Updated ChartingPlatform settings (%s) — %s · Lot %d · Trade/Day %d · Max Profit %.0f · Max Loss %.0f · Running Trade %d" % (
                              seg, status, lot, trade_count, max_profit, max_loss, running_trade), now_str))
            conn.commit()
            row = conn.execute("SELECT * FROM charting_settings WHERE id=?", (row_id,)).fetchone()
        finally:
            conn.close()

        msg = "ChartingPlatform settings saved for %s." % seg
        if status == "On":
            try:
                cyc = _charting_bot_cycle(only_username=username)
                info = ((cyc or {}).get("users") or {}).get(username.lower()) or {}
                sinfo = (info.get("segments") or {}).get(seg) or {}
                if sinfo.get("opened"):
                    msg += " %d position(s) opened." % sinfo["opened"]
                elif sinfo.get("note"):
                    msg += " " + sinfo["note"] + "."
            except Exception as e:
                msg += " (bot cycle: %s)" % str(e)[:80]
        else:
            msg += " Trade Status is OFF."
        conn2 = db()
        stats = _charting_stats(conn2, username)
        conn2.close()
        return self._send(200, {"Status": True, "message": msg, "Data": _charting_public(row), "Stats": stats})

    def api_user_charting_signals(self, query, user):
        target = (query.get("username") or [""])[0] or user["username"]
        tu, err = self._charting_target_user(user, target)
        if err:
            return self._send(403 if err == "Not allowed" else 404, {"Status": False, "message": err})
        uname = tu["username"]
        segq = _charting_norm_segment((query.get("segment") or [""])[0])
        conn = db()
        rows = conn.execute("""SELECT * FROM signals WHERE lower(username)=lower(?) AND data_source='Charting Bot'
                               ORDER BY id DESC LIMIT 80""", (uname,)).fetchall()
        conn.close()
        items = []
        for r in rows:
            d = row_dict(r)
            ex = str(d.get("segment") or "").upper()
            seg_name = "NSE_Option" if ex == "NFO" else ("BSE_Option" if ex == "BFO" else ex)
            if segq and seg_name != segq:
                continue
            d["SegmentName"] = seg_name
            items.append(d)
        return self._send(200, {"Status": True, "Data": items[:50], "Total": len(items), "Segment": segq or "All"})

    def api_signal_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        sym_in = str(body.get("tsymbol") or body.get("symbol") or "").strip().upper()
        if not sym_in:
            return self._send(200, {"Status": False, "message": "Symbol is required"})
        underlying = str(body.get("index_name") or "").strip().upper()
        if not underlying:
            underlying = sym_in if sym_in in TRADE_LOT_SIZES else "NIFTY"
        if sym_in not in TRADE_LOT_SIZES and sym_in not in ("NIFTY", "BANKNIFTY", "SENSEX", "BANKEX", "FINNIFTY", "RELIANCE", "HDFCBANK", "TCS", "INFY", "ICICIBANK", "SBIN", "CRUDEOIL", "GOLD"):
            # arbitrary symbol: trade under it as a synthetic cash/index name
            underlying = sym_in
        entry_time = str(body.get("entry_time") or _now(0)).replace("T", " ")
        if len(entry_time) == 16:
            entry_time += ":00"
        try:
            entry_price = float(body.get("entry_price") or 0)
            sl = float(body.get("sl") or 0)
            target = float(body.get("target") or 0)
        except Exception:
            return self._send(200, {"Status": False, "message": "Entry, SL and Target must be numbers"})
        if entry_price <= 0:
            return self._send(200, {"Status": False, "message": "Entry price must be greater than 0"})
        status = body.get("status") or "Not Executed"
        if status not in ("Close", "Not Executed"):
            status = "Not Executed"
        seg = str(body.get("segment") or "NFO")
        opt = str(body.get("optiontype") or "").upper()
        if opt not in ("CE", "PE"):
            opt = ""
        expiry = str(body.get("expirydate") or "").strip()[:10]
        base = TRADE_LIVE_BASE.get(underlying, max(100.0, entry_price)); step = TRADE_STRIKE_STEP.get(underlying, 10)
        lot_size = TRADE_LOT_SIZES.get(underlying, 1)
        try:
            lots = float(body.get("lots") or 0) or float(lot_size)
        except Exception:
            lots = float(lot_size)
        if opt:
            strike = (round(entry_price / step) * step if entry_price >= base * 0.5 else round(base / step) * step)
            contract = _contract_with_expiry(underlying, expiry or TODAY, opt, max(step, strike))
            if not expiry:
                expiry = TODAY
        elif seg.upper() == "CASH":
            contract = _make_contract_symbol(underlying, entry_time, cash=True)
        else:
            contract = _make_contract_symbol(underlying, entry_time, future=True)
        mode = str(body.get("trade_mode") or "Live")
        if mode not in ("Live", "Mock"):
            mode = "Live"
        conn = db()
        cur = conn.execute("""INSERT INTO signals (segment, tsymbol, strategy_tag, ttype, entry_time, entry_price, status, sl, target, username, exit_time, expirydate, optiontype, price, data_source,
                                                     contract_symbol, index_name, trade_mode, lots, lot_size)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (seg, underlying, body.get("strategy_tag") or "Breakout", (body.get("ttype") or "BUY").upper(),
                            entry_time, entry_price, status, sl, target, body.get("username") or user["username"],
                            body.get("exit_time") or "", expiry, opt, float(body.get("price") or entry_price),
                            body.get("data_source") or "Option Chain", contract, underlying, mode, lots, float(lot_size)))
        sid = cur.lastrowid
        trade_id = None
        if status == "Close":
            try:
                trade_id = create_trade_for_signal(conn, sid, rng=random.Random(int(sid) * 7919 + 17))
            except Exception:
                trade_id = None
        msg = "Signal added" + (" · ChartingPlatform trade #%s auto-generated" % trade_id if trade_id else "")
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), msg + " (" + underlying + ")", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": msg, "id": sid, "trade_id": trade_id, "auto_generated": bool(trade_id)})

    def api_signal_generate(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        try:
            count = max(1, min(500, int(float(body.get("count") or 25))))
        except Exception:
            count = 25
        conn = db()
        res = generate_charting_from_pending(conn, count)
        msg = "Generated %d ChartingPlatform trade%s — %d pending signal%s executed, %d new signal%s created · %d Not Executed signal%s left" % (
            res["generated"], "" if res["generated"] == 1 else "s", res["executed_pending"], "" if res["executed_pending"] == 1 else "s",
            res["created_new"], "" if res["created_new"] == 1 else "s", res["remaining_pending"], "" if res["remaining_pending"] == 1 else "s")
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Auto-generated %d ChartingPlatform trades from signals" % res["generated"], ist_now().strftime("%Y-%m-%d %H:%M:%S")))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": res["generated"] > 0, "message": msg, **res})

    # ========================================================================
    # Strategy groups / scripts
    # ========================================================================
    def api_groups(self, user):
        if user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = conn.execute("SELECT * FROM groups ORDER BY id").fetchall()
        scripts = conn.execute("SELECT * FROM scripts ORDER BY id").fetchall()
        by_group = {}
        for s in scripts:
            by_group.setdefault(s["group_id"], []).append({
                "id": s["id"], "main_strategy": s["main_strategy"], "strategy": s["strategy"],
                "symbol": s["symbol"], "exchange": s["exchange"], "trading": bool(s["trading"]),
                "task_status": s["task_status"], "task_time": s["task_time"],
                "config": json.loads(s["config"] or "{}"),
            })
        out = []
        for r in rows:
            d = row_dict(r)
            d["scripts"] = by_group.get(r["id"], [])
            d["trading"] = any(s["trading"] for s in d["scripts"])
            out.append(d)
        conn.close()
        return self._send(200, {"Status": True, "Data": out})

    def api_group_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        name = str(body.get("group_name") or body.get("GroupName") or "").strip()
        if not name:
            return self._send(200, {"Status": False, "message": "Bot name is required"})
        conn = db()
        gid = body.get("id")
        if gid:
            row = conn.execute("SELECT * FROM groups WHERE id=?", (gid,)).fetchone()
            if not row:
                conn.close()
                return self._send(404, {"Status": False, "message": "Group not found"})
            conn.execute("""UPDATE groups SET group_name=?, strategy_type=?, fund_requirement=?, risk=?,
                            time_origin=?, product_type=?, message=? WHERE id=?""",
                         (name, body.get("strategy_type") or row["strategy_type"],
                          str(body.get("fund_requirement") or row["fund_requirement"]),
                          str(body.get("risk") or row["risk"]),
                          body.get("time_origin") or row["time_origin"],
                          body.get("product_type") or row["product_type"],
                          body.get("message") if body.get("message") is not None else row["message"], gid))
            conn.execute("UPDATE scripts SET owner=? WHERE group_id=?", (name, gid))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(), f"Updated bot group {name}", _now(0)))
            conn.commit()
            conn.close()
            return self._send(200, {"Status": True, "message": "Bot group updated"})
        existing = conn.execute("SELECT id FROM groups WHERE lower(group_name)=lower(?)", (name,)).fetchone()
        if existing:
            conn.close()
            return self._send(200, {"Status": False, "message": "This Bot Name already exists."})
        cur = conn.execute("""INSERT INTO groups (group_name,strategy_type,fund_requirement,risk,time_origin,product_type,message,created_by,created_at)
                              VALUES (?,?,?,?,?,?,?,?,?)""",
                           (name, body.get("strategy_type") or body.get("StrategyType") or "Scalping",
                            str(body.get("fund_requirement") or body.get("FundReuirement") or "5000"),
                            str(body.get("risk") or body.get("Risk") or "10"),
                            body.get("time_origin") or body.get("TimeOrigin") or "Weekly",
                            body.get("product_type") or body.get("ProductType") or "Intraday",
                            body.get("message") or body.get("Message") or "",
                            user["username"], _now(0)))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Created bot group {name}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Bot group created", "id": cur.lastrowid})

    def api_group_delete(self, body, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        gid = body.get("id") or (query.get("id") or [None])[0]
        conn = db()
        row = conn.execute("SELECT * FROM groups WHERE id=?", (gid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Group not found"})
        conn.execute("DELETE FROM scripts WHERE group_id=?", (gid,))
        conn.execute("DELETE FROM groups WHERE id=?", (gid,))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Deleted bot group {row['group_name']}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Bot deleted successfully"})

    def api_group_strategies(self, body, user=None):
        if user is None or user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        group = body.get("Group") or body.get("group") or ""
        strategy = body.get("Strategy") or body.get("strategy") or ""
        conn = db()
        g = conn.execute("SELECT * FROM groups WHERE group_name=?", (group,)).fetchone()
        if not g:
            conn.close()
            return self._send(200, {"Status": False, "message": "Group not found", "Data": []})
        rows = conn.execute("SELECT * FROM scripts WHERE group_id=? ORDER BY id", (g["id"],)).fetchall()
        conn.close()
        data = []
        for s in rows:
            cfg = json.loads(s["config"] or "{}")
            item = {"id": s["id"], "Exchange": s["exchange"], "Trading": bool(s["trading"]),
                    "Strategy": s["main_strategy"], "STG": s["strategy"], "Symbol": s["symbol"],
                    "TaskStatus": s["task_status"], "TaskTime": s["task_time"], "config": cfg}
            # expose the observed snake/label fields for the details modal
            item.update({k: v for k, v in cfg.items() if k not in ("working_days",)})
            data.append(item)
        return self._send(200, {"Status": True, "message": "Success", "Data": data})

    def api_option_detail(self, body):
        name = body.get("StrategyName") or body.get("strategy") or ""
        pb = OPTION_PLAYBOOK.get(name)
        if not pb:
            pb = dict(outlook="Template specific option structure.", strategy=f"{name} multi-leg option template.",
                      risk="Limited as per leg structure.", reward="Limited as per leg structure.",
                      breakeven="At expiry strike +/- net premium.")
        data = [{
            "Strategy Name": name,
            "View (Market Outlook)": pb["outlook"],
            "Strategy": pb["strategy"],
            "Risk (Max Loss)": pb["risk"],
            "Reward (Max Profit)": pb["reward"],
            "Breakeven Point": pb["breakeven"],
            "Max Profit When?": "At expiry if the underlying stays in the favourable zone.",
            "Max Loss When?": "At expiry if the underlying moves against the structure.",
            "image_data": "",
        }]
        return self._send(200, {"status": True, "Status": True, "message": "Data retrieved successfully", "data": data})

    def api_script_create(self, body, user):
        group_name = body.get("group_name") or body.get("Group") or body.get("owner") or ""
        main_strategy = body.get("main_strategy") or body.get("MainStrategy") or "Scalping"
        strategy = body.get("strategy") or body.get("Strategy") or ""
        symbol = body.get("symbol") or body.get("Symbol") or "NIFTY"
        exchange = body.get("exchange") or body.get("Exchange") or "NFO"
        config = body.get("config") or {}
        conn = db()
        if user["role"] == "user":
            if not isinstance(config, dict):
                config = {}
            try:
                lot = float(config.get("qty") or config.get("lot") or 1)
            except Exception:
                lot = 0
            if lot < 1:
                conn.close()
                return self._send(200, {"Status": False, "message": "Lot must be at least 1"})
            if lot > 100:
                conn.close()
                return self._send(200, {"Status": False, "message": "Maximum 100 Lots allowed"})
            config["qty"] = lot; config["lot"] = lot
            plan = conn.execute("SELECT * FROM plans WHERE id=?", (user["plan_id"],)).fetchone()
            cats = json.loads(plan["categories"] or "[]") if plan else []
            fam_ok = main_strategy in cats or (main_strategy == "Golden Strategy" and ("Golden Strategy" in cats or "Indicator" in cats))
            if not fam_ok:
                conn.close()
                return self._send(200, {"Status": False, "message": f"{main_strategy} is not included in your current plan"})
            cur = conn.execute("""INSERT INTO scripts (group_id,main_strategy,strategy,symbol,exchange,config,trading,task_status,task_time,owner,created_at)
                                  VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                               (None, main_strategy, strategy, symbol, exchange, json.dumps(config), 1,
                                "Running", _now(0), user["username"], _now(0)))
            sid = cur.lastrowid
            conn.execute("INSERT INTO client_scripts (user_id, script_id, active, allotted_at) VALUES (?,?,?,?)",
                         (user["id"], sid, 1, _now(0)))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], "User", f"Added {main_strategy} script {strategy}", _now(0)))
            conn.commit()
            conn.close()
            return self._send(200, {"Status": True, "message": "Script Added !", "id": sid})
        if user["role"] not in ("admin", "superadmin"):
            conn.close()
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        g = conn.execute("SELECT * FROM groups WHERE group_name=?", (group_name,)).fetchone()
        if not g:
            cur = conn.execute("""INSERT INTO groups (group_name,strategy_type,fund_requirement,risk,time_origin,product_type,message,created_by,created_at)
                                  VALUES (?,?,?,?,?,?,?,?,?)""",
                               (group_name or f"{symbol} Bot", main_strategy, "5000", "10", "Weekly", "Intraday", "", user["username"], _now(0)))
            gid = cur.lastrowid
        else:
            gid = g["id"]
        trading = 1 if config.get("trading") else 0
        cur = conn.execute("""INSERT INTO scripts (group_id,main_strategy,strategy,symbol,exchange,config,trading,task_status,task_time,owner,created_at)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                           (gid, main_strategy, strategy, symbol, exchange, json.dumps(config), trading,
                            "Running" if trading else "AddScript", _now(0), group_name, _now(0)))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Added {main_strategy} script {strategy} to {group_name}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Script Added!", "id": cur.lastrowid})

    def api_script_toggle(self, body, trading, user):
        """Continue / Discontinue: works on script_id, group_id or client_script id."""
        if user["role"] not in ("admin", "subadmin", "superadmin", "user"):
            return self._send(403, {"Status": False, "message": "Not allowed"})
        conn = db()
        now = _now(0)
        if body.get("client_script_id"):
            cs = conn.execute("SELECT * FROM client_scripts WHERE id=?", (body["client_script_id"],)).fetchone()
            if cs and (user["role"] in ("admin", "superadmin") or cs["user_id"] == user["id"]):
                conn.execute("UPDATE client_scripts SET active=? WHERE id=?", (1 if trading else 0, cs["id"]))
                urow = conn.execute("SELECT username FROM users WHERE id=?", (cs["user_id"],)).fetchone()
                conn.commit()
                conn.close()
                return self._send(200, {"Status": True, "message": "Trading " + ("Started" if trading else "Paused")})
            conn.close()
            return self._send(404, {"Status": False, "message": "Script not found"})
        if body.get("script_id"):
            conn.execute("UPDATE scripts SET trading=?, task_status=? WHERE id=?", (1 if trading else 0, "Running" if trading else "Paused", body["script_id"]))
        elif body.get("group_id"):
            ids = [r["id"] for r in conn.execute("SELECT id FROM scripts WHERE group_id=?", (body["group_id"],)).fetchall()]
            for sid in ids:
                conn.execute("UPDATE scripts SET trading=?, task_status=? WHERE id=?", (1 if trading else 0, "Running" if trading else "Paused", sid))
        if body.get("group_id") or body.get("script_id"):
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(),
                          ("Continued" if trading else "Discontinued") + " trading", now))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Trading " + ("Started" if trading else "Paused")})

    def api_script_squareoff(self, body, user):
        conn = db()
        if body.get("script_id"):
            conn.execute("UPDATE scripts SET trading=0, task_status='Squareoff' WHERE id=?", (body["script_id"],))
        elif body.get("group_id"):
            for r in conn.execute("SELECT id FROM scripts WHERE group_id=?", (body["group_id"],)).fetchall():
                conn.execute("UPDATE scripts SET trading=0, task_status='Squareoff' WHERE id=?", (r["id"],))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Square off executed", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Square-off done"})

    # ========================================================================
    # Tags
    # ========================================================================
    def api_tags(self, user):
        conn = db()
        rows = conn.execute("SELECT * FROM strategy_tags ORDER BY id").fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows], "StrategyTag": [r["name"] for r in rows]})

    def api_tag_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        name = str(body.get("Strategytag") or body.get("name") or "").strip()
        if len(name) < 3:
            return self._send(200, {"Status": False, "message": "Strategy Tag must be at least 3 characters"})
        conn = db()
        if conn.execute("SELECT id FROM strategy_tags WHERE lower(name)=lower(?)", (name,)).fetchone():
            conn.close()
            return self._send(200, {"Status": False, "message": "Strategy Tag already exists"})
        conn.execute("INSERT INTO strategy_tags (name, created_by, created_at) VALUES (?,?,?)", (name, user["username"], _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Strategy Tag added"})

    # ========================================================================
    # Signals
    # ========================================================================
    def api_signals(self, body, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        def pick(name, *aliases, default=""):
            for k in (name,) + aliases:
                if k in body and body[k] not in (None, ""):
                    return body[k]
            for k in tuple(x.lower() for x in (name,) + aliases):
                if k in query and query[k]:
                    return query[k][0]
            return default
        frm = normalize_date(str(pick("From_date", "from", "From", default="")))
        to = normalize_date(str(pick("To_date", "to", "To", default="")))
        status = str(pick("Status", "status", default="All") or "All").strip()
        segment = str(pick("Segment", "segment", default="All") or "All").strip()
        tag = str(pick("StrategyTag", "strategy_tag", "tag", default="All") or "All").strip()
        ds = str(pick("DataSource", "data_source", "source", default="All") or "All").strip()
        idx = str(pick("Index", "index", "IndexName", default="All") or "All").strip()
        mode = str(pick("TradeMode", "trade_mode", "mode", default="All") or "All").strip()
        q = str(pick("q", "search", "Search", default="") or "").strip().lower()
        try:
            page = max(1, int(float(pick("page", "Page", default=1))))
        except Exception:
            page = 1
        try:
            page_size = max(10, min(200, int(float(pick("page_size", "PageSize", "limit", "Limit", default=50)))))
        except Exception:
            page_size = 50
        where, params = [], []
        if frm:
            where.append("s.entry_time >= ?"); params.append(frm + " 00:00:00")
        if to:
            where.append("s.entry_time <= ?"); params.append(to + " 23:59:59")
        if segment not in ("All", "ALL", ""):
            where.append("s.segment = ?"); params.append(segment)
        if tag not in ("All", ""):
            where.append("s.strategy_tag = ?"); params.append(tag)
        if ds not in ("All", ""):
            where.append("s.data_source = ?"); params.append(ds)
        if idx not in ("All", ""):
            where.append("COALESCE(NULLIF(s.index_name,''), s.tsymbol) = ?"); params.append(idx)
        if mode not in ("All", ""):
            where.append("COALESCE(NULLIF(s.trade_mode,''),'Mock') = ?"); params.append(mode)
        if q:
            like = "%" + q + "%"
            where.append("(lower(s.tsymbol) LIKE ? OR lower(COALESCE(s.contract_symbol,'')) LIKE ? OR lower(COALESCE(s.username,'')) LIKE ? OR lower(COALESCE(s.strategy_tag,'')) LIKE ?)")
            params.extend([like, like, like, like])
        base_where = " AND ".join(where) if where else "1=1"
        conn = db()
        counts = {"All": 0, "Close": 0, "Not Executed": 0}
        for r in conn.execute("SELECT s.status, COUNT(*) n FROM signals s WHERE " + base_where + " GROUP BY s.status", params).fetchall():
            st = r["status"] or "Not Executed"
            counts[st] = counts.get(st, 0) + int(r["n"])
            counts["All"] += int(r["n"])
        w2, p2 = list(where), list(params)
        if status not in ("All", "ALL", ""):
            w2.append("s.status = ?"); p2.append(status)
        wsql = " AND ".join(w2) if w2 else "1=1"
        total = conn.execute("SELECT COUNT(*) FROM signals s WHERE " + wsql, p2).fetchone()[0]
        pages = max(1, (int(total) + page_size - 1) // page_size)
        if page > pages:
            page = pages
        rows = conn.execute("""SELECT s.*, (SELECT t.id FROM trades t WHERE t.signal_id = s.id ORDER BY t.id DESC LIMIT 1) AS trade_id
                               FROM signals s WHERE """ + wsql + " ORDER BY s.entry_time DESC, s.id DESC LIMIT ? OFFSET ?",
                            p2 + [page_size, (page - 1) * page_size]).fetchall()
        charting_trades = conn.execute("SELECT COUNT(*) FROM trades WHERE strategy_family='ChartingPlatform'").fetchone()[0]
        def distinct(col):
            try:
                return [r[0] for r in conn.execute("SELECT DISTINCT %s FROM signals WHERE %s IS NOT NULL AND %s != '' ORDER BY %s" % (col, col, col, col)).fetchall()]
            except Exception:
                return []
        idx_rows = distinct("index_name")
        priority = ["NIFTY", "BANKNIFTY", "SENSEX", "BANKEX", "FINNIFTY", "MIDCPNIFTY", "RELIANCE", "HDFCBANK", "TCS", "INFY", "CRUDEOIL", "GOLD", "SILVER"]
        idx_ordered = [x for x in priority if x in idx_rows] + [x for x in idx_rows if x not in priority]
        facets = {"segments": distinct("segment"), "tags": distinct("strategy_tag"), "sources": distinct("data_source"),
                  "indexes": idx_ordered, "modes": ["Live", "Mock"]}
        conn.close()
        out = []
        for r in rows:
            d = row_dict(r)
            out.append({
                "id": d["id"], "TSymbol": d["tsymbol"], "Contract": d.get("contract_symbol") or d["tsymbol"],
                "IndexName": d.get("index_name") or d["tsymbol"], "Segment": d["segment"], "EntryTime": d["entry_time"],
                "StrategyTag": d["strategy_tag"], "TType": d["ttype"], "EntryPrice": d["entry_price"], "Status": d["status"],
                "Sl": d["sl"], "Target": d["target"], "Username": d["username"], "Exittime": d["exit_time"],
                "Expirydate": d["expirydate"], "Optiontype": d["optiontype"], "Price": d["price"],
                "DataSource": d["data_source"], "TradeMode": d.get("trade_mode") or "Mock",
                "Lots": d.get("lots"), "LotSize": d.get("lot_size"), "TradeID": d.get("trade_id"),
            })
        return self._send(200, {"Status": True, "Admin": out, "Data": out, "total": int(total), "page": page, "page_size": page_size,
                                "pages": pages, "summary": {"all": counts.get("All", 0), "close": counts.get("Close", 0),
                                                              "not_executed": counts.get("Not Executed", 0), "matching": int(total),
                                                              "charting_trades": int(charting_trades)}, "facets": facets,
                                "filters": {"status": status, "segment": segment, "tag": tag, "source": ds, "index": idx, "mode": mode, "from": frm, "to": to}})

    # ========================================================================
    # Trades / analytics / trade responses
    # ========================================================================
    def _trade_scope(self, conn, user, requested_username=None):
        if user["role"] == "user":
            return [user["username"]]
        if user["role"] == "subadmin":
            rows = conn.execute("SELECT username FROM users WHERE role='user' AND subadmin_id=?", (user["id"],)).fetchall()
            return [r["username"] for r in rows]
        # admin
        if requested_username and requested_username not in ("Admin", "AllUser", "All", ""):
            return [requested_username]
        return None  # all

    def api_trades(self, body, query, user):
        # All authenticated roles may read trades; _trade_scope below enforces
        # row-level ownership (clients = own trades, subadmin = own clients).
        if user["role"] not in ("admin", "superadmin", "subadmin", "user"):
            return self._send(403, {"Status": False, "message": "Not allowed"})
        family = body.get("MainStrategy") or (query.get("family") or ["All"])[0] or "All"
        frm = normalize_date(body.get("From_date") or (query.get("from") or [""])[0])
        to = normalize_date(body.get("To_date") or (query.get("to") or [""])[0])
        req_user = body.get("Username") or (query.get("username") or ["Admin"])[0]
        f_seg = str(body.get("Segment") or (query.get("segment") or [""])[0] or "").strip()
        f_tag = str(body.get("StrategyTag") or (query.get("tag") or [""])[0] or "").strip()
        f_lot = str(body.get("Lot") or body.get("lot") or (query.get("lot") or [""])[0] or "").strip()
        f_ds = str(body.get("DataSource") or (query.get("source") or [""])[0] or "").strip()
        f_idx = str(body.get("Index") or (query.get("index") or [""])[0] or "").strip()
        f_mode = str(body.get("TradeMode") or (query.get("mode") or [""])[0] or "").strip().lower()
        # Simulated Strategy Today "Test" trades (is_test=1) are excluded from Trade History
        # unless explicitly requested with include_test=1.
        include_test = str(body.get("include_test") if body.get("include_test") is not None else (query.get("include_test") or [""])[0] or "").strip().lower() in ("1", "true", "yes")
        f_commodity_only = str(body.get("CommodityOnly") if body.get("CommodityOnly") is not None else (query.get("commodity") or [""])[0] or "").strip().lower() in ("1", "true", "yes", "on")
        f_exclude_commodity = str(body.get("ExcludeCommodity") if body.get("ExcludeCommodity") is not None else (query.get("exclude_commodity") or [""])[0] or "").strip().lower() in ("1", "true", "yes", "on")
        try:
            page = max(1, int(float(body.get("page") if body.get("page") is not None else (query.get("page") or [1])[0] or 1)))
        except Exception:
            page = 1
        try:
            page_size = max(1, min(50000, int(float(body.get("page_size") if body.get("page_size") is not None else (query.get("page_size") or [100])[0] or 100))))
        except Exception:
            page_size = 100
        sort_key = str(body.get("sort") if body.get("sort") is not None else (query.get("sort") or [""])[0] or "").strip()
        sort_dir = str(body.get("dir") if body.get("dir") is not None else (query.get("dir") or [""])[0] or "").strip().lower()
        if sort_dir not in ("asc", "desc"):
            sort_dir = ""
        conn = db()
        allowed = self._trade_scope(conn, user, req_user)
        # Current admin-set per-client lot values (panels.lot), exposed to the Trade
        # History header so admin sees the same Lot: N setting as the client panel.
        lot_settings = []
        try:
            userd = dict(user)
            if userd["role"] == "user":
                lot_users = [{"username": userd["username"], "name": userd.get("name") or userd["username"]}]
            else:
                lot_users = [dict(r) for r in conn.execute(
                    "SELECT username, name FROM users WHERE role='user' ORDER BY id").fetchall()]
                if allowed is not None:
                    lot_users = [u for u in lot_users if u["username"] in allowed]
            for lu in lot_users:
                lot_settings.append({
                    "username": lu["username"],
                    "name": lu.get("name") or lu["username"],
                    "lot": _client_lot(conn, lu["username"]),
                })
        except Exception:
            lot_settings = []
        viewer_lot = _client_lot(conn, user["username"])
        rows = conn.execute("SELECT * FROM trades ORDER BY created_at DESC, id DESC").fetchall()
        data_rows = [row_dict(r) for r in rows]
        # User Trade History also shows their currently OPEN positions so they can exit
        # them at the live market price (Admin / SubAdmin keep the closed-trade view only).
        if user["role"] == "user":
            try:
                for pr in conn.execute(
                    "SELECT * FROM positions WHERE status='OPEN' AND lower(username)=lower(?) ORDER BY id DESC",
                    (user["username"],),
                ).fetchall():
                    pd = row_dict(pr)
                    try:
                        pnotes = json.loads(pd.get("notes") or "{}")
                    except Exception:
                        pnotes = {}
                    data_rows.append(open_position_trade_row(pd, pnotes))
            except Exception:
                pass

        def _match(d, ignore_segment=False):
            day = str(d.get("created_at") or "")[:10]
            if d.get("is_test") and not include_test:
                return False
            if frm and day < frm:
                return False
            if to and day > to:
                return False
            if family and family not in ("All", "AllUser") and d.get("strategy_family") != family:
                return False
            if allowed is not None and d["username"] not in allowed:
                return False
            _is_com = is_commodity_trade_row(d)
            if f_commodity_only and not _is_com:
                return False
            if f_exclude_commodity and _is_com:
                return False
            if not d.get("contract_symbol"):
                d.update(derive_trade_contract(d))
            seg = d.get("segment") or "NSE_Option"
            tag = d.get("strategy_tag") or ""
            ds = d.get("data_source") or "Option Chain"
            idx = d.get("index_name") or d.get("symbol")
            lots = float(d.get("lots") or d.get("quantity") or 1)
            lot_size_row = float(d.get("lot_size") or 1) or 1.0
            lots_count = lots / lot_size_row if lot_size_row > 0 else lots
            emode = "Live" if str(d.get("execution_mode") or "").lower().startswith("live") else "Mock"
            if not ignore_segment and f_seg and f_seg not in ("ALL", "All") and seg != f_seg:
                return False
            if f_tag and f_tag not in ("All",) and tag != f_tag:
                return False
            if f_lot and f_lot not in ("All",):
                try:
                    if abs(lots_count - float(f_lot)) > 1e-6:
                        return False
                except Exception:
                    pass
            if f_ds and f_ds not in ("All",) and ds != f_ds:
                return False
            if f_idx and f_idx not in ("All",) and idx != f_idx:
                return False
            if f_mode and f_mode not in ("all",) and emode.lower() != f_mode:
                return False
            return True

        # Segment tab counts ignore the currently selected segment but keep every
        # other filter, matching the previous client-side tab badges.
        segment_counts = {"ALL": 0}
        for d in data_rows:
            if _match(d, ignore_segment=True):
                sg = d.get("segment") or "NSE_Option"
                segment_counts[sg] = segment_counts.get(sg, 0) + 1
                segment_counts["ALL"] += 1

        out = []
        total_pnl = 0.0
        ft, fl, fs, fi, fg = set(), set(), set(), set(), set()
        for d in data_rows:
            # facets over date + user scope (before attribute filters)
            day = str(d.get("created_at") or "")[:10]
            scope_ok = (not frm or day >= frm) and (not to or day <= to) and (allowed is None or d["username"] in allowed)
            if d.get("is_test") and not include_test:
                scope_ok = False
            _is_com = is_commodity_trade_row(d)
            if f_commodity_only and not _is_com:
                scope_ok = False
            if f_exclude_commodity and _is_com:
                scope_ok = False
            if scope_ok:
                dd = dict(d)
                if not dd.get("contract_symbol"):
                    dd.update(derive_trade_contract(dd))
                dd_lots = float(dd.get("lots") or dd.get("quantity") or 1)
                dd_ls = float(dd.get("lot_size") or 1) or 1.0
                dd_lots_count = dd_lots / dd_ls if dd_ls > 0 else dd_lots
                ft.add(dd.get("strategy_tag") or ""); fl.add(dd_lots_count)
                fs.add(dd.get("data_source") or ""); fi.add(dd.get("index_name") or ""); fg.add(dd.get("segment") or "")
            if not _match(d):
                continue
            seg = d.get("segment") or "NSE_Option"
            tag = d.get("strategy_tag") or ""
            ds = d.get("data_source") or "Option Chain"
            idx = d.get("index_name") or d.get("symbol")
            lots = float(d.get("lots") or d.get("quantity") or 1)
            lot_size_row = float(d.get("lot_size") or 1) or 1.0
            lots_count = lots / lot_size_row if lot_size_row > 0 else lots
            emode = "Live" if str(d.get("execution_mode") or "").lower().startswith("live") else "Mock"
            _is_open_pos = bool(d.get("_is_open_position"))
            lf = trade_live_fields(d)
            _live_opt = _trade_option_quote(d)
            # For an OPEN position (Exit button row) resolve the live option LTP right away
            # so the displayed Live Price matches the price the Exit action will use.
            if _is_open_pos and _live_opt is None:
                _live_opt = _option_contract_live_ltp(d.get("contract_symbol"), sync=True)
            if _live_opt is not None:
                _sign = 1 if str(d.get("trade_type") or "BUY").upper() == "BUY" else -1
                _ep = float(d.get("entry_price") or 0)
                lf["live_price"] = _live_opt
                lf["live_pnl"] = round((_live_opt - _ep) * lots * _sign, 2)
                lf["live_pnl_pct"] = round((_live_opt - _ep) / _ep * 100.0 * _sign, 2) if _ep else 0.0
            if _is_open_pos:
                lf["pnl"] = lf["live_pnl"]
                lf["pnl_pct"] = lf["live_pnl_pct"]
            pnl = float(lf["pnl"])
            total_pnl += pnl
            out.append({
                "id": d["id"], "Symbol": d["symbol"], "Contract": d.get("contract_symbol"), "Underlying": idx,
                "Token": d["token"], "Exchange": d["exchange"], "TradeType": d["trade_type"],
                "ETime": d["entry_time"], "EPrice": d["entry_price"], "ExitTime": d["exit_time"] or "",
                "ExitPrice": d["exit_price"], "Quantity": lots, "Lots": lots,
                "LotsCount": round(lots_count, 4),
                "LotSize": float(d.get("lot_size") or 1), "Segment": seg, "IndexName": idx, "DataSource": ds,
                "StrategyTag": tag, "TradeMode": emode, "PnL": round(pnl, 2), "PnLPct": lf["pnl_pct"],
                "LivePrice": lf["live_price"], "LivePnL": lf["live_pnl"], "LivePnLPct": lf["live_pnl_pct"],
                "Target": d["target"], "SL": d["sl"], "ExitReason": d["exit_reason"],
                "TradeExecution": d["execution_mode"], "MainStrategy": d["strategy_family"],
                "Strategy": d["strategy_name"], "GroupN": d["group_name"], "Username": d["username"],
                "IsTest": bool(d.get("is_test")),
                "IsOpenPosition": _is_open_pos, "PositionId": d.get("_position_id"),
            })
        conn.close()

        # Server-side sorting + pagination: the browser receives only the visible
        # page, not the complete trade history payload on every 6s refresh.
        def _abs_target(r):
            entry = float(r.get("EPrice") or 0)
            raw = float(r.get("Target") or 0)
            if not (entry > 0) or not (raw > 0):
                return 0.0
            if raw > entry * 0.5:
                return round(raw, 2)
            is_buy = str(r.get("TradeType") or "").upper() == "BUY"
            return round(max(0, entry + raw if is_buy else entry - raw), 2)

        def _abs_sl(r):
            entry = float(r.get("EPrice") or 0)
            raw = float(r.get("SL") or 0)
            if not (entry > 0) or not (raw > 0):
                return 0.0
            if raw > entry * 0.5:
                return round(raw, 2)
            is_buy = str(r.get("TradeType") or "").upper() == "BUY"
            return round(max(0, entry - raw if is_buy else entry + raw), 2)

        if sort_key and sort_dir:
            def _sv(r):
                k = sort_key
                if k == "symbol":
                    return str(r.get("Contract") or r.get("Symbol") or "").lower()
                if k == "user":
                    return str(r.get("Username") or "").lower()
                if k == "etime":
                    return str(r.get("ETime") or "")
                if k == "xtime":
                    return str(r.get("ExitTime") or "")
                if k == "tag":
                    return str(r.get("StrategyTag") or "").lower()
                if k == "qty":
                    return float(r.get("Quantity") or r.get("Lots") or 0)
                if k == "eprice":
                    return float(r.get("EPrice") or 0)
                if k == "xprice":
                    return float(r.get("ExitPrice") or 0)
                if k == "live":
                    return float(r.get("LivePrice") or 0)
                if k == "pnl":
                    return float(r.get("PnL") or 0)
                if k == "type":
                    return str(r.get("TradeType") or "").lower()
                if k == "trade":
                    return 0 if (not r.get("ExitTime") or r.get("ExitPrice") is None or r.get("ExitPrice") == "") else 1
                if k == "target":
                    return _abs_target(r)
                if k == "sl":
                    return _abs_sl(r)
                return ""
            out.sort(key=_sv, reverse=(sort_dir == "desc"))

        pnls = [float(r.get("PnL") or 0) for r in out]
        live_vals = [float(r.get("LivePnL") or 0) for r in out]
        wins = sum(1 for p in pnls if p > 0)
        losses = sum(1 for p in pnls if p < 0)
        live_n = sum(1 for r in out if r.get("TradeMode") == "Live")
        summary = {
            "total": len(out), "pnl": round(sum(pnls), 2), "livePnl": round(sum(live_vals), 2),
            "wins": wins, "losses": losses,
            "best": round(max(pnls), 2) if pnls else 0.0,
            "worst": round(min(pnls), 2) if pnls else 0.0,
            "lotsSum": round(sum(float(r.get("LotsCount") or 0) for r in out), 4),
            "liveN": live_n, "mockN": len(out) - live_n,
        }
        total_rows = len(out)
        total_pages = max(1, (total_rows + page_size - 1) // page_size)
        if page > total_pages:
            page = total_pages
        page_start = (page - 1) * page_size
        page_rows = out[page_start:page_start + page_size]

        facets = {
            "tags": sorted(x for x in ft if x), "lots": [int(x) if x == int(x) else x for x in sorted(fl)],
            "sources": sorted(x for x in fs if x), "indexes": sorted(x for x in fi if x),
            "segments": [sg for sg in TRADE_SEGMENTS if sg in fg],
        }
        overall = [{"PnL": round(total_pnl, 2)}]
        pooled_lot = None
        if lot_settings:
            vals = {int(x["lot"]) for x in lot_settings}
            pooled_lot = next(iter(vals)) if len(vals) == 1 else None
        return self._send(200, {
            "Status": True, "data": page_rows, "Overall": overall,
            "Total": total_rows, "total": total_rows, "page": page, "page_size": page_size,
            "total_pages": total_pages, "summary": summary, "segment_counts": segment_counts,
            "facets": facets, "client_lots": lot_settings, "client_lot": pooled_lot, "viewer_lot": viewer_lot,
        })

    def api_trade_responses(self, query, user):
        conn = db()
        allowed = self._trade_scope(conn, user)
        rows = conn.execute("SELECT * FROM trade_responses ORDER BY id DESC").fetchall()
        conn.close()
        out = [row_dict(r) for r in rows if allowed is None or r["username"] in allowed]
        return self._send(200, {"Status": True, "Data": out})

    def api_netpnl(self, user):
        conn = db()
        allowed = self._trade_scope(conn, user)
        rows = conn.execute("SELECT * FROM trades WHERE COALESCE(is_test,0)=0 ORDER BY created_at").fetchall()
        conn.close()
        rows = [r for r in rows if allowed is None or r["username"] in allowed]
        total = round(sum(r["pnl"] or 0 for r in rows), 2)
        wins = sum(1 for r in rows if (r["pnl"] or 0) > 0)
        by_strategy = {}
        daily = {}
        for r in rows:
            fam = r["strategy_family"]
            s = by_strategy.setdefault(fam, {"trades": 0, "pnl": 0.0, "wins": 0})
            s["trades"] += 1; s["pnl"] += r["pnl"] or 0; s["wins"] += 1 if (r["pnl"] or 0) > 0 else 0
            day = r["created_at"][:10]
            daily[day] = daily.get(day, 0.0) + (r["pnl"] or 0)
        by = [{"strategy": k, "trades": v["trades"], "pnl": round(v["pnl"], 2),
               "win_rate": round(v["wins"] / v["trades"] * 100, 1) if v["trades"] else 0} for k, v in by_strategy.items()]
        by.sort(key=lambda x: -x["pnl"])
        series = [{"date": k, "pnl": round(v, 2)} for k, v in sorted(daily.items())]
        best = max(rows, key=lambda r: r["pnl"] or 0) if rows else None
        worst = min(rows, key=lambda r: r["pnl"] or 0) if rows else None
        return self._send(200, {
            "Status": True, "total_pnl": total, "trades": len(rows),
            "win_rate": round(wins / len(rows) * 100, 1) if rows else 0,
            "by_strategy": by, "daily": series,
            "best": row_dict(best) if best else None, "worst": row_dict(worst) if worst else None,
        })

    # ========================================================================
    # Panels / tickets / updates / client ip
    # ========================================================================
    def api_panels(self, query, user):
        conn = db()
        allowed = self._trade_scope(conn, user)
        rows = conn.execute("SELECT * FROM panels ORDER BY id").fetchall()
        conn.close()
        out = [row_dict(r) for r in rows if allowed is None or r["username"] in allowed]
        return self._send(200, {"Status": True, "Data": out})

    def api_panel_update(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        pid = body.get("id")
        conn = db()
        row = conn.execute("SELECT * FROM panels WHERE id=?", (pid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Panel not found"})
        fields = ["trading_status", "admin_status", "running_trade", "trade_per_day", "max_profit", "max_loss", "notes"]
        sets, vals = [], []
        for f in fields:
            if f in body and body[f] is not None:
                sets.append(f"{f}=?")
                vals.append(body[f])
        if sets:
            sets.append("updated_at=?")
            vals.append(_now(0))
            vals.append(pid)
            conn.execute(f"UPDATE panels SET {', '.join(sets)} WHERE id=?", vals)
            conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Panel updated"})

    def api_tickets(self, user):
        conn = db()
        if user["role"] == "user":
            rows = conn.execute("SELECT * FROM tickets WHERE username=? ORDER BY id DESC", (user["username"],)).fetchall()
        elif user["role"] == "subadmin":
            mine = {r["username"] for r in conn.execute("SELECT username FROM users WHERE role='user' AND subadmin_id=?", (user["id"],)).fetchall()}
            allowed = mine | {user["username"]}
            rows = [r for r in conn.execute("SELECT * FROM tickets ORDER BY id DESC").fetchall() if r["username"] in allowed]
        else:
            rows = conn.execute("SELECT * FROM tickets ORDER BY id DESC").fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})

    def api_ticket_create(self, body, user):
        subject = str(body.get("subject") or "").strip()
        message = str(body.get("message") or "").strip()
        if not subject or not message:
            return self._send(200, {"Status": False, "message": "Subject and message are required"})
        conn = db()
        conn.execute("INSERT INTO tickets (username,subject,message,status,reply,created_at) VALUES (?,?,?,?,?,?)",
                     (user["username"], subject, message, "Open", "", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Ticket submitted"})

    def api_ticket_reply(self, body, user):
        if user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        tid = body.get("id")
        conn = db()
        try:
            row = conn.execute("SELECT * FROM tickets WHERE id=?", (tid,)).fetchone()
            if not row:
                return self._send(404, {"Status": False, "message": "Ticket not found"})
            if user["role"] == "subadmin":
                mine = {r["username"] for r in conn.execute("SELECT username FROM users WHERE role='user' AND subadmin_id=?", (user["id"],)).fetchall()}
                if row["username"] not in mine and row["username"] != user["username"]:
                    return self._send(403, {"Status": False, "message": "You can only reply to tickets of your own clients"})
            status = str(body.get("status") or "Replied")
            if status not in ("Open", "Replied", "Closed"):
                status = "Replied"
            conn.execute("UPDATE tickets SET reply=?, status=? WHERE id=?", (str(body.get("reply") or "")[:4000], status, tid))
            conn.commit()
            return self._send(200, {"Status": True, "message": "Ticket updated"})
        finally:
            conn.close()

    def api_updates(self):
        conn = db()
        rows = conn.execute("SELECT * FROM updates ORDER BY id DESC").fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})

    def api_update_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        title = str(body.get("title") or "").strip()
        if not title:
            return self._send(200, {"Status": False, "message": "Title is required"})
        conn = db()
        conn.execute("INSERT INTO updates (title, version, description, created_at) VALUES (?,?,?,?)",
                     (title, body.get("version") or "v1.0.0", body.get("description") or "", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Update published"})

    def api_client_ip(self, user):
        if user["role"] == "user":
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        if user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        if user["role"] == "subadmin":
            rows = conn.execute("SELECT * FROM users WHERE role='user' AND subadmin_id=?", (user["id"],)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall()
        conn.close()
        out = [{"username": r["username"], "name": r["name"], "ip_address": r["ip_address"] or "-",
                "account_type": r["account_type"], "status": effective_client_status(r),
                "service_end": r["service_end"]} for r in rows]
        active_ips = len({r["ip_address"] for r in rows if r["ip_address"]})
        ip_price = 199.0
        try:
            c2 = db()
            st = {r["key"]: r["value"] for r in c2.execute("SELECT key, value FROM settings").fetchall()}
            c2.close()
            ip_price = float(st.get("ip_price", "199"))
        except Exception:
            pass
        return self._send(200, {"Status": True, "Data": out, "active_ips": active_ips, "ip_price": ip_price,
                                "billing_amount": round(active_ips * ip_price)})

    def api_user_tags(self, user):
        conn = db()
        if user["role"] == "user":
            rows = conn.execute("SELECT t.* FROM user_tags ut JOIN strategy_tags t ON t.id=ut.tag_id WHERE ut.user_id=? ORDER BY t.id", (user["id"],)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM strategy_tags ORDER BY id").fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})

    # ========================================================================
    # Backtest / Quant / Option chain handlers
    # ========================================================================
    def api_bt_run(self, body, user):
        real = simulate_backtest_real(body)
        if real is not None and real.get("error"):
            return self._send(200, {"Status": False, "message": real["error"]})
        if real is not None and real.get("fallback"):
            res = simulate_backtest(body)
            if res.get("error"):
                return self._send(200, {"Status": False, "message": res["error"]})
            res["data_source"] = "simulated fallback"
            res["data_note"] = "Real historical data unavailable (" + str(real.get("fallback")) + ") — deterministic simulator used."
        elif real is not None:
            res = real
        else:
            res = simulate_backtest(body)
            if res.get("error"):
                return self._send(200, {"Status": False, "message": res["error"]})
            res["data_source"] = "simulated"
        cfg = res["config"]
        conn = db()
        cur = conn.execute("INSERT INTO backtests (username, strategy_name, symbol, status, config, result, saved_name, created_at, completed_at) VALUES (?,?,?,?,?,?,?,?,?)",
                           (user["username"], cfg.get("strategy"), cfg.get("symbol"), "COMPLETED", json.dumps(cfg), json.dumps(res), None, _now(0), _now(0)))
        bid = cur.lastrowid
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(),
                      f"Ran backtest {cfg.get('strategy')} on {cfg.get('symbol')}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "backtest_id": bid, "status": "COMPLETED", "config": cfg, "result": res})

    def _bt_rows(self, conn, user, only_saved=False):
        rows = conn.execute("SELECT * FROM backtests ORDER BY id DESC").fetchall()
        if user["role"] not in ("admin", "superadmin"):
            rows = [r for r in rows if r["username"] == user["username"]]
        if only_saved:
            rows = [r for r in rows if r["saved_name"]]
        return rows

    def api_bt_jobs(self, user):
        conn = db()
        rows = self._bt_rows(conn, user, only_saved=False)
        conn.close()
        out = []
        for r in rows[:60]:
            try:
                res = json.loads(r["result"] or "{}")
                cfg = json.loads(r["config"] or "{}")
            except Exception:
                res, cfg = {}, {}
            out.append({"id": r["id"], "username": r["username"], "strategy_name": r["strategy_name"],
                        "symbol": r["symbol"], "status": r["status"], "saved_name": r["saved_name"],
                        "created_at": r["created_at"], "config": cfg, "summary": res.get("summary", {})})
        return self._send(200, {"Status": True, "Data": out})

    def api_bt_result(self, bid, user):
        conn = db()
        row = conn.execute("SELECT * FROM backtests WHERE id=?", (bid,)).fetchone()
        conn.close()
        if not row:
            return self._send(404, {"Status": False, "message": "Backtest result not found"})
        if user["role"] not in ("admin", "superadmin") and row["username"] != user["username"]:
            return self._send(403, {"Status": False, "message": "Not allowed"})
        try:
            res = json.loads(row["result"] or "{}")
        except Exception:
            res = {}
        return self._send(200, {"Status": True, "backtest_id": row["id"], "username": row["username"],
                                "saved_name": row["saved_name"], "created_at": row["created_at"],
                                "config": json.loads(row["config"] or "{}"), "result": res})

    def api_bt_saved(self, user):
        conn = db()
        rows = self._bt_rows(conn, user, only_saved=True)
        conn.close()
        out = []
        for r in rows[:60]:
            try:
                res = json.loads(r["result"] or "{}")
                cfg = json.loads(r["config"] or "{}")
            except Exception:
                res, cfg = {}, {}
            out.append({"id": r["id"], "username": r["username"], "name": r["saved_name"],
                        "strategy_name": r["strategy_name"], "symbol": r["symbol"],
                        "created_at": r["created_at"], "saved_at": r["completed_at"],
                        "config": cfg, "summary": res.get("summary", {})})
        return self._send(200, {"Status": True, "Data": out})

    def api_bt_save(self, body, user):
        bid = body.get("backtest_id")
        name = str(body.get("name") or "").strip()
        if not name:
            return self._send(200, {"Status": False, "message": "Please enter a name for this saved result"})
        conn = db()
        row = conn.execute("SELECT * FROM backtests WHERE id=?", (bid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Backtest not found"})
        if user["role"] not in ("admin", "superadmin") and row["username"] != user["username"]:
            conn.close()
            return self._send(403, {"Status": False, "message": "Not allowed"})
        conn.execute("UPDATE backtests SET saved_name=?, completed_at=? WHERE id=?", (name, _now(0), bid))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Saved backtest result {name}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Result saved successfully"})

    def api_bt_strategies(self, user):
        conn = db()
        rows = conn.execute("SELECT * FROM backtest_strategies ORDER BY id DESC").fetchall()
        conn.close()
        if user["role"] not in ("admin", "superadmin"):
            rows = [r for r in rows if r["username"] == user["username"]]
        out = []
        for r in rows:
            try:
                logic = json.loads(r["logic_json"] or "{}")
            except Exception:
                logic = {}
            out.append({"id": r["id"], "username": r["username"], "name": r["name"], "logical_json": logic,
                        "backtest_config": logic.get("backtest_config", {}), "created_at": r["created_at"]})
        return self._send(200, {"Status": True, "Data": out})

    def api_bt_strategy_create(self, body, user):
        name = str(body.get("name") or "").strip()
        cfg = body.get("config") or bt_default_cfg()
        if not name:
            return self._send(200, {"Status": False, "message": "Strategy name is required"})
        logic = {"is_options_strategy": True, "backtest_config": cfg,
                 "rules": [f"Base: {cfg.get('strategy')}", f"Asset: {cfg.get('symbol')}",
                           f"Interval: {cfg.get('entry_time')} -> {cfg.get('exit_time')}"]}
        conn = db()
        cur = conn.execute("INSERT INTO backtest_strategies (username, name, logic_json, created_at) VALUES (?,?,?,?)",
                           (user["username"], name, json.dumps(logic), _now(0)))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Saved strategy preset {name}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Strategy saved to Strategy Forge", "id": cur.lastrowid})

    def api_bt_strategy_delete(self, sid, user):
        conn = db()
        row = conn.execute("SELECT * FROM backtest_strategies WHERE id=?", (sid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Strategy not found"})
        if user["role"] not in ("admin", "superadmin") and row["username"] != user["username"]:
            conn.close()
            return self._send(403, {"Status": False, "message": "Not allowed"})
        conn.execute("DELETE FROM backtest_strategies WHERE id=?", (sid,))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Strategy preset deleted"})

    def api_optionchain(self, query, user):
        sym = (query.get("symbol") or ["NIFTY"])[0].upper()
        spot_map = {"NIFTY": 25734.10, "BANKNIFTY": 63499.80, "FINNIFTY": 28709.50, "SENSEX": 81200.0}
        idx_name = {"NIFTY": "NIFTY 50", "BANKNIFTY": "NIFTY BANK", "FINNIFTY": "NIFTY FINANCIAL SERVICES"}.get(sym)
        live_spot, live_chg, spot_source, live_ts = None, None, "simulated", ""
        if idx_name:
            payload = build_nse_market_payload()
            if payload:
                for it in payload.get("indices", []):
                    if it.get("symbol") == idx_name and it.get("price") is not None:
                        live_spot = float(it["price"])
                        live_chg = it.get("change_pct")
                        spot_source = "NSE"
                        live_ts = payload.get("timestamp") or ""
                        break
        spot = live_spot if live_spot is not None else (spot_map.get(sym, 25734.10) + random.uniform(-14, 14))
        step = 50.0 if sym in ("NIFTY", "FINNIFTY") else 100.0
        atm = round(spot / step) * step
        strikes = []
        for k in range(-6, 7):
            strike = atm + k * step
            def leg(opt):
                intrinsic = max(spot - strike, 0.0) if opt == "CE" else max(strike - spot, 0.0)
                tv = max(6.0, 95.0 - abs(spot - strike) * 0.25 + random.uniform(-4, 4))
                ltp = round(intrinsic + tv, 2)
                return {"ltp": ltp, "chg_pct": round(random.uniform(-12, 12), 2),
                        "oi": random.randint(15000, 900000), "vol": random.randint(5000, 450000)}
            strikes.append({"strike": strike, "ce": leg("CE"), "pe": leg("PE"), "atm": abs(strike - atm) < 1})
        return self._send(200, {"Status": True, "symbol": sym, "spot": round(spot, 2), "step": step,
                                "spot_source": spot_source, "spot_change_pct": live_chg, "live_timestamp": live_ts,
                                "expiries": ["2026-12-24", "2026-12-31", "2027-01-29"], "strikes": strikes})

    # ========================================================================
    # Admin: Strategy Today (day-wise strategy entries/exits) + test trades
    # ========================================================================
    def _is_test_trade(self, t):
        try:
            return bool(t["is_test"])
        except Exception:
            return False

    def _st_family_from_rows(self, conn, strategy_name, group_name):
        if strategy_name:
            r = conn.execute("""SELECT s.main_strategy AS family, s.symbol AS symbol, g.group_name AS group_name
                                FROM scripts s LEFT JOIN groups g ON g.id=s.group_id
                                WHERE s.strategy=? AND (?='' OR g.group_name=? OR g.group_name IS NULL) LIMIT 1""",
                             (strategy_name, group_name, group_name)).fetchone()
            if r:
                return r["family"], r["symbol"], r["group_name"]
            r = conn.execute("""SELECT strategy_family AS family, symbol, group_name FROM trades
                                WHERE strategy_name=? AND (?='' OR group_name=?) ORDER BY id DESC LIMIT 1""",
                             (strategy_name, group_name, group_name)).fetchone()
            if r:
                return r["family"], r["symbol"], r["group_name"]
            for cname, cfam in STRATEGY_CATALOG:
                if cname == strategy_name:
                    return cfam, "NIFTY", group_name
        return "Scalping", "NIFTY", group_name

    def api_strategy_today(self, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        req_date = (query.get("date") or [""])[0].strip() or TODAY
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", req_date):
            return self._send(200, {"Status": False, "message": "Invalid date - use YYYY-MM-DD"})
        conn = db()
        try:
            _sync_increnzo_scripts(conn)
            conn.commit()
        except Exception:
            pass
        rows = conn.execute("SELECT * FROM trades WHERE substr(COALESCE(entry_time, created_at),1,10)=? ORDER BY entry_time, id", (req_date,)).fetchall()
        scripts = conn.execute("""SELECT s.strategy, s.main_strategy, s.symbol, s.trading, s.owner, g.group_name
                                  FROM scripts s LEFT JOIN groups g ON g.id=s.group_id ORDER BY s.id""").fetchall()
        conn.close()
        grouped = {}
        for r in rows:
            key = ((r["strategy_name"] or "-").strip(), (r["group_name"] or "-").strip())
            grouped.setdefault(key, []).append(r)
        strategies = []
        for (sname, gname), trs in grouped.items():
            closed_trs = [t for t in trs if (t["exit_time"] or t["exit_price"] is not None)]
            open_trs = [t for t in trs if not (t["exit_time"] or t["exit_price"] is not None)]
            pnls = [float(t["pnl"] or 0) for t in trs]
            wins = sum(1 for p in pnls if p > 0)
            losses = sum(1 for p in pnls if p < 0)
            entries = sorted(t["entry_time"] for t in trs if t["entry_time"])
            exits = sorted(t["exit_time"] for t in closed_trs if t["exit_time"])
            strategies.append({
                "key": f"{sname}|{gname}",
                "strategy_name": sname, "strategy_family": trs[0]["strategy_family"] or "-",
                "group_name": gname, "symbol": trs[0]["symbol"] or "-",
                "configured": any((sc["strategy"] == sname and (sc["group_name"] or sc["strategy"] or sc["owner"]) == gname) for sc in scripts),
                "total_trades": len(trs), "closed": len(closed_trs), "open": len(open_trs),
                "wins": wins, "losses": losses,
                "win_rate": round(wins / (wins + losses) * 100.0, 1) if (wins + losses) else 0.0,
                "pnl": round(sum(pnls), 2),
                "avg_pnl": round(sum(pnls) / len(pnls), 2) if pnls else 0.0,
                "avg_entry": round(sum(float(t["entry_price"] or 0) for t in trs) / len(trs), 2),
                "avg_exit": round(sum(float(t["exit_price"] or 0) for t in closed_trs) / len(closed_trs), 2) if closed_trs else None,
                "qty": round(sum(float(t["quantity"] or 0) for t in trs), 2),
                "first_entry": entries[0][11:16] if entries else "",
                "last_exit": exits[-1][11:16] if exits else "",
                "users": len({t["username"] for t in trs if t["username"]}),
                "test_trades": sum(1 for t in trs if self._is_test_trade(t)),
            })
        seen_keys = {(x["strategy_name"], x["group_name"]) for x in strategies}
        for sc in scripts:
            sname = (sc["strategy"] or "").strip()
            gname = (sc["group_name"] or sc["owner"] or sname or "-").strip()
            if not sname or (sname, gname) in seen_keys:
                continue
            seen_keys.add((sname, gname))
            strategies.append({
                "key": f"{sname}|{gname}", "strategy_name": sname, "strategy_family": sc["main_strategy"] or "-",
                "group_name": gname, "symbol": sc["symbol"] or "-", "configured": True,
                "total_trades": 0, "closed": 0, "open": 0, "wins": 0, "losses": 0, "win_rate": 0.0,
                "pnl": 0.0, "avg_pnl": 0.0, "avg_entry": None, "avg_exit": None, "qty": 0.0,
                "first_entry": "", "last_exit": "", "users": 0, "test_trades": 0,
            })
        # Always include the complete built-in strategy catalog (even with no configured
        # bot script and no trades on the selected date).
        seen_names = {x["strategy_name"] for x in strategies}
        for cname, cfam in STRATEGY_CATALOG:
            if not cname or cname in seen_names:
                continue
            seen_names.add(cname)
            seen_keys.add((cname, "-"))
            strategies.append({
                "key": f"{cname}|-", "strategy_name": cname, "strategy_family": cfam,
                "group_name": "-", "symbol": "NIFTY", "configured": False,
                "total_trades": 0, "closed": 0, "open": 0, "wins": 0, "losses": 0, "win_rate": 0.0,
                "pnl": 0.0, "avg_pnl": 0.0, "avg_entry": None, "avg_exit": None, "qty": 0.0,
                "first_entry": "", "last_exit": "", "users": 0, "test_trades": 0,
            })
        strategies.sort(key=lambda x: (-x["total_trades"], -x["pnl"], x["strategy_name"].lower()))
        total_trades = sum(x["total_trades"] for x in strategies)
        closed = sum(x["closed"] for x in strategies)
        opn = sum(x["open"] for x in strategies)
        wins = sum(x["wins"] for x in strategies)
        losses = sum(x["losses"] for x in strategies)
        summary = {
            "total_strategies": len(strategies),
            "traded_strategies": sum(1 for x in strategies if x["total_trades"] > 0),
            "total_trades": total_trades, "closed": closed, "open": opn,
            "total_pnl": round(sum(x["pnl"] for x in strategies), 2),
            "wins": wins, "losses": losses,
            "win_rate": round(wins / (wins + losses) * 100.0, 1) if (wins + losses) else 0.0,
            "test_trades": sum(x["test_trades"] for x in strategies),
        }
        return self._send(200, {"Status": True, "date": req_date, "today": TODAY, "is_today": req_date == TODAY,
                                "summary": summary, "strategies": strategies})

    def api_strategy_today_trades(self, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        req_date = (query.get("date") or [""])[0].strip() or TODAY
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", req_date):
            return self._send(200, {"Status": False, "message": "Invalid date - use YYYY-MM-DD"})
        strategy = (query.get("strategy") or [""])[0].strip()
        group = (query.get("group") or [""])[0].strip()
        conn = db()
        sql = "SELECT * FROM trades WHERE substr(COALESCE(entry_time, created_at),1,10)=?"
        params = [req_date]
        if strategy:
            sql += " AND strategy_name=?"
            params.append(strategy)
        if group and group != "-":
            sql += " AND COALESCE(group_name,'-')=?"
            params.append(group)
        sql += " ORDER BY entry_time, id"
        rows = conn.execute(sql, params).fetchall()
        conn.close()
        trades = []
        for r in rows:
            closed = bool(r["exit_time"] or r["exit_price"] is not None)
            entry_time = r["entry_time"] or r["created_at"] or ""
            exit_time = r["exit_time"] or ""
            entry_price = float(r["entry_price"] or 0)
            exit_price = r["exit_price"]
            qty = float(r["quantity"] or 0)
            ttype = (r["trade_type"] or "BUY").upper()
            pnl = float(r["pnl"] or 0)
            try:
                e_dt = datetime.strptime(entry_time[:16], "%Y-%m-%d %H:%M")
                x_dt = datetime.strptime(exit_time[:16], "%Y-%m-%d %H:%M") if exit_time else None
                dur = int((x_dt - e_dt).total_seconds() // 60) if x_dt else None
            except Exception:
                dur = None
            pnl_pct = round((float(exit_price) - entry_price) / entry_price * 100.0 * (1 if ttype == "BUY" else -1), 2) if (closed and exit_price is not None and entry_price) else None
            trades.append({
                "id": r["id"], "username": r["username"], "strategy_family": r["strategy_family"],
                "strategy_name": r["strategy_name"], "group_name": r["group_name"] or "-",
                "symbol": r["symbol"], "exchange": r["exchange"], "trade_type": ttype,
                "entry_date": entry_time[:10], "entry_clock": entry_time[11:16] if len(entry_time) >= 16 else "",
                "entry_time": entry_time, "entry_price": entry_price,
                "exit_date": exit_time[:10] if exit_time else "", "exit_clock": exit_time[11:16] if len(exit_time) >= 16 else "",
                "exit_time": exit_time, "exit_price": exit_price, "quantity": qty, "pnl": round(pnl, 2),
                "pnl_pct": pnl_pct, "target": r["target"], "sl": r["sl"],
                "exit_reason": r["exit_reason"] or ("OPEN" if not closed else "-"),
                "execution_mode": r["execution_mode"] or "-", "status": "Closed" if closed else "Open",
                "duration_min": dur, "is_test": self._is_test_trade(r),
            })
        pnls = [t["pnl"] for t in trades]
        wins = sum(1 for p in pnls if p > 0)
        losses = sum(1 for p in pnls if p < 0)
        closed_list = [t for t in trades if t["status"] == "Closed"]
        entries = sorted(t["entry_clock"] for t in trades if t["entry_clock"])
        exits = sorted(t["exit_clock"] for t in closed_list if t["exit_clock"])
        summary = {
            "total_trades": len(trades), "closed": len(closed_list), "open": len(trades) - len(closed_list),
            "pnl": round(sum(pnls), 2), "wins": wins, "losses": losses,
            "win_rate": round(wins / (wins + losses) * 100.0, 1) if (wins + losses) else 0.0,
            "avg_pnl": round(sum(pnls) / len(pnls), 2) if pnls else 0.0,
            "best": round(max(pnls), 2) if pnls else 0.0, "worst": round(min(pnls), 2) if pnls else 0.0,
            "first_entry": entries[0] if entries else "", "last_exit": exits[-1] if exits else "",
            "test_trades": sum(1 for t in trades if t["is_test"]),
        }
        return self._send(200, {"Status": True, "date": req_date, "strategy": strategy, "group": group,
                                "summary": summary, "trades": trades})

    def api_strategy_today_test(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        strategy_name = str(body.get("strategy_name") or "").strip()
        group_name = str(body.get("group_name") or "").strip()
        if group_name == "-":
            group_name = ""
        req_date = str(body.get("date") or "").strip() or TODAY
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", req_date):
            return self._send(200, {"Status": False, "message": "Invalid date - use YYYY-MM-DD"})
        if not strategy_name:
            return self._send(200, {"Status": False, "message": "Strategy name is required"})
        conn = db()
        family, symbol, grp = self._st_family_from_rows(conn, strategy_name, group_name)
        family = family or "Scalping"
        symbol = (symbol or "NIFTY").upper()
        group = group_name or (grp or "Test Bot")
        prev = conn.execute("SELECT username FROM trades WHERE strategy_name=? ORDER BY id DESC LIMIT 1", (strategy_name,)).fetchone()
        clients = [r["username"] for r in conn.execute("SELECT username FROM users WHERE role='user'").fetchall()]
        uname = prev["username"] if (prev and prev["username"] in clients) else (random.choice(clients) if clients else user["username"])
        base_map = {"NIFTY": 25650.0, "BANKNIFTY": 63600.0, "FINNIFTY": 28600.0, "MIDCPNIFTY": 14480.0,
                    "RELIANCE": 5960.0, "HDFCBANK": 1740.0, "TCS": 4100.0, "INFY": 1850.0, "ICICIBANK": 1290.0, "SBIN": 820.0}
        base = base_map.get(symbol) or round(random.uniform(350, 3200), 2)
        drift = 0.004 if symbol in ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY") else 0.006
        client_lot = _client_lot(conn, uname)
        created = []
        n_test = 2
        for i in range(n_test):
            ttype = "BUY" if i % 2 == 0 else "SELL"
            sign = 1 if ttype == "BUY" else -1
            entry_min = random.randint(9 * 60 + 20, 14 * 60 + 30)
            hold = random.randint(8, 55)
            exit_min = min(entry_min + hold, 15 * 60 + 20)
            entry_time = f"{req_date} {entry_min // 60:02d}:{entry_min % 60:02d}:00"
            exit_time = f"{req_date} {exit_min // 60:02d}:{exit_min % 60:02d}:00"
            entry_price = round(base * (1 + random.uniform(-drift, drift)), 2)
            qty = float(client_lot)
            tgt_pts = round(entry_price * random.uniform(0.004, 0.011), 2)
            sl_pts = round(entry_price * random.uniform(0.003, 0.008), 2)
            win = random.random() < 0.6
            move = tgt_pts if win else -sl_pts
            exit_price = round(entry_price + move * sign, 2)
            pnl = round((exit_price - entry_price) * qty * sign, 2)
            target = round(entry_price + tgt_pts * sign, 2)
            sl = round(entry_price - sl_pts * sign, 2)
            reason = "TARGET" if (win and random.random() < 0.7) else ("TIME_EXIT" if win else "STOPLOSS")
            token = str(random.randint(10000, 99999))
            cur = conn.execute("""INSERT INTO trades (username, strategy_family, strategy_name, symbol, token, exchange, trade_type, entry_time, entry_price, exit_time, exit_price, quantity, pnl, target, sl, exit_reason, execution_mode, group_name, created_at, is_test)
                                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                               (uname, family, strategy_name, symbol, token, "NSE", ttype, entry_time, entry_price, exit_time, exit_price, qty, pnl, target, sl, reason, "Mock Trade", group, entry_time, 1))
            created.append(cur.lastrowid)
            try:
                trow = conn.execute("SELECT * FROM trades WHERE id=?", (cur.lastrowid,)).fetchone()
                meta = derive_trade_contract(row_dict(trow))
                ls = float(meta.get("lot_size") or TRADE_LOT_SIZES.get(symbol, 1) or 1)
                eff_qty = float(client_lot) * ls
                eff_pnl = round((exit_price - entry_price) * eff_qty * sign, 2)
                conn.execute("UPDATE trades SET quantity=?, pnl=? WHERE id=?", (eff_qty, eff_pnl, cur.lastrowid))
                meta["lots"] = eff_qty
                meta["lot_size"] = ls
                apply_trade_meta(conn, cur.lastrowid, explicit=meta)
            except Exception:
                pass
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(),
                      f"Tested strategy {strategy_name} ({group}) - {n_test} test trades", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": f"{n_test} test trades generated for {strategy_name} ({group})",
                                "created": n_test, "ids": created, "username": uname, "symbol": symbol, "family": family})

    # ========================================================================
    # Admin: Strategy Win Rate (all-time + today per strategy, with trades)
    # ========================================================================
    def _wr_trade_row(self, r):
        closed = bool(r["exit_time"] or r["exit_price"] is not None)
        entry_time = r["entry_time"] or r["created_at"] or ""
        exit_time = r["exit_time"] or ""
        entry_price = float(r["entry_price"] or 0)
        exit_price = r["exit_price"]
        qty = float(r["quantity"] or 0)
        ttype = (r["trade_type"] or "BUY").upper()
        pnl = float(r["pnl"] or 0)
        try:
            e_dt = datetime.strptime(entry_time[:16], "%Y-%m-%d %H:%M")
            x_dt = datetime.strptime(exit_time[:16], "%Y-%m-%d %H:%M") if exit_time else None
            dur = int((x_dt - e_dt).total_seconds() // 60) if x_dt else None
        except Exception:
            dur = None
        pnl_pct = round((float(exit_price) - entry_price) / entry_price * 100.0 * (1 if ttype == "BUY" else -1), 2) if (closed and exit_price is not None and entry_price) else None
        return {
            "id": r["id"], "username": r["username"], "strategy_family": r["strategy_family"],
            "strategy_name": r["strategy_name"], "group_name": r["group_name"] or "-",
            "symbol": r["symbol"], "exchange": r["exchange"], "trade_type": ttype,
            "entry_date": entry_time[:10], "entry_clock": entry_time[11:19] if len(entry_time) >= 19 else (entry_time[11:16] if len(entry_time) >= 16 else ""),
            "entry_time": entry_time, "entry_price": entry_price,
            "exit_date": exit_time[:10] if exit_time else "",
            "exit_clock": exit_time[11:19] if len(exit_time) >= 19 else (exit_time[11:16] if len(exit_time) >= 16 else ""),
            "exit_time": exit_time, "exit_price": exit_price, "quantity": qty, "pnl": round(pnl, 2),
            "pnl_pct": pnl_pct, "target": r["target"], "sl": r["sl"],
            "exit_reason": r["exit_reason"] or ("OPEN" if not closed else "-"),
            "execution_mode": r["execution_mode"] or "-", "status": "Closed" if closed else "Open",
            "duration_min": dur, "contract_symbol": r["contract_symbol"], "segment": r["segment"],
        }

    def api_strategy_win_rate(self, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        today = ist_now().strftime("%Y-%m-%d")
        conn = db()
        try:
            _sync_increnzo_scripts(conn)
            conn.commit()
        except Exception:
            pass
        rows = conn.execute("SELECT * FROM trades WHERE COALESCE(is_test,0)=0 ORDER BY entry_time, id").fetchall()
        scripts = conn.execute("""SELECT s.strategy, s.main_strategy, s.symbol, s.trading, s.owner, s.exchange, s.config, g.group_name
                                  FROM scripts s LEFT JOIN groups g ON g.id=s.group_id ORDER BY s.id""").fetchall()
        conn.close()

        def _stats(trs):
            closed = [t for t in trs if (t["exit_time"] or t["exit_price"] is not None)]
            wins = sum(1 for t in closed if float(t["pnl"] or 0) > 0)
            losses = sum(1 for t in closed if float(t["pnl"] or 0) < 0)
            pnls = [float(t["pnl"] or 0) for t in trs]
            return {
                "trades": len(trs), "closed": len(closed), "open": len(trs) - len(closed),
                "wins": wins, "losses": losses,
                "win_rate": round(wins / (wins + losses) * 100.0, 1) if (wins + losses) else 0.0,
                "pnl": round(sum(pnls), 2),
                "avg_pnl": round(sum(pnls) / len(pnls), 2) if pnls else 0.0,
            }

        def _zero_row(sname, fam, gname, sym, configured):
            return {
                "key": f"{sname}|{gname}", "strategy_name": sname, "strategy_family": fam or "-",
                "group_name": gname, "symbol": sym or "-", "configured": configured,
                "total_trades": 0, "closed": 0, "open": 0, "wins": 0, "losses": 0, "win_rate": 0.0,
                "pnl": 0.0, "avg_pnl": 0.0,
                "today_trades": 0, "today_closed": 0, "today_open": 0, "today_wins": 0, "today_losses": 0,
                "today_win_rate": 0.0, "today_pnl": 0.0, "today_avg_pnl": 0.0,
                "last_entry": "", "users": 0, "configured_script": configured,
            }

        grouped = {}
        for r in rows:
            key = ((r["strategy_name"] or "-").strip(), (r["group_name"] or "-").strip())
            grouped.setdefault(key, []).append(r)

        strategies = []
        for (sname, gname), trs in grouped.items():
            all_s = _stats(trs)
            today_trs = [t for t in trs if str(t["entry_time"] or t["created_at"] or "")[:10] == today]
            td_s = _stats(today_trs)
            entries = sorted(t["entry_time"] for t in trs if t["entry_time"])
            strategies.append({
                "key": f"{sname}|{gname}", "strategy_name": sname,
                "strategy_family": trs[0]["strategy_family"] or "-",
                "group_name": gname, "symbol": trs[0]["symbol"] or "-",
                "configured": any((sc["strategy"] == sname and (sc["group_name"] or sc["strategy"] or sc["owner"]) == gname) for sc in scripts),
                "configured_script": any((sc["strategy"] == sname and (sc["group_name"] or sc["strategy"] or sc["owner"]) == gname) for sc in scripts),
                "total_trades": all_s["trades"], "closed": all_s["closed"], "open": all_s["open"],
                "wins": all_s["wins"], "losses": all_s["losses"], "win_rate": all_s["win_rate"],
                "pnl": all_s["pnl"], "avg_pnl": all_s["avg_pnl"],
                "today_trades": td_s["trades"], "today_closed": td_s["closed"], "today_open": td_s["open"],
                "today_wins": td_s["wins"], "today_losses": td_s["losses"], "today_win_rate": td_s["win_rate"],
                "today_pnl": td_s["pnl"], "today_avg_pnl": td_s["avg_pnl"],
                "last_entry": entries[-1] if entries else "",
                "users": len({t["username"] for t in trs if t["username"]}),
            })
        seen_keys = {(x["strategy_name"], x["group_name"]) for x in strategies}
        seen_names = {x["strategy_name"] for x in strategies}
        for sc in scripts:
            sname = (sc["strategy"] or "").strip()
            gname = (sc["group_name"] or sc["owner"] or sname or "-").strip()
            if not sname or (sname, gname) in seen_keys:
                continue
            seen_keys.add((sname, gname))
            seen_names.add(sname)
            strategies.append(_zero_row(sname, sc["main_strategy"], gname, sc["symbol"], True))
        for cname, cfam in STRATEGY_CATALOG:
            if not cname or cname in seen_names:
                continue
            seen_names.add(cname)
            seen_keys.add((cname, "-"))
            strategies.append(_zero_row(cname, cfam, "-", "NIFTY", False))
        strategies.sort(key=lambda x: (-x["total_trades"], -x["today_trades"], -x["win_rate"], x["strategy_name"].lower()))

        def _sum(key):
            return sum(float(x.get(key) or 0) for x in strategies)

        total_wins = int(_sum("wins"))
        total_losses = int(_sum("losses"))
        today_wins = int(_sum("today_wins"))
        today_losses = int(_sum("today_losses"))
        summary = {
            "total_strategies": len(strategies),
            "traded_strategies": sum(1 for x in strategies if x["total_trades"] > 0),
            "today_traded_strategies": sum(1 for x in strategies if x["today_trades"] > 0),
            "total_trades": int(_sum("total_trades")), "closed": int(_sum("closed")), "open": int(_sum("open")),
            "wins": total_wins, "losses": total_losses,
            "win_rate": round(total_wins / (total_wins + total_losses) * 100.0, 1) if (total_wins + total_losses) else 0.0,
            "total_pnl": round(_sum("pnl"), 2),
            "today_trades": int(_sum("today_trades")), "today_closed": int(_sum("today_closed")),
            "today_open": int(_sum("today_open")),
            "today_wins": today_wins, "today_losses": today_losses,
            "today_win_rate": round(today_wins / (today_wins + today_losses) * 100.0, 1) if (today_wins + today_losses) else 0.0,
            "today_pnl": round(_sum("today_pnl"), 2),
        }
        return self._send(200, {"Status": True, "today": today, "summary": summary, "strategies": strategies})

    def api_strategy_win_rate_trades(self, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        strategy = (query.get("strategy") or [""])[0].strip()
        group = (query.get("group") or [""])[0].strip()
        scope = (query.get("scope") or ["all"])[0].strip().lower()
        if scope not in ("all", "today"):
            scope = "all"
        today = ist_now().strftime("%Y-%m-%d")
        conn = db()
        sql = "SELECT * FROM trades WHERE COALESCE(is_test,0)=0"
        params = []
        if scope == "today":
            sql += " AND substr(COALESCE(entry_time, created_at),1,10)=?"
            params.append(today)
        if strategy:
            sql += " AND strategy_name=?"
            params.append(strategy)
        if group and group != "-":
            sql += " AND COALESCE(group_name,'-')=?"
            params.append(group)
        sql += " ORDER BY entry_time DESC, id DESC LIMIT 2000"
        rows = conn.execute(sql, params).fetchall()
        conn.close()
        trades = [self._wr_trade_row(r) for r in rows]
        closed = [t for t in trades if t["status"] == "Closed"]
        closed_pnls = [t["pnl"] for t in closed]
        wins = sum(1 for p in closed_pnls if p > 0)
        losses = sum(1 for p in closed_pnls if p < 0)
        all_pnls = [t["pnl"] for t in trades]
        summary = {
            "total_trades": len(trades), "closed": len(closed), "open": len(trades) - len(closed),
            "wins": wins, "losses": losses,
            "win_rate": round(wins / (wins + losses) * 100.0, 1) if (wins + losses) else 0.0,
            "pnl": round(sum(all_pnls), 2), "avg_pnl": round(sum(all_pnls) / len(all_pnls), 2) if all_pnls else 0.0,
            "best": round(max(closed_pnls), 2) if closed_pnls else 0.0,
            "worst": round(min(closed_pnls), 2) if closed_pnls else 0.0,
        }
        return self._send(200, {"Status": True, "strategy": strategy, "group": group, "scope": scope,
                                "date": today if scope == "today" else "all", "summary": summary, "trades": trades})

    # ========================================================================
    # Increnzo-style Signal Copy + Rule Strategies API
    # ========================================================================
    def api_inc_route(self, method, sub, body, query, user):
        user = dict(user) if user is not None else {}
        role = user.get("role")
        is_admin = role in ("admin", "superadmin")
        sub = str(sub or "").strip("/")
        conn = db()
        try:
            _inc_seed_data(conn)
            if sub == "overview":
                if not is_admin:
                    return self._send(403, {"Status": False, "message": "Admin privileges required"})
                strategies = [dict(r) for r in conn.execute("SELECT * FROM inc_strategies ORDER BY id").fetchall()]
                services = [dict(r) for r in conn.execute("SELECT * FROM inc_services ORDER BY id").fetchall()]
                allocations = [dict(r) for r in conn.execute("""
                    SELECT a.*, u.name AS user_name, u.email AS user_email
                    FROM inc_allocations a LEFT JOIN users u ON lower(u.username)=lower(a.username)
                    ORDER BY a.id DESC""").fetchall()]
                signals = [_inc_signal_dict(r) for r in conn.execute("SELECT * FROM inc_signals ORDER BY id DESC LIMIT 250").fetchall()]
                results = [dict(r) for r in conn.execute("SELECT * FROM inc_signal_results ORDER BY id DESC LIMIT 400").fetchall()]
                tranches = [dict(r) for r in conn.execute(
                    "SELECT * FROM inc_tranches ORDER BY CASE status WHEN 'OPEN' THEN 0 ELSE 1 END, id DESC LIMIT 300").fetchall()]
                inc_trades = [dict(r) for r in conn.execute(
                    "SELECT * FROM trades WHERE data_source='Signal Copy' ORDER BY id DESC LIMIT 250").fetchall()]
                rules = []
                for rr in conn.execute("SELECT * FROM inc_rule_strategies ORDER BY id DESC").fetchall():
                    rd = dict(rr)
                    try:
                        rd["condition_array"] = json.loads(rd.get("condition_array") or "[]")
                    except Exception:
                        rd["condition_array"] = []
                    try:
                        rd["state"] = json.loads(rd.get("state_json") or "{}")
                    except Exception:
                        rd["state"] = {}
                    rd["signal_count"] = conn.execute("SELECT COUNT(*) AS c FROM inc_signals WHERE rule_name=?", (rd["name"],)).fetchone()["c"]
                    rules.append(rd)
                overview = inc_overview(conn)
                users = [{"username": r["username"], "name": r["name"]} for r in
                         conn.execute("SELECT username, name FROM users WHERE role='user' ORDER BY username").fetchall()]
                return self._send(200, {"Status": True, "strategies": strategies, "services": services,
                                        "allocations": allocations, "signals": signals, "results": results,
                                        "tranches": tranches, "rules": rules, "overview": overview, "users": users,
                                        "trades": inc_trades})

            if sub == "my":
                uname = user.get("username") if role == "user" else (query.get("username") or [user.get("username") or ""])[0]
                allocs = [dict(r) for r in conn.execute("SELECT * FROM inc_allocations WHERE lower(username)=lower(?) ORDER BY id DESC", (uname,)).fetchall()]
                for a in allocs:
                    try:
                        a["strategy_names"] = json.loads(a.get("strategy_names") or "[]")
                    except Exception:
                        a["strategy_names"] = []
                tranches = [dict(r) for r in conn.execute("SELECT * FROM inc_tranches WHERE lower(username)=lower(?) ORDER BY CASE status WHEN 'OPEN' THEN 0 ELSE 1 END, id DESC LIMIT 200", (uname,)).fetchall()]
                results = [dict(r) for r in conn.execute("SELECT * FROM inc_signal_results WHERE lower(username)=lower(?) ORDER BY id DESC LIMIT 200", (uname,)).fetchall()]
                trades = [dict(r) for r in conn.execute("SELECT * FROM trades WHERE data_source='Signal Copy' AND lower(username)=lower(?) ORDER BY created_at DESC, id DESC LIMIT 500", (uname,)).fetchall()]
                return self._send(200, {"Status": True, "username": uname, "allocations": allocs, "tranches": tranches,
                                        "results": results, "trades": trades, "overview": inc_overview(conn, uname)})

            if not is_admin:
                return self._send(403, {"Status": False, "message": "Admin privileges required"})

            if sub == "strategies" and method == "POST":
                name = str(body.get("name") or body.get("strategy_name") or "").strip()
                if not name:
                    return self._send(200, {"Status": False, "message": "Strategy name is required"})
                try:
                    max_lots = int(body.get("max_lots") or 0)
                except Exception:
                    max_lots = 0
                try:
                    cur = conn.execute("""INSERT INTO inc_strategies
                        (name,segment,description,max_lots,amount,amount_month,amount_quarterly,amount_half_yearly,amount_yearly,active,created_at)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                                       (name, str(body.get("segment") or "O"), str(body.get("description") or ""), max_lots,
                                        _to_float_inc(body.get("amount"), 0) or 0, _to_float_inc(body.get("amount_month"), 0) or 0,
                                        _to_float_inc(body.get("amount_quarterly"), 0) or 0,
                                        _to_float_inc(body.get("amount_half_yearly"), 0) or 0,
                                        _to_float_inc(body.get("amount_yearly"), 0) or 0, 1,
                                        ist_now().strftime("%Y-%m-%d %H:%M:%S")))
                except Exception as e:
                    return self._send(200, {"Status": False, "message": "Could not add strategy: %s" % str(e)[:120]})
                conn.commit()
                return self._send(200, {"Status": True, "message": "Strategy saved", "id": cur.lastrowid})

            if sub == "services" and method == "POST":
                name = str(body.get("name") or "").strip().upper()
                if not name:
                    return self._send(200, {"Status": False, "message": "Service name is required"})
                try:
                    lotsize = max(1, int(body.get("lotsize") or 1))
                except Exception:
                    lotsize = 1
                try:
                    cur = conn.execute("""INSERT INTO inc_services (name,instrument_token,exch_seg,lotsize,segment,active,created_at)
                                          VALUES (?,?,?,?,?,?,?)""",
                                       (name, str(body.get("instrument_token") or ""), str(body.get("exch_seg") or "NFO").upper(),
                                        lotsize, str(body.get("segment") or "O"), 1, ist_now().strftime("%Y-%m-%d %H:%M:%S")))
                except Exception as e:
                    return self._send(200, {"Status": False, "message": "Could not add service: %s" % str(e)[:120]})
                conn.commit()
                return self._send(200, {"Status": True, "message": "Service saved", "id": cur.lastrowid})

            if sub == "allocations" and method == "POST":
                try:
                    aid = int(body.get("id") or 0)
                except Exception:
                    aid = 0
                username = str(body.get("username") or "").strip()
                service_name = str(body.get("service_name") or body.get("service") or "").strip().upper()
                if not username or not service_name:
                    return self._send(200, {"Status": False, "message": "username and service are required"})
                raw_names = body.get("strategy_names")
                if raw_names is None:
                    raw_names = body.get("strategies")
                if isinstance(raw_names, str):
                    try:
                        raw_names = json.loads(raw_names) if raw_names.strip().startswith("[") else [x.strip() for x in raw_names.split(",") if x.strip()]
                    except Exception:
                        raw_names = [x.strip() for x in raw_names.split(",") if x.strip()]
                names = []
                for x in (raw_names or []):
                    nm = str(x).strip()
                    if nm and nm not in names:
                        names.append(nm)
                if not names:
                    return self._send(200, {"Status": False, "message": "Select at least one strategy"})
                try:
                    lot_size = max(1, int(body.get("lot_size") or 1))
                except Exception:
                    lot_size = 1
                group_qty = 0
                try:
                    group_qty = max(0, int(body.get("group_qty") or 0))
                except Exception:
                    group_qty = 0
                now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
                vals = (username, service_name, json.dumps(names), lot_size, str(body.get("order_type") or "2"),
                        str(body.get("product_type") or "2"), "1" if str(body.get("active_status", "1")) in ("1", "true", "True", "on", "On") else "0",
                        group_qty, str(body.get("segment") or "O"))
                if aid:
                    conn.execute("""UPDATE inc_allocations SET username=?, service_name=?, strategy_names=?, lot_size=?,
                                    order_type=?, product_type=?, active_status=?, group_qty=?, segment=?, updated_at=? WHERE id=?""",
                                 vals + (now_s, aid))
                    conn.commit()
                    return self._send(200, {"Status": True, "message": "Allocation updated", "id": aid})
                cur = conn.execute("""INSERT INTO inc_allocations
                    (username,service_name,strategy_names,lot_size,order_type,product_type,active_status,group_qty,segment,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?)""", vals + (now_s, now_s))
                conn.commit()
                return self._send(200, {"Status": True, "message": "Allocation saved", "id": cur.lastrowid})

            if sub.startswith("allocations/") and method == "DELETE":
                aid = sub.split("/", 1)[1]
                conn.execute("DELETE FROM inc_allocations WHERE id=?", (aid,))
                conn.commit()
                return self._send(200, {"Status": True, "message": "Allocation deleted"})

            if sub == "signals" and method == "POST":
                payload, err = _inc_parse_signal_payload(body, user.get("username") or "admin")
                if err:
                    return self._send(200, {"Status": False, "message": err})
                cur = conn.execute("""INSERT INTO inc_signals
                    (sig_uid,strategy,symbol,trade_symbol,type,price,mt4_price,qty_percent,exchange,option_type,strike,expiry,
                     segment,token,lot_size,exit_status,target,stop_loss,tsl,price_type,username,created_at,dt_epoch,source,
                     rule_name,processed,note)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                                   (payload["sig_uid"], payload["strategy"], payload["symbol"], payload["trade_symbol"],
                                    payload["type"], payload["price"], payload["mt4_price"], payload["qty_percent"],
                                    payload["exchange"], payload["option_type"], payload["strike"], payload["expiry"],
                                    payload["segment"], payload["token"], payload["lot_size"], payload["exit_status"],
                                    payload["target"], payload["stop_loss"], payload["tsl"], payload["price_type"],
                                    payload["username"], payload["created_at"], payload["dt_epoch"], payload["source"],
                                    payload["rule_name"], 0, payload["note"]))
                sid = cur.lastrowid
                conn.commit()
                results = inc_process_signal(conn, sid)
                conn.commit()
                sig = conn.execute("SELECT * FROM inc_signals WHERE id=?", (sid,)).fetchone()
                return self._send(200, {"Status": True, "message": "Signal sent", "signal": _inc_signal_dict(sig),
                                        "results": results, "overview": inc_overview(conn)})

            if sub == "rules" and method == "POST":
                name = str(body.get("name") or "").strip()
                if not name:
                    return self._send(200, {"Status": False, "message": "Rule name is required"})
                items_raw = body.get("condition_array") or []
                items = []
                cond = str(body.get("condition") or "").strip()
                if _inc is not None and items_raw:
                    try:
                        items = [_inc.ConditionItem.from_dict(x) for x in items_raw]
                        cond = _inc.build_condition_text(items, "data.", False)
                    except Exception as e:
                        return self._send(200, {"Status": False, "message": "Invalid condition: %s" % str(e)[:120]})
                if not cond:
                    return self._send(200, {"Status": False, "message": "Build at least one condition row"})
                tf = str(body.get("timeframe") or "5M").upper()
                now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
                active = 1 if str(body.get("active", "1")).lower() not in ("0", "false", "off", "no") else 0
                cur = conn.execute("""INSERT INTO inc_rule_strategies
                    (name,strategy_name,symbol,exchange,timeframe,side,condition,condition_array,indicator,price_source,
                     period,inside_indicator,buffer_value,offset,target,stoploss,tsl,entry_time,exit_time,notrade_time,
                     number_of_trade,max_profit,max_loss,active,state_json,created_by,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                                   (name, str(body.get("strategy_name") or "INDEX PLUS"), str(body.get("symbol") or "NIFTY").upper(),
                                    str(body.get("exchange") or "NFO").upper(), tf, str(body.get("side") or "BUY").upper(),
                                    cond, json.dumps(items_raw), str(body.get("indicator") or "MA"),
                                    str(body.get("price_source") or "close"), str(body.get("period") or "1"),
                                    str(body.get("inside_indicator") or "EMA"), str(body.get("buffer_value") or "2"),
                                    str(body.get("offset") or "0"), _to_float_inc(body.get("target"), 0) or 0,
                                    _to_float_inc(body.get("stoploss"), 0) or 0, _to_float_inc(body.get("tsl"), 0) or 0,
                                    str(body.get("entry_time") or ""), str(body.get("exit_time") or ""),
                                    str(body.get("notrade_time") or ""), int(_to_float_inc(body.get("number_of_trade"), 0) or 0),
                                    _to_float_inc(body.get("max_profit"), 0) or 0, _to_float_inc(body.get("max_loss"), 0) or 0,
                                    active, "{}", user.get("username") or "admin", now_s, now_s))
                conn.commit()
                try:
                    _sync_increnzo_scripts(conn)
                    conn.commit()
                except Exception:
                    pass
                return self._send(200, {"Status": True, "message": "Rule strategy created", "id": cur.lastrowid, "condition": cond})

            if sub.startswith("rules/update") and method == "POST":
                try:
                    rid = int(body.get("id") or 0)
                except Exception:
                    rid = 0
                if not rid:
                    return self._send(200, {"Status": False, "message": "Rule id is required"})
                if body.get("delete"):
                    conn.execute("DELETE FROM inc_rule_strategies WHERE id=?", (rid,))
                    conn.execute("DELETE FROM inc_candles WHERE rule_id=?", (rid,))
                    conn.commit()
                    try:
                        _sync_increnzo_scripts(conn)
                        conn.commit()
                    except Exception:
                        pass
                    return self._send(200, {"Status": True, "message": "Rule deleted"})
                if "active" in body:
                    act = 1 if str(body.get("active")).lower() in ("1", "true", "on", "yes") else 0
                    conn.execute("UPDATE inc_rule_strategies SET active=?, updated_at=? WHERE id=?",
                                 (act, ist_now().strftime("%Y-%m-%d %H:%M:%S"), rid))
                    conn.commit()
                    try:
                        _sync_increnzo_scripts(conn)
                        conn.commit()
                    except Exception:
                        pass
                    return self._send(200, {"Status": True, "message": "Rule %s" % ("activated" if act else "paused")})
                return self._send(200, {"Status": True, "message": "No changes"})

            if sub == "rules/test" and method == "POST":
                if _inc is None:
                    return self._send(200, {"Status": False, "message": "Strategy engine module unavailable"})
                items_raw = body.get("condition_array") or []
                cond = str(body.get("condition") or "").strip()
                items = []
                if items_raw:
                    try:
                        items = [_inc.ConditionItem.from_dict(x) for x in items_raw]
                        cond = _inc.build_condition_text(items, "data.", False)
                    except Exception as e:
                        return self._send(200, {"Status": False, "message": "Invalid condition: %s" % str(e)[:120]})
                if not cond:
                    return self._send(200, {"Status": False, "message": "Build at least one condition row"})
                sym = str(body.get("symbol") or "NIFTY").upper()
                lot = _inc_default_lot_size(sym)
                rule = _inc.RuleStrategy(
                    name=str(body.get("name") or "Test Rule"), strategy_name=str(body.get("strategy_name") or "INDEX PLUS"),
                    scriptArray=[{"tradesymbol": sym, "exch_seg": str(body.get("exchange") or "NFO")}],
                    timeframe=str(body.get("timeframe") or "5M"), type=str(body.get("side") or "BUY").upper(),
                    condition=cond, condition_array=items,
                    target_stoploss={"target": str(_to_float_inc(body.get("target"), 0) or 0),
                                     "stoploss": str(_to_float_inc(body.get("stoploss"), 0) or 0),
                                     "tsl": str(_to_float_inc(body.get("tsl"), 0) or 0)},
                    timeTradeConddition=[{"entry": {"time": str(body.get("entry_time") or "")},
                                          "exit": {"time": str(body.get("exit_time") or "")},
                                          "notrade": {"time": str(body.get("notrade_time") or "")}}],
                    numberOfTrade=str(int(_to_float_inc(body.get("number_of_trade"), 0) or 0) or ""),
                    maxProfit=str(_to_float_inc(body.get("max_profit"), 0) or 0) if _to_float_inc(body.get("max_profit"), 0) else "",
                    maxLoss=str(_to_float_inc(body.get("max_loss"), 0) or 0) if _to_float_inc(body.get("max_loss"), 0) else "",
                )
                emitted = []
                runner = _inc.RuleStrategyRunner(rule, emit=emitted.append, symbol="NIFTY", lot_size=65)
                for c in _inc._rule_demo_candles():
                    runner.on_candle(c)
                out_sigs = [{"type": s.type_upper, "time": s.time_ist, "price": s.price_f, "exit_status": s.exit_status,
                             "target": s.target_f, "stop_loss": s.stop_loss_f} for s in emitted]
                return self._send(200, {"Status": True, "message": "Rule tested on demo candles", "condition": cond,
                                        "display_condition": rule.display_condition(), "signals": out_sigs,
                                        "realized_pnl": round(runner.realized_pnl, 2), "candles": 45,
                                        "lote_size": 65})

            return self._send(404, {"Status": False, "message": "Unknown Signal Copy endpoint: %s" % sub})
        finally:
            try:
                conn.close()
            except Exception:
                pass

    # ========================================================================
    # Broker / Demat connection (Set API Key + Live Trading toggle)
    # ========================================================================
    def api_brokernamelist(self, user):
        defs = []
        for b in BROKER_DEFS:
            x = dict(b)
            try:
                if _bds is not None:
                    x["pdf_url"] = "/backend/broker-guide/%s.pdf" % b["name"]
                    x["guide_url"] = "/backend/broker-guide/%s" % b["name"]
            except Exception:
                pass
            defs.append(x)
        return self._send(200, {"Status": True, "brokers": defs,
                                "Data": [{"BrokerName": b["name"], "label": b["label"]} for b in BROKER_DEFS]})

    def api_broker_guide_pdf(self, code):
        if _bds is None:
            return self._send(404, {"Status": False, "message": "Broker guides unavailable"})
        try:
            g = _bds.guide_for(code)
            data = _bds.guide_pdf_bytes(g["name"])
            fn = _bds.pdf_filename(g["name"])
            return self._send(200, data, "application/pdf",
                              {"Content-Disposition": 'inline; filename="%s"' % fn})
        except Exception as e:
            return self._send(500, {"Status": False, "message": "Could not generate PDF: %s" % e})

    def api_dhan_callback(self, query):
        """Aries-style Dhan partner-login callback: GET /backend/broker/Dhan?state=<username>&tokenId=...
        The login URL built by /backend/Dhan/{username} passes redirect_url=<this URL>, so Dhan's
        partner login (partner-login.dhan.co) returns here with tokenId. Consumes tokenId with the
        account's saved API Key & API Secret, saves the access token and redirects back to the panel."""
        def q(k):
            return str((query.get(k) or [""])[0] or "").strip()
        state = q("state") or q("username") or q("_path_username")
        token_id = q("tokenId") or q("tokenid") or q("TokenId") or q("token")
        if state and not token_id:
            # Defensive: tolerate redirect URLs where Dhan appended ?tokenId= after an existing ?state=
            low = state.lower()
            for sep in ("?tokenid=", "&tokenid="):
                if sep in low:
                    idx = low.index(sep)
                    token_id = state[idx + len(sep):].strip()
                    state = state[:idx].strip()
                    break
        if not token_id:
            return self._send(200, {"error": "tokenId not received from DHAN"})
        q2 = dict(query)
        q2["tokenId"] = [token_id]
        if state:
            q2["_path_username"] = [state]
        return self.api_broker_callback(q2)

    def api_broker_callback(self, query):
        """Public OAuth redirect landing page for broker API apps (Zerodha / Fyers / Upstox etc.).
        Shows the returned request_token / auth_code and the next token-exchange step."""
        import html as _html
        def q(k):
            return str((query.get(k) or [""])[0] or "")
        keys = ("request_token", "auth_code", "authCode", "code", "userId", "api_session", "session_token",
                "access_token", "token", "tokenId", "tokenid", "state", "action", "status", "type", "client_id",
                "error", "error_description")
        vals = {k: q(k) for k in keys if q(k)}
        if not vals.get("tokenId") and vals.get("tokenid"):
            vals["tokenId"] = vals["tokenid"]
        path_username = q("_path_username") or q("username")
        acct = None
        if path_username:
            try:
                conn = db()
                acct = conn.execute("SELECT username, name, role FROM users WHERE lower(username)=lower(?)", (path_username,)).fetchone()
                conn.close()
            except Exception:
                acct = None
        host = self.headers.get("Host") or ("localhost:%d" % DEFAULT_PORT)
        proto = (self.headers.get("X-Forwarded-Proto") or "http").split(",")[0].strip() or "http"
        redirect_uri = q("_redirect_uri") or (proto + "://" + host + "/backend/broker/callback" + ("/" + path_username if path_username else ""))
        acct_info = {"identified": bool(acct), "username": acct["username"] if acct else path_username, "name": acct["name"] if acct else "",
                     "role": acct["role"] if acct else ""} if path_username else None
        # Auto token exchange: if the redirect identifies a panel account with saved broker credentials,
        # exchange the returned code/request_token and store the access token in auth_key.
        exchange = None
        if acct and (vals.get("request_token") or vals.get("auth_code") or vals.get("authCode") or vals.get("code")):
            try:
                conn = db()
                brow = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (acct["username"],)).fetchone()
                conn.close()
                if brow:
                    exp = _brokers.exchange_token(brow["broker_name"], _broker_row_plain(brow), dict(vals), redirect_uri=redirect_uri)
                    if exp.get("ok") and exp.get("access_token"):
                        conn = db()
                        conn.execute("UPDATE broker_accounts SET auth_key=?, updated_at=? WHERE lower(username)=lower(?)",
                                     (_encrypt_secret(exp["access_token"]), _now(0), acct["username"]))
                        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                                     (acct["username"], "Broker", "Auto-saved " + str(brow["broker_name"]) + " access token from OAuth callback", _now(0)))
                        conn.commit()
                        conn.close()
                        exchange = {"ok": True, "message": exp.get("message") or "Access token exchanged and saved in Auth Key. Open the panel and turn ON Live Trading."}
                    else:
                        exchange = {"ok": False, "message": exp.get("message") or "Token exchange failed."}
            except Exception as e:
                exchange = {"ok": False, "message": "Token exchange error: %s" % e}
        # Dhan API Key & API Secret login: Dhan redirects the browser back with ?tokenId=...
        # Consume the tokenId using the saved API Key/Secret to generate and save the 24-hour access token.
        # Dhan may return to the Redirect URL registered on the Dhan API key (for example a stale
        # personal URL like /raj) instead of the dynamic /backend/broker/Dhan?state=<username> URL.
        # So try the account in the URL first, then every user who recently started a Dhan login
        # (pending consents) until the matching API Key/Secret consumes the tokenId.
        if vals.get("tokenId") and not (exchange and exchange.get("ok")):
            try:
                conn = db()
                try:
                    candidates = []
                    if acct:
                        b0 = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (acct["username"],)).fetchone()
                        if b0 and _broker_norm(b0["broker_name"]) == "DHAN":
                            candidates.append(acct["username"])
                    for pu in _dhan_pending_candidates():
                        if pu.lower() not in [c.lower() for c in candidates]:
                            candidates.append(pu)
                    last_err = ""
                    if not candidates:
                        last_err = ("Could not identify the panel account for this Dhan login. "
                                    "Open the panel, click Live Trading ON and sign in to Dhan again.")
                    for uname in candidates:
                        brow = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (uname,)).fetchone()
                        if not brow or _broker_norm(brow["broker_name"]) != "DHAN":
                            if not last_err:
                                last_err = ("No Dhan broker credentials are saved for this account. "
                                            "Ask your Admin to save your Dhan Client ID, API Key and API Secret, "
                                            "then try Live Trading again.")
                            continue
                        plain = _broker_row_plain(brow)
                        exp = _brokers.dhan_consume_consent(plain.get("api_key"), plain.get("pwd"), vals.get("tokenId"))
                        if exp.get("ok") and exp.get("access_token"):
                            real_name = plain.get("username") or uname
                            cid = str(exp.get("client_id") or plain.get("userid") or "").strip()
                            _cb_now = ist_now()
                            _cb_day = _cb_now.strftime("%Y-%m-%d")
                            _cb_can = live_trading_window_open(_cb_now)
                            conn.execute("""UPDATE broker_accounts SET auth_key=?, userid=?, connected=?, connected_at=?, updated_at=?
                                            WHERE lower(username)=lower(?)""",
                                         (_encrypt_secret(exp["access_token"]), cid, 1 if _cb_can else 0, _now(0), _now(0), real_name))
                            conn.execute("UPDATE users SET live_trading=?, live_trading_date=? WHERE lower(username)=lower(?)",
                                         (1 if _cb_can else 0, _cb_day if _cb_can else None, real_name))
                            conn.execute("UPDATE panels SET trading_status=? WHERE lower(username)=lower(?)",
                                         ("On" if _cb_can else "Off", real_name))
                            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                                         (real_name, "Broker",
                                          "Dhan login successful (API Key & API Secret) — access token saved" +
                                          (", Live Trading ON for today" if _cb_can else "; trading day is over so Live Trading stays OFF"), _now(0)))
                            conn.commit()
                            _dhan_pending_pop(real_name)
                            exchange = {"ok": True, "dhan": True,
                                        "message": "Dhan login successful — access token generated and saved"
                                                   + ((" for Client ID " + cid) if cid else "") +
                                                   (". Live Trading is ON for today (auto-OFF at %s)." % LIVE_TRADING_AUTO_OFF_LABEL
                                                    if _cb_can else ". Trading day is over — turn Live Trading ON again tomorrow.")}
                            break
                        last_err = exp.get("message") or "Dhan token generation failed."
                    if not (exchange and exchange.get("ok")):
                        exchange = {"ok": False, "message": last_err or "Dhan login could not be completed. Please try again from the panel."}
                finally:
                    conn.close()
            except Exception as e:
                exchange = {"ok": False, "message": "Dhan token exchange error: %s" % e}
        if q("format").lower() == "json":
            return self._send(200, {"Status": not bool(vals.get("error")), "message": "Broker callback received", "params": vals,
                                    "username": path_username or None, "account": acct_info, "redirect_uri": redirect_uri,
                                    "token_exchange": exchange,
                                    "next": "If auto exchange succeeded the access token is saved in Auth Key — turn ON Live Trading. Otherwise paste the access token in Set API Key."})
        # Dhan partner-login callbacks never show the technical OAuth callback page to users:
        # send them straight back into the app; app.js shows a toast (success) or dialog (error).
        if vals.get("tokenId") or (exchange and exchange.get("dhan")):
            if exchange and exchange.get("ok"):
                dest = "/?dhan_login=ok#/"
            else:
                emsg = ((exchange or {}).get("message")
                        or "Dhan login could not be completed. Please try again from the panel.")
                dest = "/?dhan_login=error&msg=" + urllib.parse.quote(str(emsg)[:300]) + "#/"
            return self._send(302, "", "text/html; charset=utf-8", {"Location": dest})
        acct_html = ""
        if path_username:
            if acct:
                acct_html = "<div style='background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;padding:10px 12px;border-radius:10px;margin-bottom:12px'>Account identified from Redirect URL: <b>@%s</b> · %s <span style='opacity:.75'>(%s)</span></div>" % (_html.escape(acct["username"]), _html.escape(acct["name"] or ""), _html.escape(acct["role"] or ""))
            else:
                acct_html = "<div style='background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;padding:10px 12px;border-radius:10px;margin-bottom:12px'>Redirect URL username <b>%s</b> was not found in this panel. Ask the client to copy their exact username URL from 🔑 Set API Key.</div>" % _html.escape(path_username)
        rows = "".join("<tr><td style='padding:8px 12px;color:#64748b;font-weight:700'>%s</td><td style='padding:8px 12px;font-family:Consolas,monospace;word-break:break-all'><b>%s</b></td></tr>" % (_html.escape(k), _html.escape(v)) for k, v in vals.items())
        if not rows:
            rows = "<tr><td style='padding:8px 12px;color:#475569'>No broker token/code was received yet. This personalised Redirect URL is active for this account — open your broker login from the panel, or use this exact URL in the broker developer portal.</td></tr>"
        err = vals.get("error")
        exchange_html = ""
        if exchange:
            if exchange.get("ok"):
                if exchange.get("dhan"):
                    exchange_html = "<div style='background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:10px 12px;border-radius:10px;margin-bottom:12px'><b>Dhan login successful.</b> %s <div style='margin-top:6px'><a href='/#/' style='color:#047857;font-weight:700'>Open the panel →</a> <span style='opacity:.75'>(redirecting automatically…)</span></div></div>" % _html.escape(exchange.get("message") or "")
                else:
                    exchange_html = "<div style='background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:10px 12px;border-radius:10px;margin-bottom:12px'><b>Access token saved.</b> %s Open the panel and turn ON Live Trading.</div>" % _html.escape(exchange.get("message") or "")
            else:
                exchange_html = "<div style='background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;padding:10px 12px;border-radius:10px;margin-bottom:12px'><b>Auto token exchange:</b> %s You can still exchange it manually and paste the access token in Set API Key.</div>" % _html.escape(exchange.get("message") or "")
        status = ("<div style='background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 12px;border-radius:10px;margin-bottom:12px'>Broker returned an error: <b>%s</b> %s</div>" % (_html.escape(err), _html.escape(vals.get("error_description", "")))) if err else ("<div style='background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:10px 12px;border-radius:10px;margin-bottom:12px'>Callback endpoint is active. Broker response parameters are shown below.</div>" if vals else "")
        status = status + exchange_html
        auto_redirect = ""
        if exchange and exchange.get("ok") and exchange.get("dhan"):
            auto_redirect = "<script>setTimeout(function(){ window.location.replace('/#/'); }, 3500);</script>"
        page = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Broker API Callback — Aries India Research</title></head>
<body style="margin:0;font-family:Segoe UI,Arial,sans-serif;background:#f1f5f9;color:#0f172a"><div style="max-width:760px;margin:36px auto;padding:0 16px">
<div style="background:linear-gradient(135deg,#07111f,#0b4a63);color:#fff;border-radius:16px;padding:20px 22px;margin-bottom:14px"><div style="font-size:12px;letter-spacing:1px;color:#7dd3fc;font-weight:800">ARIES INDIA RESEARCH · BROKER API</div><h1 style="margin:6px 0 4px;font-size:22px">Broker OAuth Callback</h1><div style="font-size:12.5px;color:#cbd5e1">Personalised Redirect URL endpoint for broker API applications.</div></div>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:18px 20px;margin-bottom:14px">%s%s
<table style="width:100%%;border-collapse:collapse;font-size:12.5px">%s</table>
<p style="font-size:12.5px;color:#475569;line-height:1.7;margin:14px 0 0">Next steps: if your panel account was identified above and broker credentials were already saved via <b>🔑 Set API Key</b>, the returned <b>request_token / auth_code / authCode / code</b> (or <b>tokenId</b> for Dhan API Key &amp; Secret login) is exchanged automatically for an access token and saved in Auth Key. Otherwise copy the code, exchange it with the broker's token API manually, and paste the access token in <b>🔑 Set API Key → Access Token / Auth Key</b>.</p>
<p style="font-size:12px;color:#64748b;margin:10px 0 0">Redirect URL used: <code style="background:#f1f5f9;padding:2px 6px;border-radius:6px">%s</code></p></div>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:14px 18px;font-size:12px;color:#64748b;line-height:1.7"><b style="color:#0f172a">Need JSON?</b> Add <code>?format=json</code> to this URL. &nbsp;·&nbsp; <a href="/" style="color:#0d9488;font-weight:700">← Back to panel</a></div>
</div>%s</body></html>""" % (status, acct_html, rows, _html.escape(redirect_uri), auto_redirect)
        return self._send(200, page, "text/html; charset=utf-8")

    def api_broker_redirect_url(self, target, user):
        """Aries-style personal broker API Redirect URL. Visible only to Admin / SubAdmin (own clients) / SuperAdmin."""
        if user["role"] not in ("admin", "subadmin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Only Admin / Sub Admin can view broker redirect URLs"})
        target = str(target or "").strip()
        if not target:
            return self._send(200, {"Status": False, "message": "Username is required"})
        conn = db()
        row = conn.execute("SELECT id, username, name, role, subadmin_id FROM users WHERE lower(username)=lower(?)", (target,)).fetchone()
        conn.close()
        if not row:
            return self._send(404, {"Status": False, "message": "Client not found"})
        if user["role"] == "subadmin" and row["id"] != user["id"] and row["subadmin_id"] != user["id"]:
            return self._send(403, {"Status": False, "message": "You can only view redirect URLs of your own clients"})
        host = self.headers.get("Host") or ("localhost:%d" % DEFAULT_PORT)
        proto = (self.headers.get("X-Forwarded-Proto") or "http").split(",")[0].strip() or "http"
        base = proto + "://" + host
        uname = row["username"]
        aries_url = base + "/" + uname
        callback_url = base + "/backend/broker/callback/" + uname
        return self._send(200, {
            "Status": True, "username": uname, "name": row["name"] or uname, "role": row["role"],
            "primary_url": aries_url, "callback_url": callback_url, "urls": [aries_url, callback_url], "base_url": base,
            "visible_to": ["admin", "subadmin", "superadmin"],
            "message": "Copy this personal Redirect URL and paste it into the broker API app's Redirect URL field for @" + uname + ".",
        })

    def api_broker_save(self, body, user):
        role = user["role"]
        target = str(body.get("Username") or body.get("username") or user["username"]).strip() or user["username"]
        if role not in ("admin", "subadmin", "superadmin"):
            if target.lower() != str(user["username"]).lower():
                return self._send(403, {"Status": False, "message": "You can save broker API keys only for your own account."})
        conn = db()
        try:
            target_user = conn.execute(
                "SELECT * FROM users WHERE lower(username)=lower(?)",
                (target,),
            ).fetchone()
            if not target_user:
                return self._send(404, {"Status": False, "message": "Target user not found"})
            target = target_user["username"]
            if role == "subadmin":
                if target_user["username"].lower() != user["username"].lower() and target_user["subadmin_id"] != user["id"]:
                    return self._send(403, {"Status": False, "message": "You can manage broker keys only for your assigned clients"})
        finally:
            conn.close()
        name = _broker_norm(body.get("BrokerName") or body.get("broker_name") or body.get("broker"))
        if not name:
            return self._send(200, {"Status": False, "message": "Please choose a valid broker"})
        defn = _BROKER_BY_NAME[name]
        conn = db()
        try:
            existing_row = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (target,)).fetchone()
            existing = _broker_row_plain(existing_row) if existing_row else None
            same_broker = bool(existing and _broker_norm(existing.get("broker_name")) == name)
            vals = {}
            aliases = {"userid": ("userid", "Userid", "username"),
                       "api_key": ("api_key", "apiKey", "apiKey_", "ApiKey"),
                       "pwd": ("pwd", "Pwd", "Password", "password"),
                       "dob": ("dob", "DOB", "dob_"),
                       "mobileno": ("mobileno", "MOb", "mobile"),
                       "api_password": ("api_password", "APIPassword", "apiPassword"),
                       "auth_key": ("auth_key", "authKey")}
            for k in BROKER_FIELD_KEYS:
                v = ""
                for a in aliases.get(k, (k,)):
                    if body.get(a) not in (None, ""):
                        v = str(body.get(a)).strip()
                        break
                if not v and same_broker and k in existing:
                    v = str(existing.get(k) or "")
                vals[k] = v
            missing = []
            for f in defn["fields"]:
                if f.get("required") and not vals.get(f["key"]):
                    missing.append(f["label"])
            # Groww also accepts a directly pasted daily Access Token without TOTP credentials.
            if name == "GROWW" and vals.get("auth_key") and not (vals.get("api_key") and vals.get("pwd")):
                missing = []
            if name == "GROWW" and not vals.get("auth_key") and not (vals.get("api_key") and vals.get("pwd")):
                missing = ["TOTP Token / API Key and TOTP Secret", "or paste an Access Token in Access Token (optional)"]
            if missing:
                return self._send(200, {"Status": False, "message": "Please enter " + ", ".join(missing)})
            changed = (not same_broker)
            if same_broker:
                for f in defn["fields"]:
                    k = f["key"]
                    if str(existing.get(k) or "") != str(vals.get(k, "")):
                        changed = True
                        break
            # Dhan: a changed API Key / API Secret / Client ID invalidates the saved access token —
            # the user must sign in to Dhan again (Live Trading toggle) to generate a fresh one.
            if name == "DHAN" and changed:
                vals["auth_key"] = ""
            stored = {k: (_encrypt_secret(vals.get(k, "")) if k in _BROKER_ENC_FIELDS else vals.get(k, "")) for k in BROKER_FIELD_KEYS}
            if existing_row:
                conn.execute("""UPDATE broker_accounts SET broker_name=?, userid=?, api_key=?, pwd=?, dob=?, mobileno=?, api_password=?, auth_key=?, connected=?, updated_at=? WHERE username=?""",
                             (name, stored.get("userid", ""), stored.get("api_key", ""), stored.get("pwd", ""), stored.get("dob", ""),
                              stored.get("mobileno", ""), stored.get("api_password", ""), stored.get("auth_key", ""),
                              0 if changed else existing_row["connected"], _now(0), target))
            else:
                conn.execute("""INSERT INTO broker_accounts (username, broker_name, userid, api_key, pwd, dob, mobileno, api_password, auth_key, connected, created_at, updated_at)
                                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                             (target, name, stored.get("userid", ""), stored.get("api_key", ""), stored.get("pwd", ""), stored.get("dob", ""),
                              stored.get("mobileno", ""), stored.get("api_password", ""), stored.get("auth_key", ""), 0, _now(0), _now(0)))
            if changed:
                conn.execute("UPDATE users SET live_trading=0, live_trading_date=NULL WHERE lower(username)=lower(?)", (target,))
                conn.execute("UPDATE panels SET trading_status='Off' WHERE lower(username)=lower(?)", (target,))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (target, user["role"].capitalize(), "Updated broker API key (" + name + ") for @" + target, _now(0)))
            conn.commit()
            row = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (target,)).fetchone()
            return self._send(200, {"Status": True, "message": "Broker key updated successfully.", "broker": _broker_row_public(row)})
        finally:
            conn.close()

    def api_broker_get(self, target, user):
        target = str(target or "").strip()
        conn = db()
        if user["role"] not in ("admin", "superadmin"):
            if user["role"] == "subadmin":
                target_user = conn.execute("SELECT * FROM users WHERE lower(username)=lower(?)", (target,)).fetchone()
                if not target_user or (
                    target.lower() != user["username"].lower()
                    and target_user["subadmin_id"] != user["id"]
                ):
                    conn.close()
                    return self._send(403, {"Status": False, "message": "Not allowed"})
            elif target.lower() != user["username"].lower():
                conn.close()
                return self._send(403, {"Status": False, "message": "Not allowed"})
        row = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (target,)).fetchone()
        conn.close()
        detail = [_broker_row_public(row)] if row else []
        return self._send(200, {"Status": True, "BrokerDetail": detail, "Image": ""})

    def api_dhan_login(self, target, user):
        """Start Dhan API Key & API Secret login (Aries flow: GET /backend/Dhan/{username} -> {Api: login url}).
        Step 1: generate a consent session at auth.dhan.co with the saved API Key + API Secret.
        The browser is then sent to Dhan's secure login page; after 2FA Dhan redirects back with tokenId
        and /backend/broker/callback consumes it to generate and save the 24-hour access token."""
        target = str(target or "").strip()
        if not target:
            return self._send(200, {"Status": False, "error": "Please enter your Dhan username"})
        conn = db()
        try:
            target_user = conn.execute(
                "SELECT id, username, name, role, subadmin_id FROM users WHERE lower(username)=lower(?)",
                (target,),
            ).fetchone()
            if not target_user:
                return self._send(404, {"Status": False, "error": "Client not found"})
            if not live_trading_window_open():
                return self._send(200, {"Status": False, "error": "Trading day is over — Live Trading turns OFF automatically at %s and must be turned ON again tomorrow." % LIVE_TRADING_AUTO_OFF_LABEL})
            if user["role"] not in ("admin", "superadmin"):
                if user["role"] == "subadmin":
                    if target_user["id"] != user["id"] and target_user["subadmin_id"] != user["id"]:
                        return self._send(403, {"Status": False, "error": "Not allowed"})
                elif target_user["username"].lower() != user["username"].lower():
                    return self._send(403, {"Status": False, "error": "Not allowed"})
            row = conn.execute(
                "SELECT * FROM broker_accounts WHERE lower(username)=lower(?)",
                (target_user["username"],),
            ).fetchone()
            if not row or _broker_norm(row["broker_name"]) != "DHAN":
                return self._send(200, {"Status": False, "error": "No Dhan broker credentials saved. Choose Dhan in Set API Key and save Client ID, API Key and API Secret first."})
            plain = _broker_row_plain(row)
            host = self.headers.get("Host") or ("localhost:%d" % DEFAULT_PORT)
            proto = (self.headers.get("X-Forwarded-Proto") or "http").split(",")[0].strip() or "http"
            callback_url = proto + "://" + host + "/backend/broker/Dhan?state=" + urllib.parse.quote(target_user["username"])
            res = _brokers.dhan_generate_consent(plain.get("api_key"), plain.get("pwd"), plain.get("userid"),
                                                 redirect_url=callback_url)
            if not res.get("ok"):
                return self._send(200, {"Status": False, "error": res.get("message") or "Could not start Dhan login"})
            _dhan_pending_set(target_user["username"], res.get("consent_app_id"))
            conn.execute(
                "INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                (user["username"], user["role"].capitalize(), "Started Dhan partner login for @" + target_user["username"], _now(0)),
            )
            conn.commit()
            return self._send(200, {"Status": True, "Api": res["login_url"], "consentAppId": res.get("consent_app_id") or "",
                                    "callbackUrl": callback_url,
                                    "message": "Open the Dhan partner login page to authorise your Dhan account."})
        finally:
            conn.close()

    def api_broker_dhan_credentials(self, target, user):
        """Saved Dhan API Key + API Secret in plain text for authorized Admin / SubAdmin / SuperAdmin
        (same idea as the Aries site where the Dhan credential is visible to authorized staff so
        they can verify / re-enter it while editing a client)."""
        if user["role"] not in ("admin", "subadmin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Not allowed"})
        target = str(target or "").strip()
        if not target:
            return self._send(200, {"Status": False, "message": "Username is required"})
        conn = db()
        try:
            tu = conn.execute("SELECT id, username, subadmin_id FROM users WHERE lower(username)=lower(?)", (target,)).fetchone()
            if not tu:
                return self._send(404, {"Status": False, "message": "Client not found"})
            if user["role"] == "subadmin" and tu["id"] != user["id"] and tu["subadmin_id"] != user["id"]:
                return self._send(403, {"Status": False, "message": "You can only view broker credentials for your own clients"})
            row = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (tu["username"],)).fetchone()
            if not row or _broker_norm(row["broker_name"]) != "DHAN":
                return self._send(200, {"Status": True, "has_dhan": False, "api_key": "", "pwd": "", "userid": ""})
            plain = _broker_row_plain(row)
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["username"], user["role"].capitalize(),
                          "Viewed Dhan API Key & API Secret for @" + tu["username"], _now(0)))
            conn.commit()
            return self._send(200, {"Status": True, "has_dhan": True, "broker_name": "DHAN",
                                    "userid": str(plain.get("userid") or ""),
                                    "api_key": str(plain.get("api_key") or ""),
                                    "pwd": str(plain.get("pwd") or "")})
        finally:
            conn.close()

    def api_trading_status(self, target, user):
        target = str(target or "").strip()
        conn = db()
        try:
            try:
                auto_off_live_trading(conn)
            except Exception:
                pass
            u = conn.execute("SELECT * FROM users WHERE lower(username)=lower(?)", (target,)).fetchone()
            if not u:
                return self._send(404, {"Status": False, "message": "User not found"})
            if user["role"] not in ("admin", "superadmin"):
                if user["role"] == "subadmin":
                    if u["username"].lower() != user["username"].lower() and u["subadmin_id"] != user["id"]:
                        return self._send(403, {"Status": False, "message": "Not allowed"})
                elif target.lower() != user["username"].lower():
                    return self._send(403, {"Status": False, "message": "Not allowed"})
            row = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (target,)).fetchone()
            live_active = _live_trading_active(u)
            connected = bool(row and row["connected"]) and live_active
            bname = _broker_norm((row["broker_name"] if row else "") or "") or ((row["broker_name"] if row else "") or "")
            return self._send(200, {"Status": connected, "connected": connected, "Brokername": bname,
                                    "broker_label": _BROKER_BY_NAME.get(bname, {}).get("label", bname),
                                    "has_broker": bool(row), "account_type": u["account_type"] or "live",
                                    "live_trading": live_active, "live_trading_date": _live_trading_today() if live_active else "",
                                    "daily_auto_off": LIVE_TRADING_AUTO_OFF_LABEL,
                                    "trading_window_open": live_trading_window_open()})
        finally:
            conn.close()

    def api_connect_broker(self, body, user):
        target = user["username"]
        enable = body.get("enable")
        if enable is None:
            enable = bool(body.get("action") == "connect")
        conn = db()
        try:
            try:
                auto_off_live_trading(conn)
            except Exception:
                pass
            u = conn.execute("SELECT * FROM users WHERE username=?", (target,)).fetchone()
            row = conn.execute("SELECT * FROM broker_accounts WHERE username=?", (target,)).fetchone()
            if enable:
                if (u["account_type"] or "live") == "demo":
                    return self._send(200, {"Status": False, "status": False, "message": "You are using a demo account. You Can't enable Live Trading.", "account_type": "demo"})
                if not live_trading_window_open():
                    return self._send(200, {"Status": False, "status": False, "market_closed": True,
                                            "message": "Trading day is over — Live Trading turns OFF automatically at %s and must be turned ON again tomorrow." % LIVE_TRADING_AUTO_OFF_LABEL})
                if not row:
                    message = "No broker API key saved yet. Click 🔑 Set API Key in the top bar to add your broker / demat credentials."
                    return self._send(200, {"Status": False, "status": False, "message": message, "need_broker": True})
                raw_bname = str(row["broker_name"] or "").upper()
                bname = _broker_norm(raw_bname) or raw_bname
                label = _BROKER_BY_NAME.get(bname, {}).get("label", bname)
                plain = _broker_row_plain(row)
                if bname == "DHAN" and not str(plain.get("auth_key") or "").strip():
                    return self._send(200, {"Status": False, "status": False, "need_dhan_login": True,
                                            "message": "Dhan login required — switch Live Trading ON and sign in with Dhan using your API Key & API Secret to generate a fresh access token."})
                has_adapter = bname in getattr(_brokers, "_ADAPTERS", {})
                strict = bname in getattr(_brokers, "STRICT_VERIFY", set())
                verified, vmsg = False, ""
                if has_adapter:
                    try:
                        res = _brokers.positions(bname, plain)
                        verified = bool(res.get("ok"))
                        vmsg = res.get("message") or ""
                        if not verified and isinstance(res.get("data"), dict):
                            vmsg = (res["data"].get("message") or res["data"].get("emsg") or res["data"].get("error")
                                    or res["data"].get("errorMessage") or vmsg)
                    except Exception as e:
                        verified, vmsg = False, str(e)
                clean_vmsg = str(vmsg or "").strip()
                if not verified and strict:
                    if bname == "DHAN" and (
                        "DH-901" in clean_vmsg
                        or "Invalid_Authentication" in clean_vmsg
                        or "invalid or expired" in clean_vmsg.lower()
                    ):
                        clean_vmsg = (
                            "Dhan rejected the saved credentials or the access token has expired (DH-901). "
                            "Turn Live Trading OFF and ON again, then sign in with Dhan using your "
                            "API Key & API Secret to generate a fresh 24-hour access token."
                        )
                    return self._send(200, {"Status": False, "status": False,
                                            "message": "Could not verify %s credentials with the broker — Live Trading not enabled. %s" % (
                                                label,
                                                (clean_vmsg or "Check your API key / token / network connection")[:260],
                                            )})
                mode_note = ""
                if verified:
                    mode_note = label + " connected — Live Trading ON"
                elif not has_adapter:
                    mode_note = label + " connected — credentials saved; orders use paper execution until a live adapter is enabled"
                else:
                    mode_note = (label + " connected — Live Trading ON; broker verification was not confirmed (%s). Orders will retry live and fall back to paper if rejected." % (
                        (clean_vmsg or "no response")[:160]))
                conn.execute("UPDATE broker_accounts SET connected=1, connected_at=?, updated_at=? WHERE username=?", (_now(0), _now(0), target))
                conn.execute("UPDATE users SET live_trading=1, live_trading_date=? WHERE username=?", (_live_trading_today(), target))
                conn.execute("UPDATE panels SET trading_status='On' WHERE username=?", (target,))
                conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                             (u["name"] or target, user["role"].capitalize(), "Live Trading ON — connected " + label, _now(0)))
                conn.commit()
                return self._send(200, {"Status": True, "status": True, "connected": True, "Brokername": bname,
                                        "broker_label": label, "verified": bool(verified),
                                        "adapter": _BROKER_BY_NAME.get(bname, {}).get("adapter", "paper"),
                                        "message": mode_note})
            if row:
                conn.execute("UPDATE broker_accounts SET connected=0, updated_at=? WHERE username=?", (_now(0), target))
            conn.execute("UPDATE users SET live_trading=0, live_trading_date=NULL WHERE username=?", (target,))
            conn.execute("UPDATE panels SET trading_status='Off' WHERE username=?", (target,))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (u["name"] or target, user["role"].capitalize(), "Live Trading OFF — broker disconnected", _now(0)))
            conn.commit()
            return self._send(200, {"Status": True, "status": True, "connected": False, "Brokername": row["broker_name"] if row else "",
                                    "message": "Live Trading OFF — broker disconnected"})
        finally:
            conn.close()

    def api_admin_broker(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = conn.execute("""SELECT b.*, u.name AS full_name, u.role AS user_role, u.account_type AS account_type
                               FROM broker_accounts b LEFT JOIN users u ON u.username = b.username ORDER BY b.updated_at DESC, b.id DESC""").fetchall()
        conn.close()
        items = []
        for r in rows:
            defn = _BROKER_BY_NAME.get(_broker_norm(r["broker_name"]) or r["broker_name"] or "", {})
            pr = _broker_row_plain(r)
            items.append({"username": r["username"], "name": r["full_name"] or r["username"], "role": r["user_role"] or "user",
                          "broker_name": r["broker_name"], "broker_label": defn.get("label") or r["broker_name"],
                          "userid": pr.get("userid") or "", "api_key_masked": _mask_secret(pr.get("api_key") or ""),
                          "has_secret": bool(any(pr.get(f["key"]) for f in defn.get("fields", []) if f.get("secret"))), "connected": bool(r["connected"]),
                          "connected_at": r["connected_at"] or "", "updated_at": r["updated_at"] or "",
                          "account_type": r["account_type"] or "live"})
        summary = {"accounts": len(items), "connected": sum(1 for x in items if x["connected"]),
                   "brokers": len({x["broker_name"] for x in items if x["broker_name"]})}
        return self._send(200, {"Status": True, "Data": items, "summary": summary})

    def api_admin_broker_info(self, broker_name, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        raw = urllib.parse.unquote(str(broker_name or ""))
        d = _BROKER_BY_NAME.get(_broker_norm(raw) or raw.upper(), {})
        steps = _broker_info_steps(raw)
        data = {"BrokerName": d.get("name", raw), "label": d.get("label", raw), "docs": d.get("docs", ""), "steps": steps,
                "adapter": d.get("adapter", "paper")}
        if _bds is not None:
            try:
                g = _bds.guide_payload(raw)
                data.update({k: v for k, v in g.items() if k not in ("steps",)})
                data["steps"] = g.get("steps") or steps
            except Exception:
                pass
        if not data.get("pdf_url"):
            data["pdf_url"] = "/backend/broker-guide/%s.pdf" % data["BrokerName"]
        data["guide_url"] = "/backend/broker-guide/%s" % data["BrokerName"]
        for i, st in enumerate(data["steps"][:12], 1):
            data["Step%dText" % i] = st["title"] + " — " + st["text"]
        return self._send(200, {"Status": True, "Data": data, "BrokerName": data["label"]})

    # ========================================================================
    # Admin-sent trades (Admin Signal): send trade -> Trading-ON clients execute
    # ========================================================================
    def _admin_trade_row_public(self, conn, t, detail=False):
        d = row_dict(t)
        recs = conn.execute("SELECT * FROM admin_trade_recipients WHERE admin_trade_id=? ORDER BY CASE status WHEN 'SKIPPED' THEN 1 ELSE 0 END, id", (t["id"],)).fetchall()
        rnd = random.Random()
        executed = closed = skipped = 0
        realized = 0.0
        open_pnl = 0.0
        live_prices = []
        out_recs = []
        for r in recs:
            rd = row_dict(r)
            st = rd.get("status") or ""
            if st in ("EXECUTED", "CLOSED"):
                executed += 1
            if st == "CLOSED":
                closed += 1
                realized += float(rd.get("pnl") or 0)
            if st == "SKIPPED":
                skipped += 1
            if rd.get("position_id"):
                pos = conn.execute("SELECT * FROM positions WHERE id=?", (rd["position_id"],)).fetchone()
                if pos is not None:
                    try:
                        pp = self._pos_public(pos, rnd)
                        rd["position_status"] = pp.get("status")
                        rd["live_price"] = pp.get("live_price")
                        rd["live_pnl"] = pp.get("live_pnl")
                        rd["position_exit_price"] = pp.get("exit_price")
                        rd["position_pnl"] = pp.get("pnl")
                        rd["exit_time"] = pp.get("exit_time")
                        if pp.get("status") == "OPEN":
                            open_pnl += float(pp.get("live_pnl") or 0)
                            lp = float(pp.get("live_price") or 0)
                            if lp > 0:
                                live_prices.append(lp)
                    except Exception:
                        pass
            out_recs.append(rd)
        d["executed_count"] = executed
        d["closed_count"] = closed
        d["open_count"] = executed - closed
        d["skipped_count"] = skipped
        d["realized_pnl"] = round(realized, 2)
        d["open_pnl"] = round(open_pnl, 2)
        d["total_pnl"] = round(realized + open_pnl, 2)
        d["live_price"] = round(sum(live_prices) / len(live_prices), 2) if live_prices else None
        if detail:
            d["recipients"] = out_recs
        return d

    def api_admin_trades_list(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        _admin_trade_sync(conn)
        try:
            auto_off_live_trading(conn)
        except Exception:
            pass
        rows = conn.execute("SELECT * FROM admin_trades ORDER BY id DESC LIMIT 200").fetchall()
        items = [self._admin_trade_row_public(conn, r) for r in rows]
        panels = {p["username"]: p for p in conn.execute("SELECT * FROM panels").fetchall()}
        plans = {p["id"]: p["name"] for p in conn.execute("SELECT * FROM plans").fetchall()}
        open_by_user = {r["username"]: r["n"] for r in conn.execute("SELECT username, COUNT(*) AS n FROM positions WHERE status='OPEN' GROUP BY username").fetchall()}
        clients = []
        for u in conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall():
            p = panels.get(u["username"])
            live_on = _live_trading_active(u)
            t_on = bool(p and str(p["trading_status"] or "Off") == "On" and live_on)
            sub_ok = subscription_active(u)
            try:
                limit = int(p["running_trade_limit"] or 0) if p else 0
            except Exception:
                limit = 0
            open_n = int(open_by_user.get(u["username"], 0))
            if not p:
                hint = "No panel"
            elif not live_on:
                hint = "Live Trading OFF — daily toggle not ON"
            elif not t_on:
                hint = "Trading OFF"
            elif not sub_ok:
                hint = "Subscription expired"
            elif limit > 0 and open_n >= limit:
                hint = "Running trade limit reached"
            else:
                hint = ""
            clients.append({"username": u["username"], "name": u["name"] or u["username"], "plan": plans.get(u["plan_id"], "-"),
                            "account_type": u["account_type"] or "live", "trading_on": t_on, "live_trading": live_on,
                            "admin_signal": bool(p and str(p["admin_status"] or "On") == "On"),
                            "subscription_active": sub_ok, "open_positions": open_n, "running_limit": limit,
                            "lot": _client_lot(conn, u["username"]),
                            "eligible": hint == "", "hint": hint})
        summary = {"sent": len(items), "open_trades": sum(1 for x in items if x["status"] == "OPEN"),
                   "executed": sum(x["executed_count"] for x in items), "skipped": sum(x["skipped_count"] for x in items),
                   "open_positions": sum(x["open_count"] for x in items), "total_pnl": round(sum(x["total_pnl"] for x in items), 2),
                   "eligible_clients": sum(1 for c in clients if c["eligible"]), "clients": len(clients)}
        conn.close()
        symbols = [{"name": k, "label": v.get("label", k), "lot": v.get("lot", 1), "step": v.get("step", 50), "type": v.get("type", "")} for k, v in OC_SYMBOLS.items()]
        return self._send(200, {"Status": True, "Data": items, "summary": summary, "clients": clients, "symbols": symbols})

    def api_admin_trade_detail(self, tid, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        try:
            tid = int(float(tid))
        except Exception:
            tid = 0
        conn = db()
        _admin_trade_sync(conn)
        row = conn.execute("SELECT * FROM admin_trades WHERE id=?", (tid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Admin trade not found"})
        d = self._admin_trade_row_public(conn, row, detail=True)
        conn.close()
        return self._send(200, {"Status": True, "Data": d})

    def api_admin_trade_send(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        sym = str(body.get("symbol") or "").strip().upper()
        if sym not in OC_SYMBOLS:
            return self._send(200, {"Status": False, "message": "Choose a supported underlying: " + ", ".join(OC_SYMBOLS.keys())})
        meta = OC_SYMBOLS[sym]
        instrument = str(body.get("instrument") or "OPTION").strip().upper()
        if instrument in ("CASH", "INDEX"):
            instrument = "INDEX"
        if instrument not in ("OPTION", "FUTURE", "INDEX"):
            return self._send(200, {"Status": False, "message": "Instrument must be OPTION, FUTURE or INDEX"})
        side = str(body.get("side") or "").strip().upper()
        if side not in ("BUY", "SELL"):
            return self._send(200, {"Status": False, "message": "Side must be BUY or SELL"})
        try:
            lots = float(body.get("lots") or 1)
        except Exception:
            lots = 1.0
        if lots < 1 or lots > 100:
            return self._send(200, {"Status": False, "message": "Lots must be between 1 and 100"})
        try:
            target = max(0.0, float(body.get("target") or 0))
            sl = max(0.0, float(body.get("sl") or 0))
        except Exception:
            target, sl = 0.0, 0.0
        try:
            manual_px = float(body.get("entry_price") or 0)
        except Exception:
            manual_px = 0.0
        note = str(body.get("note") or "").strip()[:240]
        now = ist_now()
        now_str = now.strftime("%Y-%m-%d %H:%M:%S")
        option_type = ""
        strike = 0.0
        expiry = ""
        contract = ""
        spot = 0.0
        exchange = "NFO"
        lot_size = float(meta.get("lot") or 1)
        if instrument == "OPTION":
            option_type = str(body.get("option_type") or "").strip().upper()
            if option_type not in ("CE", "PE"):
                return self._send(200, {"Status": False, "message": "Choose CE or PE for an option trade"})
            try:
                strike = float(body.get("strike") or 0)
            except Exception:
                strike = 0.0
            if strike <= 0:
                return self._send(200, {"Status": False, "message": "Strike price is required for an option trade"})
            expiry_in = str(body.get("expiry") or "").strip() or None
            payload = _oc_chain(sym, expiry_in)
            row = _oc_find_strike(payload, strike)
            if not row:
                return self._send(200, {"Status": False, "message": "Strike %g is not in the current %s option chain - refresh the chain and pick a listed strike" % (strike, sym)})
            expiry = str(payload.get("expiry") or expiry_in or "")
            try:
                lot_size = float(payload.get("lot_size") or lot_size or 1)
            except Exception:
                pass
            leg = row.get("ce" if option_type == "CE" else "pe") or {}
            try:
                ltp = float(leg.get("ltp") or 0)
            except Exception:
                ltp = 0.0
            entry_price = manual_px if manual_px > 0 else ltp
            if entry_price <= 0:
                return self._send(200, {"Status": False, "message": "No tradable premium for this strike (LTP is 0) - pick another strike or enter an entry price"})
            try:
                spot = float(payload.get("spot") or payload.get("underlying") or 0)
            except Exception:
                spot = 0.0
            contract = _contract_with_expiry(sym, expiry, option_type, strike)
            exchange = "BFO" if sym == "SENSEX" else "NFO"
        else:
            try:
                spot, _live = _engine_spot(sym)
            except Exception:
                spot = 0.0
            entry_price = manual_px if manual_px > 0 else float(spot or 0)
            if entry_price <= 0:
                return self._send(200, {"Status": False, "message": "Enter an entry price greater than 0"})
            if instrument == "INDEX":
                contract = sym
                exchange = "BSE" if sym == "SENSEX" else "NSE"
            else:
                contract = "%s FUT" % sym
                exchange = "BFO" if sym == "SENSEX" else "NFO"
        try:
            ls_override = float(body.get("lot_size") or 0)
            if ls_override > 0:
                lot_size = ls_override
        except Exception:
            pass
        if lot_size <= 0:
            lot_size = 1.0
        wanted = body.get("usernames")
        wanted_set = None
        if isinstance(wanted, str):
            wanted_set = {x.strip().lower().lstrip("@") for x in wanted.split(",") if x.strip()}
        elif isinstance(wanted, (list, tuple)):
            wanted_set = {str(x).strip().lower().lstrip("@") for x in wanted if str(x).strip()}
        if wanted_set is not None and not wanted_set:
            wanted_set = None
        conn = db()
        try:
            auto_off_live_trading(conn)
        except Exception:
            pass
        users = conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall()
        if wanted_set is not None:
            targets = [u for u in users if u["username"].lower() in wanted_set]
            if not targets:
                conn.close()
                return self._send(200, {"Status": False, "message": "None of the selected clients exist"})
        else:
            targets = users
        if not targets:
            conn.close()
            return self._send(200, {"Status": False, "message": "No clients exist yet - add a client first from the Clients page"})
        panels = {p["username"]: p for p in conn.execute("SELECT * FROM panels").fetchall()}
        qty = float(lots) * float(lot_size)
        entry_r = round(float(entry_price), 2)
        cur = conn.execute("""INSERT INTO admin_trades (symbol, exchange, instrument, option_type, strike, expiry, contract, side, lots, lot_size, qty,
                                                        entry_price, target, sl, note, strategy_name, status, created_by, created_at)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (sym, exchange, instrument, option_type, strike, expiry, contract, side, lots, lot_size, qty,
                            entry_r, target, sl, note, "Admin Signal", "OPEN", user["username"], now_str))
        aid = cur.lastrowid
        executed = 0
        skipped = 0
        skip_reasons = {}
        live_routing = get_setting("engine_live_exec", "0") == "1"
        seg_tag = ("BSE_Option" if sym in ("SENSEX", "BANKEX") else "NSE_Option") if instrument == "OPTION" else (("NSE_Future" if sym != "SENSEX" else "BSE_Future") if instrument == "FUTURE" else "Cash")

        def _skip(uname, reason):
            nonlocal skipped
            conn.execute("INSERT INTO admin_trade_recipients (admin_trade_id, username, status, skip_reason, created_at) VALUES (?,?,?,?,?)",
                         (aid, uname, "SKIPPED", reason, now_str))
            skipped += 1
            skip_reasons[reason] = skip_reasons.get(reason, 0) + 1

        for u in targets:
            uname = u["username"]
            p = panels.get(uname)
            if not p:
                _skip(uname, "No panel")
                continue
            if not _live_trading_active(u, now):
                _skip(uname, "Live Trading OFF")
                continue
            if str(p["trading_status"] or "Off") != "On":
                _skip(uname, "Trading OFF")
                continue
            if not subscription_active(u):
                _skip(uname, "Subscription expired")
                continue
            try:
                limit = int(p["running_trade_limit"] or 0)
            except Exception:
                limit = 0
            open_n = conn.execute("SELECT COUNT(*) AS n FROM positions WHERE username=? AND status='OPEN'", (uname,)).fetchone()["n"]
            if limit > 0 and open_n >= limit:
                _skip(uname, "Running trade limit reached")
                continue
            try:
                brow = conn.execute("SELECT * FROM broker_accounts WHERE username=?", (uname,)).fetchone()
                want_live = bool(live_routing and _live_trading_active(u, now) and (u["account_type"] or "live") != "demo" and brow and brow["connected"])
                client_lot = _client_lot(conn, uname)
                u_lots = float(lots) * float(client_lot)
                u_qty = u_lots * float(lot_size)
                notes = {"admin_trade_id": aid, "admin": True, "sent_by": user["username"], "note": note, "instrument": instrument,
                         "underlying": sym, "strike": strike, "option_type": option_type, "expiry": expiry, "segment": seg_tag,
                         "entry_spot": round(float(spot or 0), 2), "lots": u_lots, "lot_size": lot_size, "contract": contract}
                if instrument == "OPTION":
                    notes["entry_prem"] = entry_r
                cur2 = conn.execute("""INSERT INTO positions (username, script_id, strategy_family, strategy_name, symbol, exchange, trade_type, qty, entry_price,
                                       entry_time, exit_time_plan, target, sl, status, execution_mode, group_name, notes, last_price, last_pnl, created_at, updated_at)
                                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                                    (uname, None, "Admin Signal", "Admin Signal", sym, exchange, side, u_qty, entry_r, now_str, "",
                                     target, sl, "OPEN", "Live Trade" if want_live else "Mock Trade", "Admin Signal",
                                     json.dumps(notes), entry_r, 0, now_str, now_str))
                pid = cur2.lastrowid
                res = _engine_execute_order(conn, uname, sym, exchange, side, u_qty, entry_r, want_live, now_str, position_id=pid,
                                            strategy_name="Admin Signal", token="", trading_symbol=contract,
                                            underlying=sym, instrument=instrument, expiry=expiry, strike=strike, option_type=option_type)
                notes.update({"entry_order": res.get("order_id"), "entry_mode": res.get("mode"), "entry_msg": res.get("message"),
                              "entry_token": str(res.get("security_id") or "")})
                conn.execute("UPDATE positions SET broker_order_id=?, broker_name=?, notes=? WHERE id=?",
                             (res.get("order_id") or "", res.get("broker_name") or "", json.dumps(notes), pid))
                conn.execute("""INSERT INTO admin_trade_recipients (admin_trade_id, username, status, position_id, order_id, broker_name, mode, qty, entry_price, created_at)
                                VALUES (?,?,?,?,?,?,?,?,?,?)""",
                             (aid, uname, "EXECUTED", pid, res.get("order_id") or "", res.get("broker_name") or "",
                              res.get("mode") or ("LIVE" if want_live else "PAPER"), u_qty, entry_r, now_str))
                executed += 1
            except Exception as e:
                _skip(uname, "Execution error: " + str(e)[:80])
        conn.execute("UPDATE panels SET running_trade = (SELECT COUNT(*) FROM positions p WHERE p.username = panels.username AND p.status='OPEN')")
        if executed == 0:
            conn.execute("UPDATE admin_trades SET status='SKIPPED', exit_reason='NO_TRADING_ON_USERS', closed_at=?, closed_by='System' WHERE id=?", (now_str, aid))
        reason_txt = ", ".join("%s: %d" % (k, v) for k, v in skip_reasons.items())
        msg = "Admin trade #%d sent: %s %g lot(s) %s @ %.2f - %d client(s) executed, %d skipped%s" % (
            aid, side, lots, contract or sym, entry_r, executed, skipped, (" (" + reason_txt + ")") if reason_txt else "")
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), msg[:400], now_str))
        conn.commit()
        row = conn.execute("SELECT * FROM admin_trades WHERE id=?", (aid,)).fetchone()
        d = self._admin_trade_row_public(conn, row, detail=True)
        conn.close()
        bump_panel_version()
        return self._send(200, {"Status": True, "message": msg, "id": aid, "Data": d,
                                "summary": {"executed": executed, "skipped": skipped, "skip_breakdown": skip_reasons, "total": len(targets)}})

    def api_admin_trade_close(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        try:
            tid = int(float(body.get("id") or 0))
        except Exception:
            tid = 0
        if tid <= 0:
            return self._send(200, {"Status": False, "message": "Trade id is required"})
        try:
            override = float(body.get("price") or 0)
        except Exception:
            override = 0.0
        conn = db()
        _admin_trade_sync(conn)
        t = conn.execute("SELECT * FROM admin_trades WHERE id=?", (tid,)).fetchone()
        if not t:
            conn.close()
            return self._send(404, {"Status": False, "message": "Admin trade not found"})
        if t["status"] == "SKIPPED":
            conn.close()
            return self._send(200, {"Status": False, "message": "No client received this trade (no Trading-ON clients) - nothing to square off"})
        if t["status"] != "OPEN":
            ag = conn.execute("SELECT COUNT(*) AS n, COALESCE(SUM(pnl),0) AS s FROM admin_trade_recipients WHERE admin_trade_id=? AND status='CLOSED'", (tid,)).fetchone()
            d = self._admin_trade_row_public(conn, t, detail=True)
            conn.close()
            return self._send(200, {"Status": True, "already": True, "closed": 0, "pnl": round(float(ag["s"] or 0), 2), "Data": d,
                                    "message": "Trade #%d is already closed - results synced (realised P&L Rs %.2f)" % (tid, float(ag["s"] or 0))})
        now = ist_now()
        now_str = now.strftime("%Y-%m-%d %H:%M:%S")
        recs = conn.execute("""SELECT r.id AS rid, r.position_id FROM admin_trade_recipients r JOIN positions p ON p.id = r.position_id
                               WHERE r.admin_trade_id=? AND r.status='EXECUTED' AND p.status='OPEN' ORDER BY r.id""", (tid,)).fetchall()
        closed_n = 0
        total_pnl = 0.0
        for r in recs:
            pos = conn.execute("SELECT * FROM positions WHERE id=?", (r["position_id"],)).fetchone()
            if not pos:
                continue
            try:
                notes = json.loads(pos["notes"] or "{}")
            except Exception:
                notes = {}
            if override > 0:
                exit_px = round(override, 2)
            elif pos["strategy_family"] == "Admin Signal" and str(notes.get("instrument") or "").upper() == "OPTION":
                exit_px = round(float(_manual_option_ltp(notes, pos["entry_price"])), 2)
            elif pos["strategy_family"] == "Admin Signal":
                try:
                    sp, _lv = _engine_spot(pos["symbol"])
                except Exception:
                    sp = 0.0
                exit_px = round(float(sp if sp and sp > 0 else pos["entry_price"]), 2)
            else:
                exit_px = round(float(pos["entry_price"] or 0), 2)
            res = _engine_close_position(conn, pos, exit_px, "ADMIN_EXIT", by=user["name"] or user["username"], now=now)
            conn.execute("UPDATE admin_trade_recipients SET status='CLOSED', exit_price=?, pnl=?, exit_reason='ADMIN_EXIT', closed_at=? WHERE id=?",
                         (res["exit_price"], res["pnl"], now_str, r["rid"]))
            total_pnl += float(res["pnl"] or 0)
            closed_n += 1
        left = conn.execute("""SELECT COUNT(*) AS n FROM admin_trade_recipients r JOIN positions p ON p.id = r.position_id
                               WHERE r.admin_trade_id=? AND r.status='EXECUTED' AND p.status='OPEN'""", (tid,)).fetchone()["n"]
        if left == 0:
            agg = conn.execute("SELECT AVG(exit_price) AS ax FROM admin_trade_recipients WHERE admin_trade_id=? AND status='CLOSED'", (tid,)).fetchone()
            rs = [x["exit_reason"] for x in conn.execute("SELECT DISTINCT exit_reason FROM admin_trade_recipients WHERE admin_trade_id=? AND status='CLOSED' AND exit_reason IS NOT NULL", (tid,)).fetchall()]
            final_reason = rs[0] if len(rs) == 1 else ("MIXED" if rs else "ADMIN_EXIT")
            conn.execute("UPDATE admin_trades SET status='CLOSED', exit_reason=?, close_price=?, closed_by=?, closed_at=? WHERE id=?",
                         (final_reason, round(float(agg["ax"] or 0), 2), user["username"], now_str, tid))
        conn.execute("UPDATE panels SET running_trade = (SELECT COUNT(*) FROM positions p WHERE p.username = panels.username AND p.status='OPEN')")
        agg = conn.execute("SELECT COUNT(*) AS n, COALESCE(SUM(pnl),0) AS s FROM admin_trade_recipients WHERE admin_trade_id=? AND status='CLOSED'", (tid,)).fetchone()
        total_now = round(float(agg["s"] or 0), 2)
        msg = "Admin trade #%d squared off: %d position(s) closed now, realised P&L Rs %.2f (total for trade: Rs %.2f)" % (tid, closed_n, total_pnl, total_now)
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), msg, now_str))
        conn.commit()
        row = conn.execute("SELECT * FROM admin_trades WHERE id=?", (tid,)).fetchone()
        d = self._admin_trade_row_public(conn, row, detail=True)
        conn.close()
        bump_panel_version()
        return self._send(200, {"Status": True, "message": msg, "closed": closed_n, "pnl": round(total_pnl, 2), "Data": d})

    def api_user_admin_trades(self, user):
        if user["role"] != "user":
            return self._send(403, {"Status": False, "message": "Client access only"})
        uname = user["username"]
        conn = db()
        _admin_trade_sync(conn)
        try:
            auto_off_live_trading(conn)
        except Exception:
            pass
        p = conn.execute("SELECT * FROM panels WHERE username=?", (uname,)).fetchone()
        u_cur = conn.execute("SELECT * FROM users WHERE username=?", (uname,)).fetchone()
        live_active = _live_trading_active(u_cur)
        trading_on = bool(p and str(p["trading_status"] or "Off") == "On" and live_active)
        trading_status = "On" if trading_on else "Off"
        recs = conn.execute("""SELECT r.id, r.admin_trade_id, r.username, r.status, r.skip_reason, r.position_id, r.order_id, r.broker_name, r.mode,
                                      r.qty, r.entry_price, r.exit_price, r.pnl, r.created_at, r.closed_at, r.exit_reason,
                                      t.symbol, t.exchange, t.instrument, t.option_type, t.strike, t.expiry, t.contract, t.side,
                                      t.lots, t.lot_size, t.target, t.sl, t.note, t.created_by, t.created_at AS trade_created_at,
                                      t.status AS trade_status, t.exit_reason AS trade_exit_reason, t.closed_at AS trade_closed_at
                               FROM admin_trade_recipients r JOIN admin_trades t ON t.id = r.admin_trade_id
                               WHERE r.username=? AND r.status IN ('EXECUTED','CLOSED')
                               ORDER BY r.id DESC LIMIT 200""", (uname,)).fetchall()
        rnd = random.Random()
        items = []
        open_n = closed_n = 0
        open_pnl = 0.0
        realized = 0.0
        for r in recs:
            d = row_dict(r)
            if d.get("position_id"):
                pos = conn.execute("SELECT * FROM positions WHERE id=?", (d["position_id"],)).fetchone()
                if pos is not None:
                    try:
                        pp = self._pos_public(pos, rnd)
                        d["live_price"] = pp.get("live_price")
                        d["live_pnl"] = pp.get("live_pnl")
                        d["position_status"] = pp.get("status")
                        d["position_exit_price"] = pp.get("exit_price")
                        d["position_exit_time"] = pp.get("exit_time")
                    except Exception:
                        pass
            if d.get("status") == "CLOSED":
                closed_n += 1
                realized += float(d.get("pnl") or 0)
            else:
                open_n += 1
                open_pnl += float(d.get("live_pnl") or 0)
            items.append(d)
        conn.close()
        return self._send(200, {"Status": True, "Data": items, "trading_status": trading_status, "trading_on": trading_on,
                                "live_trading": live_active, "daily_auto_off": LIVE_TRADING_AUTO_OFF_LABEL,
                                "summary": {"open_count": open_n, "closed_count": closed_n, "open_pnl": round(open_pnl, 2),
                                            "realized_pnl": round(realized, 2), "total_pnl": round(open_pnl + realized, 2)}})

    # ========================================================================
    # Broker Advice (stock analyst consensus feed)
    # ========================================================================
    def api_broker_advice_cards(self, query, user):
        search = str((query.get("search") or [""])[0] or "").strip().lower()
        force = str((query.get("refresh") or [""])[0] or "").strip().lower() in ("1", "true", "yes")
        try:
            meta = _get_broker_advice_payload(force=force)
        except Exception as exc:
            return self._send(502, {"Status": False, "status": False,
                                    "message": "Unable to load Broker Advice data: %s" % str(exc)[:200],
                                    "data": [], "counts": {"ALL": 0, "BUY": 0, "HOLD": 0, "SELL": 0}})
        items = list(meta["payload"].get("data") or [])
        if search:
            items = [
                item for item in items
                if search in str(item.get("symbol") or "").lower()
                or search in str(item.get("company_name") or "").replace("-", " ").lower()
            ]
        counts = _broker_advice_counts(items)
        return self._send(200, {
            "Status": True,
            "status": True,
            "data": items,
            "counts": counts,
            "totalItems": len(items),
            "totalPages": 1,
            "fetched_at": meta["fetched_at"],
            "data_updated_at": meta["data_updated_at"],
            "last_checked_at": meta["last_checked_at"],
            "revision": meta["revision"],
            "changed": bool(meta.get("changed")),
            "poll_seconds": BROKER_ADVICE_POLL_SECONDS,
            "stale": bool(meta["stale"]),
            "warning": meta["warning"],
            "source": meta["source"],
        })

    def api_broker_advice_status(self, user):
        try:
            meta = _get_broker_advice_payload(force=False)
        except Exception as exc:
            return self._send(200, {"Status": False, "status": False,
                                    "message": "Broker Advice status unavailable: %s" % str(exc)[:180],
                                    "revision": 0})
        return self._send(200, {
            "Status": True,
            "status": True,
            "revision": meta["revision"],
            "data_updated_at": meta["data_updated_at"],
            "last_checked_at": meta["last_checked_at"],
            "fetched_at": meta["fetched_at"],
            "stale": bool(meta["stale"]),
            "warning": meta["warning"],
            "totalItems": int((meta["payload"].get("totalItems") or len(meta["payload"].get("data") or []))),
            "poll_seconds": BROKER_ADVICE_POLL_SECONDS,
        })

    # ========================================================================
    # Engine worker, positions, orders, broker live positions
    # ========================================================================
    def api_engine_status(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        today = ist_now().strftime("%Y-%m-%d")
        conn = db()
        active_scripts = conn.execute("SELECT COUNT(*) AS n FROM client_scripts cs JOIN scripts s ON s.id=cs.script_id JOIN users u ON u.id=cs.user_id WHERE cs.active=1 AND u.role='user' AND (s.trading=1 OR s.task_status='Running')").fetchone()["n"]
        open_pos = conn.execute("SELECT COUNT(*) AS n FROM positions WHERE status='OPEN'").fetchone()["n"]
        closed_today = conn.execute("SELECT COUNT(*) AS n FROM positions WHERE status='CLOSED' AND substr(exit_time,1,10)=?", (today,)).fetchone()["n"]
        orders_today = conn.execute("SELECT COUNT(*) AS n FROM orders WHERE substr(created_at,1,10)=?", (today,)).fetchone()["n"]
        live_orders = conn.execute("SELECT COUNT(*) AS n FROM orders WHERE mode='LIVE' AND status='COMPLETE'").fetchone()["n"]
        paper_orders = conn.execute("SELECT COUNT(*) AS n FROM orders WHERE mode IN ('PAPER','MOCK')").fetchone()["n"]
        conn.close()
        return self._send(200, {
            "Status": True, "enabled": get_setting("engine_enabled", "1") == "1",
            "live_exec": get_setting("engine_live_exec", "0") == "1",
            "market_open": nse_market_open_now(), "ist_time": ist_now().strftime("%Y-%m-%d %H:%M:%S"),
            "busy": _ENGINE_LOCK.locked(), "cycles": _ENGINE_STATE["cycles"], "last_cycle": _ENGINE_STATE["last_cycle"],
            "last_result": _ENGINE_STATE["last_result"], "last_error": _ENGINE_STATE["last_error"],
            "active_scripts": active_scripts, "open_positions": open_pos, "closed_today": closed_today,
            "orders_today": orders_today, "live_orders": live_orders, "paper_orders": paper_orders,
            "strategy_engine": _se is not None, "strategy_count": len(_se.list_strategies()) if _se else 0,
            "adapters": _brokers.SUPPORTED_BROKERS,
            "broker_api_base_override": bool(os.environ.get("BROKER_API_BASE")),
        })

    def api_engine_config(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        if "enabled" in body:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('engine_enabled', ?)", ("1" if body.get("enabled") else "0",))
        if "live_exec" in body:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('engine_live_exec', ?)", ("1" if body.get("live_exec") else "0",))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Updated engine worker settings", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Engine settings saved",
                                "enabled": get_setting("engine_enabled", "1") == "1",
                                "live_exec": get_setting("engine_live_exec", "0") == "1"})

    def api_engine_run(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        if _ENGINE_LOCK.locked():
            return self._send(200, {"Status": True, "message": "Engine cycle is already running"})

        def runner():
            _ENGINE_STATE["running"] = True
            try:
                _engine_cycle(force=True)
            finally:
                _ENGINE_STATE["running"] = False

        _threading.Thread(target=runner, daemon=True).start()
        return self._send(200, {"Status": True, "message": "Engine cycle started (force run) — entries & exits are being processed"})

    def _positions_scope(self, conn, user, query):
        role = user["role"]
        if role in ("admin", "superadmin"):
            uname = (query.get("username") or [""])[0].strip()
            return uname, None
        if role == "subadmin":
            mine = [r["username"] for r in conn.execute("SELECT username FROM users WHERE subadmin_id=?", (user["id"],)).fetchall()]
            return "", set(mine) | {user["username"]}
        return user["username"], {user["username"]}

    def _pos_public(self, r, rnd=None):
        d = row_dict(r)
        family = d.get("strategy_family") or ""
        try:
            notes = json.loads(r["notes"] or "{}")
        except Exception:
            notes = {}
        d["notes_json"] = notes
        d.pop("notes", None)
        sign = 1 if (d.get("trade_type") or "BUY").upper() == "BUY" else -1
        qty = float(d.get("qty") or 1)
        entry = float(d.get("entry_price") or 0)
        if d.get("status") == "OPEN":
            cur_px = _position_live_price(family, d.get("symbol"), notes, entry, rnd or random.Random())
            d["live_price"] = cur_px
            d["live_pnl"] = round((cur_px - entry) * qty * sign, 2)
            d["live_pnl_pct"] = round((cur_px - entry) / entry * 100.0 * sign, 2) if entry else 0.0
        else:
            ep = float(d.get("exit_price") or 0)
            d["live_price"] = ep
            d["live_pnl"] = d.get("pnl") or 0
            d["live_pnl_pct"] = round((ep - entry) / entry * 100.0 * sign, 2) if entry else 0.0
        return d

    def api_positions(self, query, user):
        conn = db()
        uname, allowed = self._positions_scope(conn, user, query)
        sql = "SELECT * FROM positions"
        params = []
        if uname:
            sql += " WHERE username=?"
            params.append(uname)
        sql += " ORDER BY CASE status WHEN 'OPEN' THEN 0 ELSE 1 END, id DESC LIMIT 200"
        rows = conn.execute(sql, params).fetchall()
        conn.close()
        if allowed is not None:
            rows = [r for r in rows if r["username"] in allowed]
        status_filter = (query.get("status") or [""])[0].strip().upper()
        if status_filter in ("OPEN", "CLOSED"):
            rows = [r for r in rows if (r["status"] or "").upper() == status_filter]
        rnd = random.Random()
        items = [self._pos_public(r, rnd) for r in rows]
        open_items = [x for x in items if x.get("status") == "OPEN"]
        today = ist_now().strftime("%Y-%m-%d")
        closed_today = [x for x in items if x.get("status") == "CLOSED" and str(x.get("exit_time") or "")[:10] == today]
        summary = {"open_count": len(open_items), "unrealised_pnl": round(sum(x["live_pnl"] for x in open_items), 2),
                   "closed_today": len(closed_today), "realised_today": round(sum(float(x.get("pnl") or 0) for x in closed_today), 2),
                   "total_positions": len(items)}
        return self._send(200, {"Status": True, "Data": items, "summary": summary})

    def api_position_close(self, body, user):
        pid = body.get("id")
        conn = db()
        pos = conn.execute("SELECT * FROM positions WHERE id=?", (pid,)).fetchone()
        if not pos:
            conn.close()
            return self._send(404, {"Status": False, "message": "Position not found"})
        if user["role"] == "user" and pos["username"] != user["username"]:
            conn.close()
            return self._send(403, {"Status": False, "message": "Not allowed"})
        if user["role"] == "subadmin":
            mine = {r["username"] for r in conn.execute("SELECT username FROM users WHERE subadmin_id=?", (user["id"],)).fetchall()}
            if pos["username"] not in mine and pos["username"] != user["username"]:
                conn.close()
                return self._send(403, {"Status": False, "message": "Not allowed"})
        if pos["status"] != "OPEN":
            conn.close()
            return self._send(200, {"Status": False, "message": "Position already closed"})
        try:
            notes = json.loads(pos["notes"] or "{}")
        except Exception:
            notes = {}
        family = pos["strategy_family"] or ""
        contract = str(notes.get("contract") or notes.get("contract_symbol") or "")
        if not contract:
            try:
                pmeta = charting_trade_meta(row_dict(pos), notes, float(pos["entry_price"] or 0), float(pos["qty"] or 0)) if notes.get("charting_bot") \
                    else engine_trade_meta(row_dict(pos), notes, float(pos["entry_price"] or 0), float(pos["qty"] or 0))
                contract = str((pmeta or {}).get("contract_symbol") or "")
            except Exception:
                contract = ""
        cur_px = _option_contract_live_ltp(contract, sync=True)
        if cur_px is None:
            cur_px = _position_live_price(family, pos["symbol"], notes, pos["entry_price"])
        res = _engine_close_position(conn, pos, cur_px, "MANUAL", by=user["name"] or user["username"], now=ist_now())
        conn.execute("UPDATE panels SET running_trade = (SELECT COUNT(*) FROM positions p WHERE p.username = panels.username AND p.status='OPEN')")
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Position squared off — P&L Rs %.2f" % res["pnl"], "pnl": res["pnl"], "exit_price": res["exit_price"]})

    def api_orders(self, query, user):
        conn = db()
        uname, allowed = self._positions_scope(conn, user, query)
        sql = "SELECT * FROM orders"
        params = []
        if uname:
            sql += " WHERE username=?"
            params.append(uname)
        sql += " ORDER BY id DESC LIMIT 100"
        rows = conn.execute(sql, params).fetchall()
        conn.close()
        if allowed is not None:
            rows = [r for r in rows if r["username"] in allowed]
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})

    def api_broker_positions_live(self, target, user):
        if user["role"] not in ("admin", "superadmin") and str(target or "").lower() != user["username"].lower():
            return self._send(403, {"Status": False, "message": "Not allowed"})
        conn = db()
        row = conn.execute("SELECT * FROM broker_accounts WHERE lower(username)=lower(?)", (str(target or ""),)).fetchone()
        conn.close()
        if not row:
            return self._send(200, {"Status": False, "message": "No broker account saved"})
        bname = _broker_norm(row["broker_name"]) or row["broker_name"]
        res = _brokers.positions(bname, _broker_row_plain(row))
        return self._send(200, {"Status": bool(res.get("ok")), "broker": bname, "data": res.get("data"), "http_status": res.get("status")})

    # ========================================================================
    # SuperAdmin: overview, manage admins, amounts, offers, broker responses,
    # panel count, client update, API keys, permissions
    # ========================================================================
    def _sa_only(self, user):
        if user["role"] != "superadmin":
            self._send(403, {"Status": False, "message": "SuperAdmin privileges required"})
            return False
        return True

    def _module_denied(self, user, method, p):
        """AdminPermission enforcement: explicit deny rows block view/edit per module."""
        role = user["role"]
        if role not in ("admin", "subadmin"):
            return None
        mapping = [
            ("clients", ("/clients", "/addnewclient", "/updateclient", "/deleteclient", "/clientip", "/subadmins", "/addSubadmin")),
            ("trades", ("/Tradehistory", "/trades", "/traderesponse", "/Traderesponse", "/netpnl", "/brokerpositions", "/admin-trades", "/reconciliation", "/matchposition")),
            ("reconciliation", ("/reconciliation", "/matchposition")),
            ("engine", ("/engine/status", "/engine/config", "/engine/run", "/positions", "/orders")),
            ("panels", ("/panels", "/PanelTrackAll", "/panels/update", "/panels/create", "/panels/delete", "/panels/data-feed")),
            ("plans", ("/addnewplan", "/plan-requests", "/plan-request", "/payments", "/payment/config", "/payment/order", "/payment/verify", "/subscribe/free")),
            ("coupons", ("/coupons",)),
            ("ai", ("/ai-research", "/vibe-trading")),
            ("broker", ("/AdminBroker", "/AdminBrokerAPIInfo", "/Brokernamelist", "/BrokerList", "/broker/redirect-url", "/Broker", "/ConnectBroker", "/TradingStatus")),
            ("reports", ("/analytics", "/reports", "/export")),
            ("system", ("/settings", "/system", "/branding", "/theme")),
            ("support", ("/tickets", "/updates", "/qa", "/bugs")),
            ("signals", ("/signals", "/AdminChartingPlatformData1", "/ChartingPlatformSegment", "/StrategyTag", "/StrategyTagdata", "/ChartingStretegyTag", "/EditChartingStretegyTag", "/ClientStrategyTag", "/ClientStrategyTagDetails")),
            ("bots", ("/admingrouptable", "/adminstrategiesgroup", "/deletegroup", "/groupstrategies", "/Option_Detail", "/AdminAddscript", "/Addscript", "/Continue", "/Discontinue", "/Squareoff", "/scripts/all", "/strategy-today", "/strategy-win-rate", "/checkbotname", "/strategyRequirementDetails", "/getStrategyRequirementDetails", "/ChartAllotStretegy", "/templateData", "/deleteTemplateData")),
        ]
        for mod, prefixes in mapping:
            matched = False
            for pref in prefixes:
                if p == pref or p.startswith(pref + "/"):
                    matched = True
                    break
            if not matched:
                continue
            try:
                conn = db()
                row = conn.execute("SELECT can_view, can_edit FROM admin_permissions WHERE user_id=? AND module=?", (user["id"], mod)).fetchone()
                conn.close()
            except Exception:
                row = None
            if not row:
                return None
            mutating = method in ("POST", "PUT", "DELETE", "PATCH")
            allowed = bool(row["can_edit"]) if mutating else bool(row["can_view"])
            if not allowed:
                return (mod, "edit" if mutating else "view")
            return None
        return None

    def api_sa_overview(self, user):
        if not self._sa_only(user):
            return
        conn = db()
        users = conn.execute("SELECT * FROM users WHERE role='user'").fetchall()
        plans = {p["id"]: row_dict(p) for p in conn.execute("SELECT * FROM plans").fetchall()}
        active_clients = [u for u in users if effective_client_status(u) == "active"]
        booked = 0.0
        for u in active_clients:
            p = plans.get(u["plan_id"])
            if p:
                booked += p["price"] * max(1, round(p["duration_days"] / 30)) if p["duration_days"] >= 90 else p["price"]
        paid = conn.execute("SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM payments WHERE status='PAID'").fetchone()
        pending_pay = conn.execute("SELECT COUNT(*) n FROM payments WHERE status='CREATED'").fetchone()["n"]
        pending_req = conn.execute("SELECT COUNT(*) n FROM plan_requests WHERE status='Pending'").fetchone()["n"]
        trades = conn.execute("SELECT COUNT(*) n, COALESCE(SUM(pnl),0) p FROM trades WHERE COALESCE(is_test,0)=0").fetchone()
        open_pos = conn.execute("SELECT COUNT(*) n FROM positions WHERE status='OPEN'").fetchone()["n"]
        offers = conn.execute("SELECT COUNT(*) n FROM admin_offers WHERE status='Active'").fetchone()["n"]
        panels = conn.execute("SELECT COUNT(*) n FROM panels").fetchone()["n"]
        orders = conn.execute("SELECT COUNT(*) n FROM orders").fetchone()["n"]
        recent = [row_dict(a) for a in conn.execute("SELECT user, role, action, created_at FROM activity_logs ORDER BY id DESC LIMIT 12").fetchall()]
        admins = conn.execute("SELECT username, name, role, email, phone, created_at FROM users WHERE role IN ('admin','superadmin','subadmin') ORDER BY role, id").fetchall()
        conn.close()
        return self._send(200, {
            "Status": True, "admins_count": sum(1 for a in admins if a["role"] == "admin"), "subadmins_count": sum(1 for a in admins if a["role"] == "subadmin"),
            "clients": len(users), "active_clients": len(active_clients), "expired_clients": len(users) - len(active_clients),
            "booked_revenue": round(booked, 2), "collected_revenue": round(paid["s"] or 0, 2), "paid_payments": paid["n"],
            "pending_payments": pending_pay, "pending_requests": pending_req, "total_trades": trades["n"], "total_pnl": round(trades["p"] or 0, 2),
            "open_positions": open_pos, "orders": orders, "active_offers": offers, "panels": panels,
            "recent_activity": recent, "staff": [row_dict(a) for a in admins],
        })

    def api_sa_admins(self, query, user):
        if not self._sa_only(user):
            return
        conn = db()
        rows = conn.execute("SELECT * FROM users WHERE role IN ('admin','subadmin','superadmin') ORDER BY CASE role WHEN 'superadmin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, id").fetchall()
        out = []
        for r in rows:
            sub_clients = conn.execute("SELECT COUNT(*) n FROM users WHERE role='user' AND subadmin_id=?", (r["id"],)).fetchone()["n"] if r["role"] == "subadmin" else 0
            perms = conn.execute("SELECT COUNT(*) n FROM admin_permissions WHERE user_id=? AND (can_view=0 OR can_edit=0)", (r["id"],)).fetchone()["n"]
            keys = conn.execute("SELECT COUNT(*) n FROM admin_api_keys WHERE user_id=? AND status='Active'", (r["id"],)).fetchone()["n"]
            d = user_public_full(r)
            d.pop("password", None)
            d["assigned_clients"] = sub_clients
            d["restricted_permissions"] = perms
            d["api_keys"] = keys
            d["created_at"] = r["created_at"]
            out.append(d)
        conn.close()
        return self._send(200, {"Status": True, "Data": out})

    def api_sa_admin_save(self, body, user):
        if not self._sa_only(user):
            return
        conn = db()
        aid = body.get("id")
        role = str(body.get("role") or "admin").strip().lower()
        if role not in ("admin", "subadmin"):
            conn.close()
            return self._send(200, {"Status": False, "message": "Role must be admin or subadmin"})
        username = str(body.get("username") or "").strip().lower()
        name = str(body.get("name") or "").strip()
        email = str(body.get("email") or "").strip()
        phone = str(body.get("phone") or "").strip()
        password = str(body.get("password") or "")
        now = _now(0)
        if aid:
            row = conn.execute("SELECT * FROM users WHERE id=?", (aid,)).fetchone()
            if not row or row["role"] not in ("admin", "subadmin"):
                conn.close()
                return self._send(404, {"Status": False, "message": "Admin account not found"})
            sets, vals = [], []
            if name:
                sets.append("name=?"); vals.append(name)
            if "email" in body:
                sets.append("email=?"); vals.append(email)
            if "phone" in body:
                sets.append("phone=?"); vals.append(phone)
            if "role" in body and body.get("role"):
                sets.append("role=?"); vals.append(role)
            if password:
                prob = password_problem(password)
                if prob:
                    conn.close(); return self._send(200, {"Status": False, "message": prob})
                sets.append("password=?"); vals.append(hash_password(password))
                sets.append("must_change_password=0")
                conn.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))
            if sets:
                vals.append(row["id"])
                conn.execute("UPDATE users SET %s WHERE id=?" % ", ".join(sets), vals)
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], "SuperAdmin", "Updated %s account @%s" % (role, row["username"]), now))
            conn.commit(); conn.close()
            return self._send(200, {"Status": True, "message": "Admin account updated", "id": row["id"]})
        if not username or not re.match(r"^[a-z0-9_.-]{3,32}$", username):
            conn.close(); return self._send(200, {"Status": False, "message": "Username must be 3-32 chars (letters, digits, _ . -)"})
        if email and not EMAIL_RE.match(email):
            conn.close(); return self._send(200, {"Status": False, "message": "Enter a valid email address"})
        must_change = 0
        generated_pw = False
        if str(password).strip():
            prob = password_problem(password)
            if prob:
                conn.close(); return self._send(200, {"Status": False, "message": prob})
        else:
            password = generate_temp_password(12)
            must_change = 1
            generated_pw = True
        if conn.execute("SELECT id FROM users WHERE lower(username)=?", (username,)).fetchone():
            conn.close(); return self._send(200, {"Status": False, "message": "This username already exists"})
        cur = conn.execute("""INSERT INTO users (username,password,name,role,email,phone,subadmin_id,plan_id,account_type,service_end,live_trading,ip_address,wallet,created_at,must_change_password)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (username, hash_password(password), name or username.title(), role, email, phone, None, None, "live", "2030-01-01", 0, "127.0.0.1", 0, now, must_change))
        uid = cur.lastrowid
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "Created %s account @%s" % (role, username), now))
        conn.commit(); conn.close()
        msg = "%s account created" % role.capitalize()
        if generated_pw:
            msg += " — temporary password for @%s: %s (shown once; must change on first login)" % (username, password)
        return self._send(200, {"Status": True, "message": msg, "id": uid,
                                "temporary_password": password if generated_pw else ""})

    def api_sa_admin_delete(self, aid, user):
        if not self._sa_only(user):
            return
        conn = db()
        row = conn.execute("SELECT * FROM users WHERE id=?", (aid,)).fetchone()
        if not row or row["role"] not in ("admin", "subadmin"):
            conn.close(); return self._send(404, {"Status": False, "message": "Admin account not found"})
        if row["role"] == "subadmin":
            n = conn.execute("SELECT COUNT(*) n FROM users WHERE role='user' AND subadmin_id=?", (row["id"],)).fetchone()["n"]
            if n:
                conn.close()
                return self._send(200, {"Status": False, "message": "This subadmin still owns %d client(s) — reassign them before deleting." % n})
        conn.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))
        conn.execute("DELETE FROM admin_permissions WHERE user_id=?", (row["id"],))
        conn.execute("DELETE FROM admin_api_keys WHERE user_id=?", (row["id"],))
        conn.execute("DELETE FROM users WHERE id=?", (row["id"],))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "Deleted %s account @%s" % (row["role"], row["username"]), _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Admin account deleted"})

    def api_sa_amounts(self, query, user):
        if not self._sa_only(user):
            return
        conn = db()
        payments = [row_dict(r) for r in conn.execute("SELECT * FROM payments ORDER BY id DESC LIMIT 500").fetchall()]
        reqs = [row_dict(r) for r in conn.execute("SELECT * FROM plan_requests ORDER BY id DESC LIMIT 300").fetchall()]
        wtx = [row_dict(r) for r in conn.execute("SELECT wt.*, u.name AS user_name, u.role AS user_role FROM wallet_transactions wt LEFT JOIN users u ON u.id=wt.user_id ORDER BY wt.id DESC LIMIT 500").fetchall()]
        plans = [row_dict(r) for r in conn.execute("SELECT * FROM plans ORDER BY id").fetchall()]
        users = conn.execute("SELECT * FROM users WHERE role='user'").fetchall()
        plan_map = {p["id"]: p for p in plans}
        booked = 0.0
        for u in users:
            if effective_client_status(u) == "active" and u["plan_id"] in plan_map:
                p = plan_map[u["plan_id"]]
                booked += p["price"] * max(1, round(p["duration_days"] / 30)) if p["duration_days"] >= 90 else p["price"]
        paid = [p for p in payments if p["status"] == "PAID"]
        monthly = {}
        for p in paid:
            mk = str(p.get("created_at") or "")[:7] or "Unknown"
            monthly[mk] = round(monthly.get(mk, 0.0) + float(p.get("amount") or 0), 2)
        offers = [row_dict(r) for r in conn.execute("SELECT * FROM admin_offers ORDER BY id DESC").fetchall()]
        conn.close()
        summary = {
            "collected": round(sum(float(p.get("amount") or 0) for p in paid), 2), "paid_count": len(paid),
            "pending_payments": sum(1 for p in payments if p["status"] == "CREATED"),
            "failed_payments": sum(1 for p in payments if p["status"] == "FAILED"),
            "booked_revenue": round(booked, 2),
            "wallet_credit": round(sum(float(w["amount"] or 0) for w in wtx if float(w["amount"] or 0) > 0), 2),
            "wallet_debit": round(abs(sum(float(w["amount"] or 0) for w in wtx if float(w["amount"] or 0) < 0)), 2),
            "wallet_net": round(sum(float(w["amount"] or 0) for w in wtx), 2),
            "pending_requests": sum(1 for r in reqs if r["status"] == "Pending"),
            "offers_active": sum(1 for o in offers if o.get("status") == "Active"),
        }
        return self._send(200, {"Status": True, "summary": summary, "payments": payments, "plan_requests": reqs,
                                "wallet_transactions": wtx, "monthly_collected": [{"month": k, "amount": v} for k, v in sorted(monthly.items())],
                                "offers": offers, "plans": plans})

    def api_sa_offers(self, query, user):
        if not self._sa_only(user):
            return
        conn = db()
        rows = conn.execute("SELECT o.*, p.name AS plan_name FROM admin_offers o LEFT JOIN plans p ON p.id=o.plan_id ORDER BY o.id DESC").fetchall()
        conn.close()
        today = datetime.strptime(TODAY, "%Y-%m-%d").date()
        out = []
        for r in rows:
            d = row_dict(r); d["computed_status"] = "Active" if d.get("status") == "Active" else "Paused"
            vt = str(d.get("valid_till") or "")[:10]
            if d["computed_status"] == "Active" and vt:
                try:
                    if datetime.strptime(vt, "%Y-%m-%d").date() < today:
                        d["computed_status"] = "Expired"
                except Exception:
                    pass
            out.append(d)
        return self._send(200, {"Status": True, "Data": out})

    def api_sa_offer_save(self, body, user):
        if not self._sa_only(user):
            return
        oid = body.get("id")
        title = str(body.get("title") or "").strip()
        code = str(body.get("code") or "").strip().upper().replace(" ", "")
        try:
            disc = float(body.get("discount_pct") or 0)
        except Exception:
            disc = 0.0
        if not title:
            return self._send(200, {"Status": False, "message": "Offer title is required"})
        if not code or not re.match(r"^[A-Z0-9_-]{3,24}$", code):
            return self._send(200, {"Status": False, "message": "Offer code must be 3-24 chars (A-Z, 0-9, _ -)"})
        if disc <= 0 or disc > 100:
            return self._send(200, {"Status": False, "message": "Discount must be between 0 and 100%"})
        plan_id = body.get("plan_id") or None
        valid_till = str(body.get("valid_till") or "").strip()[:10]
        if valid_till and not re.match(r"^\d{4}-\d{2}-\d{2}$", valid_till):
            return self._send(200, {"Status": False, "message": "Valid till must be YYYY-MM-DD"})
        status = str(body.get("status") or "Active")
        notes = str(body.get("notes") or "").strip()
        applies_to = str(body.get("applies_to") or "").strip()
        conn = db()
        if plan_id:
            pr = conn.execute("SELECT name FROM plans WHERE id=?", (plan_id,)).fetchone()
            if pr and not applies_to:
                applies_to = pr["name"]
        dup = conn.execute("SELECT id FROM admin_offers WHERE upper(code)=? AND id<>?", (code, oid or 0)).fetchone()
        if dup:
            conn.close(); return self._send(200, {"Status": False, "message": "This offer code already exists"})
        now = _now(0)
        if oid:
            row = conn.execute("SELECT id FROM admin_offers WHERE id=?", (oid,)).fetchone()
            if not row:
                conn.close(); return self._send(404, {"Status": False, "message": "Offer not found"})
            conn.execute("UPDATE admin_offers SET title=?, code=?, discount_pct=?, plan_id=?, applies_to=?, valid_till=?, status=?, notes=?, updated_at=? WHERE id=?",
                         (title, code, disc, plan_id, applies_to or "All Plans", valid_till, status, notes, now, oid))
            msg = "Admin offer updated"
        else:
            conn.execute("INSERT INTO admin_offers (title, code, discount_pct, plan_id, applies_to, valid_till, status, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                         (title, code, disc, plan_id, applies_to or "All Plans", valid_till, status, notes, user["username"], now, now))
            msg = "Admin offer created"
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "%s %s (%s%%)" % (msg, code, ("%g" % disc)), now))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": msg})

    def api_sa_offer_delete(self, oid, user):
        if not self._sa_only(user):
            return
        conn = db()
        row = conn.execute("SELECT * FROM admin_offers WHERE id=?", (oid,)).fetchone()
        if not row:
            conn.close(); return self._send(404, {"Status": False, "message": "Offer not found"})
        conn.execute("DELETE FROM admin_offers WHERE id=?", (oid,))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "Deleted admin offer %s" % row["code"], _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Admin offer deleted"})

    def api_sa_broker_responses(self, query, user):
        if not self._sa_only(user):
            return
        conn = db()
        rows = conn.execute("SELECT * FROM trade_responses ORDER BY id DESC LIMIT 500").fetchall()
        orders = conn.execute("SELECT COUNT(*) n, SUM(CASE WHEN mode='LIVE' THEN 1 ELSE 0 END) live FROM orders").fetchone()
        conn.close()
        out = [_tr_public(r) for r in rows]
        okc = sum(1 for r in out if r["matched"])
        return self._send(200, {"Status": True, "Data": out, "summary": {
            "total": len(out), "accepted": okc, "rejected": len(out) - okc, "orders_total": orders["n"] or 0,
            "live_orders": orders["live"] or 0,
        }})

    def api_sa_panel_count(self, query, user):
        if not self._sa_only(user):
            return
        conn = db()
        panels = [row_dict(r) for r in conn.execute("SELECT * FROM panels ORDER BY id").fetchall()]
        clients = conn.execute("SELECT username FROM users WHERE role='user'").fetchall()
        client_names = {c["username"] for c in clients}
        panel_names = {p["username"] for p in panels}
        by_plan, by_seg = {}, {}
        for p in panels:
            pl = p.get("plan") or "Unassigned"
            by_plan[pl] = by_plan.get(pl, 0) + 1
            sg = p.get("segment") or "NIFTY"
            by_seg[sg] = by_seg.get(sg, 0) + 1
        role_counts = {r["role"]: r["n"] for r in conn.execute("SELECT role, COUNT(*) n FROM users GROUP BY role").fetchall()}
        conn.close()
        return self._send(200, {"Status": True, "summary": {
            "total_panels": len(panels), "trading_on": sum(1 for p in panels if p.get("trading_status") == "On"),
            "admin_signal_on": sum(1 for p in panels if p.get("admin_status") == "On"),
            "running_trades": sum(int(p.get("running_trade") or 0) for p in panels),
            "total_limits": sum(int(p.get("running_trade_limit") or 0) for p in panels),
            "clients": len(client_names), "clients_without_panel": len(client_names - panel_names),
            "by_plan": [{"plan": k, "count": v} for k, v in sorted(by_plan.items(), key=lambda x: -x[1])],
            "by_segment": [{"segment": k, "count": v} for k, v in sorted(by_seg.items(), key=lambda x: -x[1])],
            "role_counts": role_counts,
        }, "Data": panels})

    def api_sa_client_update(self, body, user):
        if not self._sa_only(user):
            return
        conn = db()
        row = None
        if body.get("id"):
            row = conn.execute("SELECT * FROM users WHERE id=? AND role='user'", (body.get("id"),)).fetchone()
        elif body.get("username"):
            row = conn.execute("SELECT * FROM users WHERE lower(username)=lower(?) AND role='user'", (str(body.get("username")).strip(),)).fetchone()
        if not row:
            conn.close(); return self._send(404, {"Status": False, "message": "Client not found"})
        sets, vals = [], []
        for f in ("name", "email", "phone", "account_type", "service_end", "subadmin_id", "plan_id", "validity_cycle"):
            if f in body and body[f] not in (None, ""):
                sets.append(f + "=?"); vals.append(body[f])
        if "live_trading" in body and body["live_trading"] is not None:
            lv_sa = 1 if body["live_trading"] in (True, 1, "1", "true", "On", "on") else 0
            sets.append("live_trading=?")
            vals.append(lv_sa)
            if lv_sa:
                sets.append("live_trading_date=?")
                vals.append(_live_trading_today())
            else:
                sets.append("live_trading_date=NULL")
        if "auto_deactivate" in body and body["auto_deactivate"] is not None:
            sets.append("auto_deactivate=?"); vals.append(1 if body["auto_deactivate"] in (True, 1, "1", "true", "On", "on") else 0)
        cyc_sa = str(body.get("validity_cycle") or "")
        if cyc_sa in VALIDITY_DAYS and not body.get("service_end"):
            sets.append("service_end=?"); vals.append(validity_end_date(cyc_sa))
        if body.get("password"):
            sets.append("password=?"); vals.append(hash_password(str(body["password"])))
            conn.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))
        if sets:
            vals.append(row["id"])
            conn.execute("UPDATE users SET %s WHERE id=?" % ", ".join(sets), vals)
        notes = []
        if "wallet" in body and str(body.get("wallet", "")) != "":
            try:
                new_w = float(body["wallet"]); old_w = float(row["wallet"] or 0)
                if abs(new_w - old_w) > 1e-9:
                    conn.execute("UPDATE users SET wallet=? WHERE id=?", (new_w, row["id"]))
                    conn.execute("INSERT INTO wallet_transactions (user_id, username, amount, note, created_at) VALUES (?,?,?,?,?)",
                                 (row["id"], row["username"], round(new_w - old_w, 2), "SuperAdmin adjustment (%s)" % user["username"], _now(0)))
                    notes.append("wallet %.2f -> %.2f" % (old_w, new_w))
            except Exception:
                pass
        if body.get("plan_id"):
            pr = conn.execute("SELECT * FROM plans WHERE id=?", (body["plan_id"],)).fetchone()
            if pr:
                conn.execute("UPDATE panels SET plan=? WHERE username=?", (pr["name"], row["username"]))
                if body.get("extend_plan"):
                    conn.execute("UPDATE users SET service_end=? WHERE id=?", (extend_service_end(row["service_end"], pr["duration_days"]), row["id"]))
                notes.append("plan " + pr["name"])
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "Updated client %s details%s" % (row["username"], (": " + ", ".join(notes)) if notes else ""), _now(0)))
        conn.commit()
        fresh = conn.execute("SELECT * FROM users WHERE id=?", (row["id"],)).fetchone()
        conn.close()
        return self._send(200, {"Status": True, "message": "Client details updated", "Data": user_public_full(fresh)})

    def api_sa_api_info(self, query, user):
        if not self._sa_only(user):
            return
        conn = db()
        staff = [row_dict(r) for r in conn.execute("SELECT id, username, name, role, email FROM users WHERE role IN ('admin','subadmin') ORDER BY id").fetchall()]
        keys = [row_dict(r) for r in conn.execute("SELECT k.*, u.name AS user_name, u.role AS user_role FROM admin_api_keys k LEFT JOIN users u ON u.id=k.user_id ORDER BY k.id DESC").fetchall()]
        conn.close()
        for k in keys:
            k["masked_key"] = (k.get("api_key") or "")[:12] + "..." + (k.get("api_key") or "")[-4:]
            k.pop("api_key", None)
        host = self.headers.get("Host") or ("localhost:%d" % DEFAULT_PORT)
        docs = [
            {"method": "POST", "path": "/backend/login", "desc": "Authenticate admin/subadmin and create a session token (Bearer)."},
            {"method": "GET", "path": "/backend/clients", "desc": "List clients scoped to the admin/subadmin account."},
            {"method": "POST", "path": "/backend/addnewclient", "desc": "Create a new client with plan, service end, wallet and strategy scripts."},
            {"method": "PUT", "path": "/backend/updateclient", "desc": "Update client details, wallet, tags and allotted scripts."},
            {"method": "POST", "path": "/backend/Tradehistory", "desc": "Trade history report by family, user and date range."},
            {"method": "GET", "path": "/backend/reconciliation", "desc": "Order-book reconciliation between platform orders and broker responses."},
            {"method": "GET", "path": "/backend/analytics/overview", "desc": "Revenue, equity, drawdown, top trades and client reports."},
            {"method": "POST", "path": "/backend/export", "desc": "Export Trade History / Backtest / AI report as PDF or XLSX."},
            {"method": "GET", "path": "/backend/livemarket", "desc": "All NSE indices, breadth and market status."},
            {"method": "WS", "path": "/ws/quotes", "desc": "1-second WebSocket quote stream (19 indices + panel push metadata)."},
        ]
        sa_brokers = []
        for b in BROKER_DEFS:
            sa_brokers.append({"name": b.get("name"), "label": b.get("label"), "docs": b.get("docs"),
                               "portal": (b.get("portal") or ""), "adapter": b.get("adapter", "paper"),
                               "fields": b.get("fields"),
                               "pdf_url": "/backend/broker-guide/%s.pdf" % b.get("name"),
                               "guide_url": "/backend/broker-guide/%s" % b.get("name")})
        return self._send(200, {"Status": True, "base_url": "http://" + host, "docs": docs, "staff": staff, "api_keys": keys,
                                "brokers": sa_brokers})

    def api_sa_api_key_create(self, body, user):
        if not self._sa_only(user):
            return
        uid = body.get("user_id")
        conn = db()
        target = conn.execute("SELECT * FROM users WHERE id=? AND role IN ('admin','subadmin')", (uid,)).fetchone()
        if not target:
            conn.close(); return self._send(200, {"Status": False, "message": "Choose an admin or subadmin account"})
        label = str(body.get("label") or "Reseller API Key").strip()[:60]
        key = "arx_" + target["role"][:3] + "_" + secrets.token_hex(14)
        conn.execute("INSERT INTO admin_api_keys (user_id, username, label, api_key, status, created_at) VALUES (?,?,?,?,?,?)",
                     (target["id"], target["username"], label, key, "Active", _now(0)))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "Generated API key for @%s (%s)" % (target["username"], label), _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "API key generated — copy it now, it is shown only once", "api_key": key, "username": target["username"], "label": label})

    def api_sa_api_key_revoke(self, kid, user):
        if not self._sa_only(user):
            return
        conn = db()
        row = conn.execute("SELECT * FROM admin_api_keys WHERE id=?", (kid,)).fetchone()
        if not row:
            conn.close(); return self._send(404, {"Status": False, "message": "API key not found"})
        conn.execute("UPDATE admin_api_keys SET status='Revoked' WHERE id=?", (kid,))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "Revoked API key #%s (@%s)" % (kid, row["username"]), _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "API key revoked"})

    def api_permissions_get(self, query, user):
        if user["role"] not in ("superadmin", "admin"):
            return self._send(403, {"Status": False, "message": "SuperAdmin privileges required"})
        conn = db()
        staff = [row_dict(r) for r in conn.execute("SELECT id, username, name, role FROM users WHERE role IN ('admin','subadmin') ORDER BY role, id").fetchall()]
        rows = conn.execute("SELECT user_id, module, can_view, can_edit FROM admin_permissions").fetchall()
        conn.close()
        matrix = {}
        for r in rows:
            matrix.setdefault(str(r["user_id"]), {})[r["module"]] = {"view": bool(r["can_view"]), "edit": bool(r["can_edit"])}
        return self._send(200, {"Status": True, "modules": [{"id": m, "label": l} for m, l in PERM_MODULES], "staff": staff, "matrix": matrix})

    def api_permissions_save(self, body, user):
        if user["role"] != "superadmin":
            return self._send(403, {"Status": False, "message": "SuperAdmin privileges required"})
        uid = body.get("user_id")
        perms = body.get("permissions") or {}
        conn = db()
        target = conn.execute("SELECT * FROM users WHERE id=? AND role IN ('admin','subadmin')", (uid,)).fetchone()
        if not target:
            conn.close(); return self._send(200, {"Status": False, "message": "Choose an admin or subadmin account"})
        valid = {m for m, _ in PERM_MODULES}
        now = _now(0)
        for mod, val in perms.items():
            if mod not in valid or not isinstance(val, dict):
                continue
            v = 1 if val.get("view") else 0
            e = 1 if val.get("edit") else 0
            if e and not v:
                v = 1
            conn.execute("""INSERT INTO admin_permissions (user_id, module, can_view, can_edit, updated_at) VALUES (?,?,?,?,?)
                            ON CONFLICT(user_id, module) DO UPDATE SET can_view=excluded.can_view, can_edit=excluded.can_edit, updated_at=excluded.updated_at""",
                         (uid, mod, v, e, now))
        denied = [m for m, _ in PERM_MODULES if mod in perms and False]
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "SuperAdmin", "Updated module permissions for @%s" % target["username"], now))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Permissions saved for @%s" % target["username"]})

    # ========================================================================
    # Themes & Branding
    # ========================================================================
    def api_get_theme(self):
        return self._send(200, _branding_payload())

    def api_branding_save(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        theme = str(body.get("active_theme") or body.get("theme") or "").strip().lower()
        if theme and theme not in THEME_IDS:
            conn.close(); return self._send(200, {"Status": False, "message": "Unknown theme — choose default, deepmind, tradedesk or quantdesk"})
        company = str(body.get("company_name") or "").strip()
        if company and (len(company) < 2 or len(company) > 60):
            conn.close(); return self._send(200, {"Status": False, "message": "Company name must be 2-60 characters"})
        updates = {}
        if theme:
            updates["active_theme"] = theme
        if company:
            updates["company_name"] = company
        for key, limit in (("logo_url", 300000), ("favicon_url", 300000)):
            if key in body:
                v = str(body.get(key) or "").strip()
                if v and len(v) > limit:
                    conn.close(); return self._send(200, {"Status": False, "message": key + " is too large (max %d chars)" % limit})
                if v and not (v.startswith("http://") or v.startswith("https://") or v.startswith("/assets/") or v.startswith("data:image/")):
                    conn.close(); return self._send(200, {"Status": False, "message": key + " must be an http(s) URL, /assets/ path or data:image URI"})
                updates[key] = v
        if "brand_color" in body:
            bc = str(body.get("brand_color") or "").strip()
            if bc and not re.match(r"^#[0-9a-fA-F]{6}$", bc):
                conn.close(); return self._send(200, {"Status": False, "message": "brand_color must be a hex colour like #0d9488"})
            updates["brand_color"] = bc
        for k, v in updates.items():
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)", (k, v))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Updated branding/theme settings", _now(0)))
        conn.commit(); conn.close()
        return self._send(200, dict(_branding_payload(), message="Branding & theme saved"))

    # ========================================================================
    # Analytics, reports, logs, notifications, SMTP/system settings
    # ========================================================================
    def api_analytics_overview(self, query, user):
        if user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        allowed = self._trade_scope(conn, user)
        to_d = normalize_date((query.get("to") or [""])[0]) or ist_now().strftime("%Y-%m-%d")
        from_d = normalize_date((query.get("from") or [""])[0]) or (parse_dt(to_d) - timedelta(days=45)).strftime("%Y-%m-%d")
        plans = {p["id"]: row_dict(p) for p in conn.execute("SELECT * FROM plans ORDER BY id").fetchall()}
        users = [row_dict(r) for r in conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall()]
        if allowed is not None:
            users = [u for u in users if u["username"] in allowed]
        user_names = {u["username"] for u in users}
        trades_all = [row_dict(r) for r in conn.execute("SELECT * FROM trades WHERE COALESCE(is_test,0)=0 ORDER BY created_at, id").fetchall()]
        if allowed is not None:
            trades_all = [t for t in trades_all if t["username"] in allowed]
        payments = [row_dict(r) for r in conn.execute("SELECT * FROM payments ORDER BY created_at").fetchall()]
        if allowed is not None:
            payments = [p for p in payments if p["username"] in user_names]
        conn.close()
        def plan_mrr(u):
            p = plans.get(u.get("plan_id"))
            if not p:
                return 0.0
            try:
                return float(p["price"]) / max(1.0, float(p["duration_days"])) * 30.0
            except Exception:
                return 0.0
        active_users = [u for u in users if effective_client_status(u) == "active"]
        mrr = round(sum(plan_mrr(u) for u in active_users), 2)
        booked = 0.0
        for u in active_users:
            p = plans.get(u.get("plan_id"))
            if p:
                booked += p["price"] * max(1, round(p["duration_days"] / 30)) if p["duration_days"] >= 90 else p["price"]
        trades = [t for t in trades_all if from_d <= str(t.get("created_at") or "")[:10] <= to_d]
        # Revenue monthly series (collected payments + current active-plan MRR baseline)
        months = []
        cur = parse_dt(from_d).replace(day=1)
        end_m = parse_dt(to_d).replace(day=1)
        while cur <= end_m and len(months) < 24:
            months.append(cur.strftime("%Y-%m"))
            cur = (cur + timedelta(days=32)).replace(day=1)
        collected_by_m = {}
        paid = [p for p in payments if p.get("status") == "PAID"]
        for p in paid:
            mk = str(p.get("created_at") or "")[:7]
            collected_by_m[mk] = collected_by_m.get(mk, 0.0) + float(p.get("amount") or 0)
        revenue_series = []
        for mk in months:
            col = round(collected_by_m.get(mk, 0.0), 2)
            revenue_series.append({"month": mk, "collected": col, "mrr": mrr, "total": round(col + mrr, 2)})
        # Daily P&L, equity curve, drawdown
        daily = {}
        for t in trades:
            day = str(t.get("created_at") or "")[:10]
            e = daily.setdefault(day, {"pnl": 0.0, "trades": 0, "wins": 0})
            e["pnl"] += float(t.get("pnl") or 0); e["trades"] += 1; e["wins"] += 1 if float(t.get("pnl") or 0) > 0 else 0
        pnl_series = [{"date": d, "pnl": round(v["pnl"], 2), "trades": v["trades"], "win_rate": round(v["wins"] / v["trades"] * 100, 1) if v["trades"] else 0} for d, v in sorted(daily.items())]
        equity, drawdown = [], []
        cum, peak = 0.0, 0.0
        for row in pnl_series:
            cum += row["pnl"]
            peak = max(peak, cum)
            equity.append({"label": row["date"], "value": round(cum, 2)})
            drawdown.append({"label": row["date"], "value": round(cum - peak, 2)})
        top = sorted(trades, key=lambda t: float(t.get("pnl") or 0), reverse=True)
        def tr_row(t):
            try:
                ep = float(t.get("entry_price") or 0); qty = float(t.get("quantity") or 0); pnl = float(t.get("pnl") or 0)
                pct = round(pnl / (ep * qty) * 100.0, 2) if ep and qty else 0.0
            except Exception:
                pct = 0.0
            return {"id": t.get("id"), "username": t.get("username"), "strategy": t.get("strategy_name"), "family": t.get("strategy_family"),
                    "symbol": t.get("symbol"), "type": t.get("trade_type"), "pnl": round(float(t.get("pnl") or 0), 2), "pnl_pct": pct,
                    "exit_reason": t.get("exit_reason"), "exit_time": t.get("exit_time"), "mode": t.get("execution_mode")}
        top_profit = [tr_row(t) for t in top[:5]]
        top_loss = [tr_row(t) for t in sorted(trades, key=lambda t: float(t.get("pnl") or 0))[:5] if float(t.get("pnl") or 0) < 0]
        # Weekly / monthly client reports
        today = parse_dt(TODAY).date()
        def client_report(start, label, factor):
            byu = {}
            for t in trades_all:
                day = str(t.get("created_at") or "")[:10]
                if start.isoformat() <= day <= TODAY:
                    e = byu.setdefault(t["username"], {"trades": 0, "wins": 0, "pnl": 0.0})
                    e["trades"] += 1; e["wins"] += 1 if float(t.get("pnl") or 0) > 0 else 0; e["pnl"] += float(t.get("pnl") or 0)
            rows = []
            for u in users:
                e = byu.get(u["username"], {"trades": 0, "wins": 0, "pnl": 0.0})
                p = plans.get(u.get("plan_id"))
                col = sum(float(pm.get("amount") or 0) for pm in paid if pm["username"] == u["username"] and str(pm.get("created_at") or "")[:10] >= start.isoformat() and str(pm.get("created_at") or "")[:10] <= TODAY)
                rev = col + (plan_mrr(u) * factor if effective_client_status(u) == "active" else 0.0)
                rows.append({"username": u["username"], "name": u["name"], "plan": p["name"] if p else "-", "status": effective_client_status(u),
                             "trades": e["trades"], "wins": e["wins"], "win_rate": round(e["wins"] / e["trades"] * 100, 1) if e["trades"] else 0,
                             "pnl": round(e["pnl"], 2), "revenue": round(rev, 2), "service_end": u["service_end"]})
            rows.sort(key=lambda r: -r["pnl"])
            tot = {"trades": sum(r["trades"] for r in rows), "pnl": round(sum(r["pnl"] for r in rows), 2), "revenue": round(sum(r["revenue"] for r in rows), 2),
                   "clients": len(rows), "active": sum(1 for r in rows if r["status"] == "active")}
            return {"label": label, "from": start.isoformat(), "to": TODAY, "rows": rows, "totals": tot}
        monthly_rep = client_report(today.replace(day=1), today.strftime("%B %Y"), 1.0)
        weekly_rep = client_report(today - timedelta(days=6), "Last 7 days (to %s)" % TODAY, 7.0 / 30.0)
        return self._send(200, {
            "Status": True, "from": from_d, "to": to_d, "period": (query.get("period") or ["monthly"])[0],
            "summary": {
                "collected_total": round(sum(float(p["amount"] or 0) for p in paid if from_d <= str(p.get("created_at") or "")[:10] <= to_d), 2),
                "booked_revenue": round(booked, 2), "mrr": mrr, "arr": round(mrr * 12, 2),
                "payments_count": len(paid), "active_subscribers": len(active_users), "total_clients": len(users),
                "trades": len(trades), "net_pnl": round(sum(float(t.get("pnl") or 0) for t in trades), 2),
                "win_rate": round(sum(1 for t in trades if float(t.get("pnl") or 0) > 0) / len(trades) * 100, 1) if trades else 0,
                "max_drawdown": round(min([d["value"] for d in drawdown] + [0.0]), 2),
                "net_flow": round(sum(float(t.get("pnl") or 0) for t in trades), 2),
            },
            "revenue": {"monthly": revenue_series, "collected_total": round(sum(float(p["amount"] or 0) for p in paid), 2), "mrr": mrr, "booked_revenue": round(booked, 2)},
            "pnl": {"daily": pnl_series, "equity": equity, "drawdown": drawdown},
            "top": {"profit": top_profit, "loss": top_loss},
            "reports": {"weekly": weekly_rep, "monthly": monthly_rep},
        })

    def _expiring_rows(self, conn, allowed=None, days=None):
        try:
            days = int(days if days is not None else float(get_setting("notify_expiry_days", "3") or 3))
        except Exception:
            days = 3
        today = parse_dt(TODAY).date()
        plans = {p["id"]: row_dict(p) for p in conn.execute("SELECT * FROM plans").fetchall()}
        rows = conn.execute("SELECT * FROM users WHERE role='user' ORDER BY service_end").fetchall()
        out = []
        for u in rows:
            if allowed is not None and u["username"] not in allowed:
                continue
            se = normalize_date(u["service_end"] or "")
            try:
                dl = (datetime.strptime(se, "%Y-%m-%d").date() - today).days
            except Exception:
                dl = -999
            if 0 <= dl <= days:
                p = plans.get(u["plan_id"])
                out.append({"id": u["id"], "username": u["username"], "name": u["name"], "email": u["email"], "phone": u["phone"],
                            "plan": p["name"] if p else "-", "service_end": se, "days_left": dl, "account_type": u["account_type"]})
        return out, days

    def api_notifications(self, query, user):
        conn = db()
        if user["role"] == "user":
            u = user
            se = normalize_date(u["service_end"] or "")
            try:
                dl = (datetime.strptime(se, "%Y-%m-%d").date() - parse_dt(TODAY).date()).days
            except Exception:
                dl = -999
            conn.close()
            try:
                days = int(float(get_setting("notify_expiry_days", "3") or 3))
            except Exception:
                days = 3
            eff = effective_client_status(u)
            return self._send(200, {"Status": True, "days": days, "count": 1 if (eff != "active" or 0 <= dl <= days) else 0,
                                    "own": {"username": u["username"], "service_end": se, "days_left": dl, "status": eff, "expiring": 0 <= dl <= days,
                                            "auto_deactivate": bool(_user_auto_deactivate(u))},
                                    "expiring": [], "expired_count": 1 if eff != "active" else 0})
        allowed = self._trade_scope(conn, user, (query.get("username") or [""])[0] or None) if user["role"] == "subadmin" else self._trade_scope(conn, user)
        # admin gets all unless ?username given
        if user["role"] in ("admin", "superadmin") and (query.get("username") or [""])[0]:
            allowed = [(query.get("username") or [""])[0]]
        exp_rows, days = self._expiring_rows(conn, allowed)
        expired_count = 0
        if allowed is None:
            expired_count = sum(1 for u in conn.execute("SELECT service_end, auto_deactivate FROM users WHERE role='user'").fetchall() if effective_client_status(u) != "active")
        else:
            for un in allowed:
                r = conn.execute("SELECT service_end, auto_deactivate FROM users WHERE username=?", (un,)).fetchone()
                if r and effective_client_status(r) != "active":
                    expired_count += 1
        conn.close()
        return self._send(200, {"Status": True, "days": days, "count": len(exp_rows), "expiring": exp_rows, "expired_count": expired_count,
                                "maintenance_mode": get_setting("maintenance_mode", "0") == "1"})

    def api_client_activity(self, query, user):
        if user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        allowed = self._trade_scope(conn, user)
        users = [row_dict(r) for r in conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall()]
        if allowed is not None:
            users = [u for u in users if u["username"] in allowed]
        names = {u["username"] for u in users}
        plans = {p["id"]: row_dict(p) for p in conn.execute("SELECT * FROM plans").fetchall()}
        trades = [row_dict(r) for r in conn.execute("SELECT username, pnl, created_at, exit_time FROM trades WHERE COALESCE(is_test,0)=0 ORDER BY id").fetchall() if allowed is None or r["username"] in names]
        orders = {}
        try:
            for r in conn.execute("SELECT username, COUNT(*) n FROM orders GROUP BY username").fetchall():
                orders[r["username"]] = r["n"]
        except Exception:
            pass
        pos_open = {}
        for r in conn.execute("SELECT username, COUNT(*) n FROM positions WHERE status='OPEN' GROUP BY username").fetchall():
            pos_open[r["username"]] = r["n"]
        logs = [row_dict(r) for r in conn.execute("SELECT * FROM activity_logs ORDER BY id DESC LIMIT 2000").fetchall()]
        today_d = parse_dt(ist_now().strftime("%Y-%m-%d")).date()
        rows = []
        for u in users:
            un = u["username"]
            names_match = {un, u.get("name") or un}
            my_trades = [t for t in trades if t["username"] == un]
            last_trade = max([str(t.get("exit_time") or t.get("created_at") or "") for t in my_trades] + [""])
            u_logs = [l for l in logs if l["user"] in names_match]
            logins = [l for l in u_logs if str(l["action"]).lower().startswith("login")]
            p = plans.get(u["plan_id"])
            rows.append({"username": un, "name": u["name"], "email": u.get("email"), "plan": p["name"] if p else "-",
                         "status": client_status(u["service_end"]), "trades": len(my_trades), "pnl": round(sum(float(t.get("pnl") or 0) for t in my_trades), 2),
                         "trades_7d": sum(1 for t in my_trades if (parse_dt(ist_now().strftime("%Y-%m-%d")).date() - parse_dt(str(t.get("created_at") or "")[:10]).date()).days <= 7),
                         "orders": orders.get(un, 0), "open_positions": pos_open.get(un, 0),
                         "login_count": len(logins), "last_login": logins[0]["created_at"] if logins else "",
                         "last_activity": u_logs[0]["created_at"] if u_logs else "", "last_activity_action": u_logs[0]["action"] if u_logs else "",
                         "last_trade": last_trade, "wallet": float(u.get("wallet") or 0)})
        rows.sort(key=lambda r: (-r["trades"], r["username"]))
        # 14-day logins/trades chart
        daily = []
        for i in range(13, -1, -1):
            day = (today_d - timedelta(days=i)).isoformat()
            lg = sum(1 for l in logs if str(l.get("created_at") or "")[:10] == day and str(l.get("action") or "").lower().startswith("login"))
            tr = sum(1 for t in trades if str(t.get("created_at") or "")[:10] == day)
            daily.append({"date": day, "logins": lg, "trades": tr})
        conn.close()
        return self._send(200, {"Status": True, "Data": rows, "daily": daily, "summary": {
            "clients": len(rows), "active_today": sum(1 for r in rows if str(r["last_activity"] or "").startswith(TODAY)),
            "total_trades": sum(r["trades"] for r in rows), "total_logins": sum(r["login_count"] for r in rows),
            "open_positions": sum(r["open_positions"] for r in rows),
        }})

    def api_user_logs(self, query, user):
        if user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        q = (query.get("q") or [""])[0].strip().lower()
        role_f = (query.get("role") or [""])[0].strip().lower()
        try:
            limit = max(10, min(1000, int((query.get("limit") or ["300"])[0])))
        except Exception:
            limit = 300
        conn = db()
        allowed = self._trade_scope(conn, user) if user["role"] == "subadmin" else None
        scope_names = None
        if allowed is not None:
            scope_names = set()
            for un in allowed:
                r = conn.execute("SELECT name, username FROM users WHERE username=?", (un,)).fetchone()
                if r:
                    scope_names.add(r["name"] or r["username"]); scope_names.add(r["username"])
        rows = [row_dict(r) for r in conn.execute("SELECT * FROM activity_logs ORDER BY id DESC LIMIT 5000").fetchall()]
        conn.close()
        out = []
        for l in rows:
            if scope_names is not None and l["user"] not in scope_names:
                continue
            if role_f and str(l.get("role") or "").lower() != role_f:
                continue
            if q and q not in ("%s %s %s" % (l.get("user"), l.get("role"), l.get("action"))).lower():
                continue
            out.append(l)
            if len(out) >= limit:
                break
        return self._send(200, {"Status": True, "Data": out, "total": len(out),
                                "roles": sorted({str(l.get("role") or "") for l in rows if l.get("role")})})

    def api_service_reports(self, query, user):
        if user["role"] not in ("admin", "superadmin", "subadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        try:
            days = int(float(get_setting("notify_expiry_days", "3") or 3))
        except Exception:
            days = 3
        conn = db()
        allowed = self._trade_scope(conn, user)
        plans = {p["id"]: row_dict(p) for p in conn.execute("SELECT * FROM plans").fetchall()}
        subs = {r["id"]: r["username"] for r in conn.execute("SELECT id, username FROM users WHERE role='subadmin'").fetchall()}
        users = [row_dict(r) for r in conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall()]
        panels = {r["username"]: row_dict(r) for r in conn.execute("SELECT * FROM panels").fetchall()}
        conn.close()
        if allowed is not None:
            users = [u for u in users if u["username"] in allowed]
        today = parse_dt(TODAY).date()
        rows = []
        for u in users:
            se = normalize_date(u["service_end"] or "")
            try:
                dl = (datetime.strptime(se, "%Y-%m-%d").date() - today).days
            except Exception:
                dl = -999
            st = "Expired" if dl < 0 else ("Expiring" if dl <= days else "Active")
            p = plans.get(u["plan_id"])
            mrr = (float(p["price"]) / max(1.0, float(p["duration_days"])) * 30.0) if p else 0.0
            pan = panels.get(u["username"]) or {}
            rows.append({"id": u["id"], "username": u["username"], "name": u["name"], "email": u["email"], "phone": u["phone"],
                         "plan": p["name"] if p else "-", "plan_price": float(p["price"]) if p else 0.0,
                         "account_type": u["account_type"], "service_end": se, "days_left": dl, "status": st,
                         "live_trading": _live_trading_active(u), "wallet": float(u.get("wallet") or 0),
                         "subadmin": subs.get(u.get("subadmin_id"), "-"), "mrr": round(mrr, 2),
                         "panel_status": pan.get("trading_status") or "-", "notify_days": days})
        rows.sort(key=lambda r: (r["days_left"] if r["days_left"] >= 0 else 99999, r["username"]))
        return self._send(200, {"Status": True, "days": days, "today": TODAY, "Data": rows, "summary": {
            "clients": len(rows), "active": sum(1 for r in rows if r["status"] == "Active"),
            "expiring": sum(1 for r in rows if r["status"] == "Expiring"), "expired": sum(1 for r in rows if r["status"] == "Expired"),
            "mrr": round(sum(r["mrr"] for r in rows if r["status"] != "Expired"), 2),
        }})

    def api_system_settings_get(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        st = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM settings").fetchall()}
        emails = [row_dict(r) for r in conn.execute("SELECT * FROM email_log ORDER BY id DESC LIMIT 30").fetchall()]
        conn.close()
        data = {k: st.get(k, "") for k in ("smtp_host", "smtp_port", "smtp_user", "smtp_from", "smtp_tls", "alert_email",
                                           "notify_expiry_days", "system_timezone", "maintenance_mode", "data_feed")}
        data["smtp_tls"] = st.get("smtp_tls", "1")
        data["smtp_pass_set"] = bool(st.get("smtp_pass"))
        data["company_name"] = st.get("company_name") or COMPANY
        # Manual password-reset relay for administrators when SMTP is unavailable.
        # Codes are encrypted at rest and only shown to Admin/SuperAdmin; an Admin
        # sees client resets only, while SuperAdmin can also assist staff accounts.
        resets = []
        try:
            now_s = ist_now().strftime("%Y-%m-%d %H:%M:%S")
            q = """SELECT pr.id, pr.username, pr.code_enc, pr.expires_at, pr.created_at, pr.attempts, u.role
                   FROM password_resets pr JOIN users u ON lower(u.username)=lower(pr.username)
                   WHERE pr.used=0 AND pr.expires_at>=? """
            params_r = [now_s]
            if user["role"] != "superadmin":
                q += "AND u.role='user' "
            q += "ORDER BY pr.id DESC LIMIT 20"
            conn = db()
            for rr in conn.execute(q, params_r).fetchall():
                code = _decrypt_secret(rr["code_enc"]) if rr["code_enc"] else ""
                if not code:
                    continue
                resets.append({"id": rr["id"], "username": rr["username"], "role": rr["role"],
                               "code": code, "expires_at": rr["expires_at"],
                               "created_at": rr["created_at"], "attempts": rr["attempts"] or 0})
            conn.close()
        except Exception:
            resets = []
        return self._send(200, {"Status": True, "Data": data, "email_log": emails, "password_resets": resets})

    def api_system_settings_save(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        params = {}
        for k in ("smtp_host", "smtp_user", "smtp_from", "alert_email", "system_timezone"):
            if k in body:
                params[k] = str(body.get(k) or "").strip()[:200]
        if "smtp_port" in body:
            try:
                port = int(float(body.get("smtp_port") or 587))
                if not (1 <= port <= 65535):
                    raise ValueError()
                params["smtp_port"] = str(port)
            except Exception:
                conn.close(); return self._send(200, {"Status": False, "message": "SMTP port must be a number between 1 and 65535"})
        if "notify_expiry_days" in body:
            try:
                nd = int(float(body.get("notify_expiry_days") or 3))
                if not (1 <= nd <= 60):
                    raise ValueError()
                params["notify_expiry_days"] = str(nd)
            except Exception:
                conn.close(); return self._send(200, {"Status": False, "message": "Expiry notification days must be 1-60"})
        params["smtp_tls"] = "1" if str(body.get("smtp_tls") or "").lower() in ("1", "true", "on", "yes") else "0"
        params["maintenance_mode"] = "1" if str(body.get("maintenance_mode") or "").lower() in ("1", "true", "on", "yes") else "0"
        if body.get("smtp_pass") not in (None, ""):
            params["smtp_pass"] = str(body.get("smtp_pass"))
        for k, v in params.items():
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)", (k, v))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Updated SMTP/system settings", _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "System & SMTP settings saved"})

    def api_system_test_email(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        to = str(body.get("to") or get_setting("alert_email", "") or user["email"] or "").strip()
        if not to:
            return self._send(200, {"Status": False, "message": "Enter a recipient email address"})
        company = get_setting("company_name", COMPANY) or COMPANY
        subject = "[%s] SMTP test email" % company
        text = "Hello,\n\nThis is a test email from %s panel SMTP settings.\nSent at: %s IST\n\nIf you received this, SMTP is configured correctly.\n" % (company, ist_now().strftime("%Y-%m-%d %H:%M:%S"))
        ok, err = _smtp_send(to, subject, text, kind="test")
        if ok:
            return self._send(200, {"Status": True, "message": "Test email sent to " + to})
        return self._send(200, {"Status": False, "message": "Email not sent — " + (err or "SMTP error")})

    def api_expiry_alerts_send(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        exp_rows, days = self._expiring_rows(conn, None)
        expired = get_setting("notify_expiry_days", str(days))
        conn.close()
        company = get_setting("company_name", COMPANY) or COMPANY
        sent = failed = 0
        details = []
        for u in exp_rows:
            to = u.get("email") or ""
            if not to:
                failed += 1; details.append({"username": u["username"], "status": "FAILED", "error": "No email on file"}); continue
            subject = "[%s] Your subscription expires in %d day(s)" % (company, u["days_left"])
            body = ("Dear %s,\n\nYour %s plan subscription expires on %s (%d day(s) left).\n"
                    "Please renew from the Subscription page to keep your strategies and data running without interruption.\n\n"
                    "%s Support" % (u.get("name") or u["username"], u["plan"], u["service_end"], u["days_left"], company))
            ok, err = _smtp_send(to, subject, body, kind="expiry")
            if ok:
                sent += 1
            else:
                failed += 1
            details.append({"username": u["username"], "email": to, "days_left": u["days_left"], "status": "SENT" if ok else "FAILED", "error": err})
        if not exp_rows:
            return self._send(200, {"Status": False, "message": "No clients are expiring within %d day(s)" % days, "sent": 0, "failed": 0, "details": []})
        msg = "Expiry alerts: %d sent, %d failed (SMTP config required to deliver)" % (sent, failed) if sent == 0 else "Expiry alerts sent: %d sent, %d failed" % (sent, failed)
        return self._send(200, {"Status": sent > 0, "message": msg, "sent": sent, "failed": failed, "total": len(exp_rows), "details": details})

    # ========================================================================
    # Live Option Chain terminal + manual option trade control
    # ========================================================================
    def api_optionchain(self, query, user):
        sym = str((query.get("symbol") or ["NIFTY"])[0]).upper().strip()
        if sym not in OC_SYMBOLS:
            sym = "NIFTY"
        expiry = str((query.get("expiry") or [""])[0]).strip() or None
        payload = _oc_chain(sym, expiry)
        payload["symbols"] = list(OC_SYMBOLS.keys())
        return self._send(200, payload)

    def api_optionchain_trade(self, body, user):
        sym = str(body.get("symbol") or "NIFTY").upper().strip()
        if sym not in OC_SYMBOLS:
            return self._send(200, {"Status": False, "message": "Unsupported option symbol"})
        opt = str(body.get("option_type") or "").upper().strip()
        side = str(body.get("side") or "").upper().strip()
        if opt not in ("CE", "PE"):
            return self._send(200, {"Status": False, "message": "Choose CE or PE"})
        if side not in ("BUY", "SELL"):
            return self._send(200, {"Status": False, "message": "Side must be BUY or SELL"})
        try:
            lots = int(float(body.get("lots") or 1))
        except Exception:
            lots = 1
        if lots < 1 or lots > 100:
            return self._send(200, {"Status": False, "message": "Lots must be between 1 and 100"})
        meta = OC_SYMBOLS[sym]
        try:
            lot_size = int(float(body.get("lot_size") or meta.get("lot") or 1))
        except Exception:
            lot_size = int(meta.get("lot") or 1)
        if lot_size < 1:
            lot_size = 1
        expiry_in = str(body.get("expiry") or "").strip() or None
        payload = _oc_chain(sym, expiry_in)
        row = _oc_find_strike(payload, body.get("strike"))
        if not row:
            return self._send(200, {"Status": False, "message": "Selected strike is not available in the current option chain — refresh and try again"})
        leg = row.get("ce" if opt == "CE" else "pe") or {}
        try:
            manual_px = float(body.get("price") or 0)
        except Exception:
            manual_px = 0.0
        premium = manual_px if manual_px > 0 else float(leg.get("ltp") or 0)
        if premium <= 0:
            return self._send(200, {"Status": False, "message": "No tradable premium for this strike (LTP is 0) — pick another strike"})
        try:
            target = max(0.0, float(body.get("target_points") or 0))
            sl = max(0.0, float(body.get("sl_points") or 0))
        except Exception:
            target, sl = 0.0, 0.0
        strike = float(row["strike"])
        exp_used = str(payload.get("expiry") or expiry_in or "")
        qty = float(lots * lot_size)
        now = ist_now()
        now_str = now.strftime("%Y-%m-%d %H:%M:%S")
        try:
            ex_tag = datetime.strptime(exp_used, "%d-%b-%Y").strftime("%d%b%y").upper()
        except Exception:
            ex_tag = re.sub(r"[^A-Za-z0-9]", "", exp_used.upper())[:7]
        contract = "%s %s %s %s" % (sym, ex_tag, ("%g" % strike), opt)
        spot = float(payload.get("spot") or payload.get("underlying") or 0)
        uname = user["username"]
        want_live = bool(get_setting("engine_live_exec", "0") == "1" and _live_trading_active(user) and (user["account_type"] or "live") != "demo")
        notes = {"manual": True, "underlying": sym, "strike": strike, "option_type": opt, "expiry": exp_used,
                 "entry_spot": spot, "lots": lots, "lot_size": lot_size, "entry_prem": premium,
                 "oc_source": payload.get("source"), "feed_ts": payload.get("feed_timestamp"), "contract": contract}
        conn = db()
        if want_live:
            brow = conn.execute("SELECT * FROM broker_accounts WHERE username=?", (uname,)).fetchone()
            if not (brow and brow["connected"]):
                want_live = False
        cur = conn.execute("""INSERT INTO positions (username, script_id, strategy_family, strategy_name, symbol, exchange, trade_type, qty, entry_price,
                              entry_time, exit_time_plan, target, sl, status, execution_mode, group_name, notes, last_price, last_pnl, created_at, updated_at)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                           (uname, None, "Manual Option", "Option Chain", sym, "NFO", side, qty, round(premium, 2), now_str, "",
                            target, sl, "OPEN", "Live Trade" if want_live else "Mock Trade", "Manual", json.dumps(notes), round(premium, 2), 0, now_str, now_str))
        pid = cur.lastrowid
        res = _engine_execute_order(conn, uname, sym, "NFO", side, qty, round(premium, 2), want_live, now_str, position_id=pid,
                                    strategy_name="Option Chain", token=str(body.get("token") or ""), trading_symbol=contract,
                                    underlying=sym, instrument="OPTION", expiry=exp_used, strike=strike, option_type=opt)
        notes.update({"entry_order": res.get("order_id"), "entry_mode": res.get("mode"), "entry_msg": res.get("message"),
                      "entry_token": str(res.get("security_id") or "")})
        conn.execute("UPDATE positions SET broker_order_id=?, broker_name=?, notes=? WHERE id=?",
                     (res.get("order_id") or "", res.get("broker_name") or "", json.dumps(notes), pid))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or uname, user["role"].capitalize(), "Manual %s %d lot(s) %s @ %.2f (%s)" % (side, lots, contract, premium, res.get("mode") or "PAPER"), now_str))
        conn.commit()
        pos = conn.execute("SELECT * FROM positions WHERE id=?", (pid,)).fetchone()
        posd = self._pos_public(pos, random.Random())
        conn.close()
        return self._send(200, {"Status": True, "message": "%s %d lot(s) %s @ %.2f — %s (%s)" % (side, lots, contract, premium, "LIVE" if res.get("mode") == "LIVE" else "Paper", res.get("order_id") or "-"),
                                "position_id": pid, "contract": contract, "premium": premium, "qty": qty, "expiry": exp_used,
                                "chain_source": payload.get("source"), "order": {"order_id": res.get("order_id"), "mode": res.get("mode"), "message": res.get("message"), "fallback_reason": res.get("fallback_reason")},
                                "position": posd})

    # ========================================================================
    # Trade Response (broker JSON fields) + real order-book reconciliation
    # ========================================================================
    def api_trade_responses(self, query, user):
        conn = db()
        req_user = (query.get("username") or [""])[0].strip() or None
        allowed = self._trade_scope(conn, user, req_user)
        rows = conn.execute("SELECT * FROM trade_responses ORDER BY id DESC").fetchall()
        conn.close()
        out = [_tr_public(r) for r in rows if allowed is None or r["username"] in allowed]
        stat_f = (query.get("stat") or [""])[0].strip().lower()
        src_f = (query.get("source") or [""])[0].strip().lower()
        q = (query.get("q") or [""])[0].strip().lower()
        if stat_f in ("ok", "accepted"):
            out = [r for r in out if r["stat"] == "Ok"]
        elif stat_f in ("rejected", "error"):
            out = [r for r in out if r["stat"] != "Ok"]
        elif stat_f == "unmatched":
            out = [r for r in out if not r["matched"]]
        if src_f:
            out = [r for r in out if str(r.get("source") or "").lower() == src_f]
        if q:
            out = [r for r in out if q in ("%s %s %s %s %s" % (r.get("nOrdNo"), r.get("username"), r.get("symbol"), r.get("strategy"), r.get("message"))).lower()]
        summary = {"total": len(out), "accepted": sum(1 for r in out if r["stat"] == "Ok"),
                   "rejected": sum(1 for r in out if r["stat"] != "Ok"), "matched": sum(1 for r in out if r["matched"])}
        return self._send(200, {"Status": True, "Data": out, "summary": summary})

    def api_reconciliation(self, query, user):
        date_f = normalize_date((query.get("date") or [""])[0])
        conn = db()
        req_user = (query.get("username") or [""])[0].strip() or None
        allowed = self._trade_scope(conn, user, req_user)
        orders = [row_dict(r) for r in conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()]
        resps = [row_dict(r) for r in conn.execute("SELECT * FROM trade_responses ORDER BY id DESC").fetchall()]
        conn.close()
        if allowed is not None:
            orders = [o for o in orders if o["username"] in allowed]
            resps = [r for r in resps if r["username"] in allowed]
        if date_f:
            orders = [o for o in orders if str(o.get("created_at") or "")[:10] == date_f]
            resps = [r for r in resps if str(r.get("created_at") or "")[:10] == date_f]
        pub_resps = [_tr_public(r) for r in resps]
        by_ord = {}
        for r in pub_resps:
            for k in (r.get("nOrdNo"), r.get("order_no"), r.get("nord_no")):
                if k:
                    by_ord.setdefault(str(k), []).append(r)
        used = set()
        rows = []
        n_order_only = n_resp_only = n_mismatch = 0
        for o in orders:
            oid = str(o.get("broker_order_id") or "")
            cand = []
            if oid:
                cand = [r for r in by_ord.get(oid, []) if r.get("username") == o.get("username") and r.get("id") not in used]
            matched = False
            reason = ""
            resp = cand[0] if cand else None
            if resp:
                used.add(resp.get("id"))
                try:
                    rq = float(resp.get("qty") or 0); oq = float(o.get("quantity") or 0)
                    rp = float(resp.get("price") if resp.get("price") not in (None, "") else (o.get("filled_price") or 0))
                    op = float(o.get("filled_price") or o.get("price") or 0)
                except Exception:
                    rq = rp = oq = op = 0.0
                if resp.get("stat") != "Ok" or not resp.get("matched"):
                    reason = "Broker rejected the order (%s)" % (resp.get("message") or resp.get("stat"))
                elif abs(rq - oq) > 0.001:
                    reason = "Quantity mismatch: platform %g vs broker %g" % (oq, rq)
                    n_mismatch += 1
                elif op > 0 and abs(rp - op) / op > 0.02:
                    reason = "Price mismatch: platform %.2f vs broker %.2f" % (op, rp)
                    n_mismatch += 1
                else:
                    matched = True
            else:
                reason = "No broker response found for platform order"
                n_order_only += 1
            rows.append({"key": "order-%s" % o.get("id"), "source": "platform", "order_id": o.get("id"), "username": o.get("username"),
                         "order_no": oid or "-", "broker": o.get("broker_name") or resp.get("broker_name") if resp else (o.get("broker_name") or ""),
                         "symbol": o.get("trading_symbol") or o.get("symbol"), "exchange": o.get("exchange"), "side": o.get("transaction_type"),
                         "qty": o.get("quantity"), "price": o.get("filled_price") or o.get("price"), "mode": o.get("mode"), "order_status": o.get("status"),
                         "broker_status": (resp or {}).get("stat") or ("Missing" if not resp else "-"), "matched": matched, "reason": reason,
                         "created_at": o.get("created_at"), "response": resp, "response_id": (resp or {}).get("id")})
        for r in pub_resps:
            if r.get("id") in used:
                continue
            legacy = (not r.get("source") or r.get("source") == "legacy") and r.get("matched")
            if legacy:
                matched, reason = True, "Legacy broker record reconciled (no platform order row)"
            else:
                matched, reason = False, "Broker response has no matching platform order"
                n_resp_only += 1
            rows.append({"key": "resp-%s" % r.get("id"), "source": "broker", "order_id": None, "username": r.get("username"),
                         "order_no": r.get("nOrdNo") or r.get("order_no") or "-", "broker": r.get("broker_name") or "",
                         "symbol": r.get("symbol"), "exchange": r.get("exchange"), "side": r.get("side") or "",
                         "qty": r.get("qty"), "price": r.get("price"), "mode": "", "order_status": "Broker-only",
                         "broker_status": r.get("stat"), "matched": matched, "reason": reason, "created_at": r.get("created_at"),
                         "response": r, "response_id": r.get("id")})
        rows.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
        matched_count = sum(1 for x in rows if x["matched"])
        return self._send(200, {"Status": True, "rows": rows, "generated_at": ist_now().strftime("%Y-%m-%d %H:%M:%S"),
                                "summary": {"total": len(rows), "matched": matched_count, "unmatched": len(rows) - matched_count,
                                            "platform_orders": len(orders), "broker_responses": len(pub_resps),
                                            "order_only": n_order_only, "response_only": n_resp_only, "value_mismatch": n_mismatch,
                                            "matched_value": round(sum(float(x.get("price") or 0) * float(x.get("qty") or 0) for x in rows if x["matched"]), 2)}})

    def api_match_position(self, body, user):
        req_user = str(body.get("username") or "").strip() or None
        conn = db()
        allowed = self._trade_scope(conn, user, req_user)
        positions = [row_dict(r) for r in conn.execute("SELECT * FROM positions ORDER BY CASE status WHEN 'OPEN' THEN 0 ELSE 1 END, id DESC LIMIT 300").fetchall()]
        if allowed is not None:
            positions = [p for p in positions if p["username"] in allowed]
        order_rows = [row_dict(r) for r in conn.execute("SELECT * FROM orders").fetchall()]
        conn.close()
        by_pos = {}
        for o in order_rows:
            if o.get("position_id") is not None:
                by_pos.setdefault(o["position_id"], []).append(o)
        checks = []
        for p in positions:
            ords = by_pos.get(p["id"], [])
            filled = [o for o in ords if str(o.get("status") or "").upper() == "COMPLETE"]
            buys = sum(float(o.get("quantity") or 0) for o in filled if str(o.get("transaction_type") or "").upper() == "BUY")
            sells = sum(float(o.get("quantity") or 0) for o in filled if str(o.get("transaction_type") or "").upper() == "SELL")
            net = round(buys - sells, 4)
            qty = float(p.get("qty") or 0)
            sign = 1 if str(p.get("trade_type") or "BUY").upper() == "BUY" else -1
            issues = []
            if p.get("status") == "OPEN":
                expected = round(sign * qty, 4)
                if not filled:
                    issues.append("No filled orders for open position")
                elif abs(net - expected) > 0.001:
                    issues.append("Net filled qty %g does not match open position (%s %g)" % (net, p.get("trade_type"), qty))
            else:
                expected = 0.0
                if not filled:
                    issues.append("No filled orders found for closed position")
                elif abs(net) > 0.001:
                    issues.append("Closed position still has net filled qty %g" % net)
            checks.append({"position_id": p["id"], "username": p["username"], "strategy": p["strategy_name"], "family": p["strategy_family"],
                           "symbol": p["symbol"], "trade_type": p["trade_type"], "qty": qty, "status": p["status"],
                           "entry_price": p.get("entry_price"), "exit_price": p.get("exit_price"), "pnl": p.get("pnl"),
                           "orders": len(filled), "net_qty": net, "expected_net": expected, "matched": len(issues) == 0,
                           "issue": "; ".join(issues)})
        broker_checks = []
        if body.get("check_broker"):
            targets = [req_user] if req_user else sorted({p["username"] for p in positions})
            for un in targets[:5]:
                if not un:
                    continue
                if allowed is not None and un not in allowed:
                    continue
                conn = db()
                brow = conn.execute("SELECT * FROM broker_accounts WHERE username=?", (un,)).fetchone()
                conn.close()
                if not brow:
                    broker_checks.append({"username": un, "status": "unavailable", "message": "No broker account saved"})
                    continue
                res = _brokers.positions(brow["broker_name"], _broker_row_plain(brow))
                if not res.get("ok"):
                    broker_checks.append({"username": un, "broker": brow["broker_name"], "status": "unavailable", "message": res.get("message") or "Broker positions unavailable"})
                    continue
                raw = res.get("data")
                items = []
                if isinstance(raw, dict):
                    items = raw.get("data") if isinstance(raw.get("data"), list) else (raw.get("net") or raw.get("positions") or [])
                elif isinstance(raw, list):
                    items = raw
                bmap = {}
                for it in items if isinstance(items, list) else []:
                    if not isinstance(it, dict):
                        continue
                    sym = str(it.get("tradingSymbol") or it.get("tradingsymbol") or it.get("symbol") or it.get("trading_symbol") or "").upper()
                    try:
                        nq = float(it.get("netQty") if it.get("netQty") is not None else (it.get("netqty") if it.get("netqty") is not None else (it.get("net_qty") if it.get("net_qty") is not None else (it.get("quantity") or 0))))
                    except Exception:
                        nq = 0.0
                    base = sym.split()[0] if sym else ""
                    if base:
                        bmap[base] = bmap.get(base, 0.0) + nq
                pmap = {}
                for p in positions:
                    if p["username"] == un and p["status"] == "OPEN":
                        sign = 1 if str(p["trade_type"]).upper() == "BUY" else -1
                        base = str(p.get("symbol") or "").upper().split(" ")[0]
                        pmap[base] = pmap.get(base, 0.0) + sign * float(p.get("qty") or 0)
                mism = []
                for k in sorted(set(bmap.keys()) | set(pmap.keys())):
                    bq, pq = bmap.get(k, 0.0), pmap.get(k, 0.0)
                    if bq == 0 and pq == 0:
                        continue
                    if abs(bq - pq) > 0.001:
                        mism.append({"symbol": k, "platform_qty": pq, "broker_qty": bq})
                broker_checks.append({"username": un, "broker": brow["broker_name"], "status": "ok" if not mism else "mismatch",
                                      "broker_positions": len(items), "mismatches": mism,
                                      "message": "Broker positions match platform open positions" if not mism else "%d symbol(s) differ from broker" % len(mism)})
        summary = {"total": len(checks), "matched": sum(1 for c in checks if c["matched"]), "mismatched": sum(1 for c in checks if not c["matched"]),
                   "open_checks": sum(1 for c in checks if c["status"] == "OPEN"), "closed_checks": sum(1 for c in checks if c["status"] == "CLOSED"),
                   "broker_checked": len(broker_checks), "broker_ok": sum(1 for b in broker_checks if b["status"] == "ok")}
        try:
            conn = db()
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(), "MatchPosition check: %d matched, %d mismatched, %d broker check(s)" % (summary["matched"], summary["mismatched"], len(broker_checks)), ist_now().strftime("%Y-%m-%d %H:%M:%S")))
            conn.commit(); conn.close()
        except Exception:
            pass
        return self._send(200, {"Status": True, "rows": checks, "broker_checks": broker_checks, "summary": summary,
                                "message": "MatchPosition: %d matched, %d mismatched of %d position(s)" % (summary["matched"], summary["mismatched"], summary["total"])})

    # ========================================================================
    # Q&A and Report Bug
    # ========================================================================
    def _qa_scope(self, conn, user):
        if user["role"] == "user":
            return {user["username"]}
        if user["role"] == "subadmin":
            mine = {r["username"] for r in conn.execute("SELECT username FROM users WHERE subadmin_id=?", (user["id"],)).fetchall()}
            return mine | {user["username"]}
        return None

    def api_qa_list(self, query, user):
        conn = db()
        allowed = self._qa_scope(conn, user)
        rows = conn.execute("SELECT * FROM qa_threads ORDER BY id DESC").fetchall()
        conn.close()
        out = [dict(row_dict(r), **{"display_name": ""}) for r in rows if allowed is None or r["username"] in allowed]
        return self._send(200, {"Status": True, "Data": out, "summary": {
            "total": len(out), "open": sum(1 for r in out if r["status"] == "Open"),
            "answered": sum(1 for r in out if r["status"] == "Answered"), "closed": sum(1 for r in out if r["status"] == "Closed")}})

    def api_qa_create(self, body, user):
        subject = str(body.get("subject") or "").strip()
        message = str(body.get("message") or "").strip()
        category = str(body.get("category") or "General").strip()[:40]
        if len(subject) < 3:
            return self._send(200, {"Status": False, "message": "Subject must be at least 3 characters"})
        if len(message) < 5:
            return self._send(200, {"Status": False, "message": "Question must be at least 5 characters"})
        conn = db()
        cur = conn.execute("INSERT INTO qa_threads (username, subject, category, message, status, created_at) VALUES (?,?,?,?,?,?)",
                           (user["username"], subject[:160], category, message[:4000], "Open", ist_now().strftime("%Y-%m-%d %H:%M:%S")))
        qid = cur.lastrowid
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Asked Q&A #%d: %s" % (qid, subject[:80]), _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Question submitted — support will answer soon", "id": qid})

    def api_qa_answer(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        qid = body.get("id")
        answer = str(body.get("answer") or "").strip()
        status = str(body.get("status") or "Answered")
        conn = db()
        row = conn.execute("SELECT * FROM qa_threads WHERE id=?", (qid,)).fetchone()
        if not row:
            conn.close(); return self._send(404, {"Status": False, "message": "Question not found"})
        if len(answer) < 2 and status != "Closed":
            conn.close(); return self._send(200, {"Status": False, "message": "Write an answer first"})
        if status not in ("Open", "Answered", "Closed"):
            status = "Answered"
        conn.execute("UPDATE qa_threads SET answer=?, answered_by=?, answered_at=?, status=? WHERE id=?",
                     (answer[:5000], user["name"] or user["username"], ist_now().strftime("%Y-%m-%d %H:%M:%S"), status, qid))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Answered Q&A #%s (%s)" % (qid, status), _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Q&A updated"})

    def api_bugs_list(self, query, user):
        conn = db()
        allowed = self._qa_scope(conn, user)
        rows = conn.execute("SELECT * FROM bug_reports ORDER BY id DESC").fetchall()
        conn.close()
        out = [row_dict(r) for r in rows if allowed is None or r["username"] in allowed]
        return self._send(200, {"Status": True, "Data": out, "summary": {
            "total": len(out), "open": sum(1 for r in out if r["status"] in ("Open", "In Progress")),
            "resolved": sum(1 for r in out if r["status"] in ("Resolved", "Closed"))}})

    def api_bug_create(self, body, user):
        title = str(body.get("title") or "").strip()
        desc = str(body.get("description") or "").strip()
        if len(title) < 3:
            return self._send(200, {"Status": False, "message": "Bug title must be at least 3 characters"})
        if len(desc) < 5:
            return self._send(200, {"Status": False, "message": "Describe the bug in a few words"})
        sev = str(body.get("severity") or "Medium")
        if sev not in ("Low", "Medium", "High", "Critical"):
            sev = "Medium"
        now = ist_now().strftime("%Y-%m-%d %H:%M:%S")
        conn = db()
        cur = conn.execute("INSERT INTO bug_reports (username, title, module, severity, description, steps, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
                           (user["username"], title[:160], str(body.get("module") or "Panel")[:60], sev, desc[:4000], str(body.get("steps") or "")[:3000], "Open", now, now))
        bid = cur.lastrowid
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Reported bug #%d: %s" % (bid, title[:80]), _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Bug reported — thank you!", "id": bid})

    def api_bug_update(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        bid = body.get("id")
        status = str(body.get("status") or "In Progress")
        if status not in ("Open", "In Progress", "Resolved", "Closed"):
            status = "In Progress"
        resolution = str(body.get("resolution") or "").strip()
        conn = db()
        row = conn.execute("SELECT * FROM bug_reports WHERE id=?", (bid,)).fetchone()
        if not row:
            conn.close(); return self._send(404, {"Status": False, "message": "Bug report not found"})
        conn.execute("UPDATE bug_reports SET status=?, resolution=?, updated_at=? WHERE id=?",
                     (status, resolution[:3000], ist_now().strftime("%Y-%m-%d %H:%M:%S"), bid))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Updated bug #%s -> %s" % (bid, status), _now(0)))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Bug report updated"})

    # ========================================================================
    # Panel Track advanced: limits, Add Panel, Start/Stop Data, live push
    # ========================================================================
    PANEL_NUM_FIELDS = ("cash_fund", "lot", "trade_per_day", "trade_count", "max_profit", "max_loss", "running_trade_limit")

    def api_panels(self, query, user):
        conn = db()
        allowed = self._trade_scope(conn, user)
        rows = conn.execute("SELECT * FROM panels ORDER BY id").fetchall()
        open_counts = {r["username"]: r["n"] for r in conn.execute("SELECT username, COUNT(*) n FROM positions WHERE status='OPEN' GROUP BY username").fetchall()}
        conn.close()
        out = []
        for r in rows:
            if allowed is not None and r["username"] not in allowed:
                continue
            d = row_dict(r)
            for k, dv in (("cash_fund", 100000.0), ("lot", 1), ("trade_per_day", 5), ("trade_count", 5), ("max_profit", 2500.0),
                          ("max_loss", 1500.0), ("running_trade_limit", 1), ("exit_day", "15:15:00"), ("as_status", "On"),
                          ("strategy_tag", ""), ("segment", "NIFTY"), ("running_trade", 0)):
                if d.get(k) is None:
                    d[k] = dv
            d["open_trades"] = int(open_counts.get(d["username"], 0))
            out.append(d)
        return self._send(200, {"Status": True, "Data": out, "data_feed": get_setting("data_feed", "Active"),
                                "panel_version": int(float(get_setting("panel_version", "1") or 1))})

    def api_panel_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        username = str(body.get("username") or "").strip()
        conn = db()
        u = conn.execute("SELECT * FROM users WHERE username=? AND role='user'", (username,)).fetchone()
        if not u:
            conn.close(); return self._send(200, {"Status": False, "message": "Client username not found"})
        if conn.execute("SELECT id FROM panels WHERE username=?", (username,)).fetchone():
            conn.close(); return self._send(200, {"Status": False, "message": "A panel already exists for this client"})
        plan = conn.execute("SELECT name FROM plans WHERE id=?", (u["plan_id"],)).fetchone()
        def num(k, dv, cast=float):
            try:
                return cast(float(body.get(k))) if body.get(k) not in (None, "") else dv
            except Exception:
                return dv
        panel = {
            "username": username, "plan": (plan["name"] if plan else "-"), "trading_status": str(body.get("trading_status") or "On"),
            "admin_status": str(body.get("admin_status") or "On"), "running_trade": 0, "trade_per_day": num("trade_per_day", 5, int),
            "max_profit": num("max_profit", 2500.0), "max_loss": num("max_loss", 1500.0), "notes": str(body.get("notes") or "Panel created"),
            "cash_fund": num("cash_fund", 100000.0), "lot": num("lot", 1, int), "trade_count": num("trade_count", 5, int),
            "exit_day": str(body.get("exit_day") or "15:15:00"), "as_status": str(body.get("as_status") or "On"),
            "strategy_tag": str(body.get("strategy_tag") or ""), "segment": str(body.get("segment") or "NIFTY"),
            "running_trade_limit": num("running_trade_limit", 1, int), "updated_at": ist_now().strftime("%Y-%m-%d %H:%M:%S"),
        }
        cols = list(panel.keys())
        cur = conn.execute("INSERT INTO panels (%s) VALUES (%s)" % (", ".join(cols), ",".join("?" for _ in cols)), [panel[c] for c in cols])
        pid = cur.lastrowid
        try:
            _sync_client_lot(conn, username, panel["lot"])
        except Exception:
            pass
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Added panel for @%s" % username, _now(0)))
        conn.commit(); conn.close()
        v = bump_panel_version()
        return self._send(200, {"Status": True, "message": "Panel added for @" + username, "id": pid, "panel_version": v})

    def api_panel_update(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        pid = body.get("id")
        conn = db()
        row = conn.execute("SELECT * FROM panels WHERE id=?", (pid,)).fetchone()
        if not row:
            conn.close(); return self._send(404, {"Status": False, "message": "Panel not found"})
        old_lot = None
        if "lot" in body and body.get("lot") not in (None, ""):
            try:
                old_lot = int(round(float(row["lot"] or 1)))
            except Exception:
                old_lot = None
        sets, vals = [], []
        for f in self.PANEL_NUM_FIELDS + ("running_trade",):
            if f in body and body[f] not in (None, ""):
                try:
                    v = float(body[f])
                    if f == "lot":
                        v = max(1, min(100, int(round(v))))
                    sets.append(f + "=?"); vals.append(int(v) if f in ("lot", "trade_per_day", "trade_count", "running_trade_limit", "running_trade") else v)
                except Exception:
                    pass
        for f in ("trading_status", "admin_status", "notes", "exit_day", "as_status", "strategy_tag", "segment"):
            if f in body and body[f] is not None:
                sets.append(f + "=?"); vals.append(str(body[f]))
        if sets:
            sets.append("updated_at=?"); vals.append(ist_now().strftime("%Y-%m-%d %H:%M:%S")); vals.append(pid)
            conn.execute("UPDATE panels SET %s WHERE id=?" % ", ".join(sets), vals)
            if "lot" in body and body.get("lot") not in (None, ""):
                try:
                    _sync_client_lot(conn, row["username"], body.get("lot"), old_lot=old_lot)
                except Exception:
                    pass
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (user["name"] or user["username"], user["role"].capitalize(), "Updated panel @%s" % row["username"], _now(0)))
            conn.commit()
        conn.close()
        v = bump_panel_version()
        return self._send(200, {"Status": True, "message": "Panel updated", "panel_version": v})

    def api_panel_delete(self, body, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        pid = body.get("id") or (query.get("id") or [None])[0]
        conn = db()
        row = conn.execute("SELECT * FROM panels WHERE id=?", (pid,)).fetchone()
        if not row:
            conn.close(); return self._send(404, {"Status": False, "message": "Panel not found"})
        conn.execute("DELETE FROM panels WHERE id=?", (pid,))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Deleted panel @%s" % row["username"], _now(0)))
        conn.commit(); conn.close()
        v = bump_panel_version()
        return self._send(200, {"Status": True, "message": "Panel deleted", "panel_version": v})

    def api_panel_data_feed(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        st = str(body.get("state") or body.get("data_feed") or "").strip()
        if st in ("On", "Start", "Start Data", "1", "true", "Active"):
            val = "Active"
        elif st in ("Off", "Stop", "Stop Data", "0", "false", "Stopped"):
            val = "Stopped"
        else:
            return self._send(200, {"Status": False, "message": "State must be Active or Stopped"})
        set_setting("data_feed", val)
        v = bump_panel_version()
        conn = db()
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), ("Started" if val == "Active" else "Stopped") + " Data feed (all panels)", ist_now().strftime("%Y-%m-%d %H:%M:%S")))
        conn.commit(); conn.close()
        return self._send(200, {"Status": True, "message": "Data feed " + val, "data_feed": val, "panel_version": v})

    # ========================================================================
    # Report exports (PDF / XLSX) — PNG is generated client-side
    # ========================================================================
    def _send_download(self, data, filename, mime):
        try:
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Disposition", 'attachment; filename="%s"' % filename.replace('"', ""))
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
        except Exception:
            pass

    def api_export(self, body, user):
        kind = str(body.get("type") or "trades").lower()
        fmt = str(body.get("format") or "pdf").lower()
        if fmt not in ("pdf", "xlsx"):
            return self._send(200, {"Status": False, "message": "format must be pdf or xlsx"})
        title, subtitle, lines, rows, base = "Report", "", [], [], "report"
        if kind == "rows":
            title = str(body.get("title") or "Report")[:120]
            subtitle = str(body.get("subtitle") or "")[:250]
            cols = [str(c) for c in (body.get("columns") or [])]
            data_rows = body.get("rows") or []
            if not cols:
                return self._send(200, {"Status": False, "message": "No columns to export"})
            rows = [cols] + [[("" if v is None else v) for v in r] for r in data_rows[:5000]]
            lines = ["## " + title] + (["" + subtitle] if subtitle else []) + [""] + [" | ".join(str(c) for c in cols)] + ["-" * 100] + [" | ".join(str(v if v is not None else "") for v in r) for r in rows[1:]]
            base = re.sub(r"[^A-Za-z0-9_-]+", "_", title)[:40] or "report"
        elif kind == "trades":
            if user["role"] not in ("admin", "superadmin", "subadmin", "user"):
                return self._send(403, {"Status": False, "message": "Not allowed"})
            fam = str(body.get("family") or body.get("MainStrategy") or "All")
            frm = normalize_date(body.get("from") or body.get("From_date") or "")
            to = normalize_date(body.get("to") or body.get("To_date") or "")
            req_user = body.get("username") or body.get("Username") or None
            f_seg = str(body.get("segment") or body.get("Segment") or "").strip()
            f_tag = str(body.get("strategy_tag") or body.get("StrategyTag") or "").strip()
            f_lot = str(body.get("lot") or body.get("Lot") or "").strip()
            f_ds = str(body.get("data_source") or body.get("DataSource") or "").strip()
            f_idx = str(body.get("index") or body.get("Index") or "").strip()
            f_mode = str(body.get("trade_mode") or body.get("TradeMode") or "").strip().lower()
            f_commodity_only = str(body.get("commodity_only") or body.get("CommodityOnly") or "").strip().lower() in ("1", "true", "yes", "on")
            f_exclude_commodity = str(body.get("exclude_commodity") or body.get("ExcludeCommodity") or "").strip().lower() in ("1", "true", "yes", "on")
            conn = db()
            allowed = self._trade_scope(conn, user, req_user)
            trs = [row_dict(r) for r in conn.execute("SELECT * FROM trades WHERE COALESCE(is_test,0)=0 ORDER BY created_at DESC, id DESC").fetchall()]
            conn.close()
            if allowed is not None:
                trs = [t for t in trs if t["username"] in allowed]
            def _exp_match(t):
                if frm and str(t.get("created_at") or "")[:10] < frm:
                    return False
                if to and str(t.get("created_at") or "")[:10] > to:
                    return False
                if fam not in ("", "All", "AllUser") and t.get("strategy_family") != fam:
                    return False
                if not t.get("contract_symbol"):
                    t.update(derive_trade_contract(t))
                lots = float(t.get("lots") or t.get("quantity") or 1)
                lot_size_exp = float(t.get("lot_size") or 1) or 1.0
                lots_count_exp = lots / lot_size_exp if lot_size_exp > 0 else lots
                emode = "live" if str(t.get("execution_mode") or "").lower().startswith("live") else "mock"
                if f_seg and f_seg not in ("ALL", "All") and t.get("segment") != f_seg:
                    return False
                if f_tag and f_tag not in ("All",) and t.get("strategy_tag") != f_tag:
                    return False
                if f_lot and f_lot not in ("All",):
                    try:
                        if abs(lots_count_exp - float(f_lot)) > 1e-6:
                            return False
                    except Exception:
                        pass
                if f_ds and f_ds not in ("All",) and t.get("data_source") != f_ds:
                    return False
                if f_idx and f_idx not in ("All",) and t.get("index_name") != f_idx:
                    return False
                if f_mode and f_mode not in ("all",) and emode != f_mode:
                    return False
                _is_com = is_commodity_trade_row(t)
                if f_commodity_only and not _is_com:
                    return False
                if f_exclude_commodity and _is_com:
                    return False
                return True
            trs = [t for t in trs if _exp_match(t)]
            cols = ["#", "Contract", "Underlying", "Segment", "Lots", "Lot Size", "Strategy", "Strategy Tag", "Index", "Data Source",
                    "Date", "Family", "Type", "Entry Time", "Entry", "Exit Time", "Exit", "Live Price", "Live P&L", "PnL", "PnL %", "Exit Reason", "Mode"]
            rows = [cols]
            tot = 0.0
            for i, t in enumerate(trs, 1):
                lf = trade_live_fields(t)
                tot += float(t.get("pnl") or 0)
                _lots_v = float(t.get("lots") or t.get("quantity") or 1)
                _ls_v = float(t.get("lot_size") or 1) or 1.0
                lots_count_exp = _lots_v / _ls_v if _ls_v > 0 else _lots_v
                rows.append([i, t.get("contract_symbol"), t.get("symbol"), t.get("segment"), round(lots_count_exp, 4), t.get("lot_size"),
                             t.get("strategy_name"), t.get("strategy_tag"), t.get("index_name"), t.get("data_source"),
                             str(t.get("created_at") or "")[:10], t.get("strategy_family"), t.get("trade_type"),
                             t.get("entry_time"), t.get("entry_price"), t.get("exit_time"), t.get("exit_price"),
                             lf["live_price"], lf["live_pnl"], t.get("pnl"), lf["pnl_pct"], t.get("exit_reason"), t.get("execution_mode")])
            title = "Trade History - %s" % (f_seg or fam or "All")
            bits = [x for x in [frm or "start", to or "today", f_seg, f_tag, f_ds, f_idx, ("Lot " + str(f_lot)) if f_lot else "", f_mode.title() if f_mode and f_mode != "all" else ""] if x]
            subtitle = " | ".join(bits) + " | Trades: %d | Net PnL: Rs %.2f" % (len(trs), tot)
            lines = ["## Summary", "Trades: %d    Net PnL: Rs %.2f    Filters: %s" % (len(trs), tot, " | ".join(bits)), "",
                     " | ".join(cols), "-" * 110]
            for r in rows[1:]:
                lines.append(" | ".join(str(x if x is not None else "") for x in r))
            base = "TradeHistory_%s_%s" % (re.sub(r"[^A-Za-z0-9]+", "_", (f_seg or fam or "All"))[:16], (to or TODAY))
        elif kind == "backtest":
            bid = body.get("backtest_id")
            conn = db()
            b = conn.execute("SELECT * FROM backtests WHERE id=?", (bid,)).fetchone()
            conn.close()
            if not b:
                return self._send(404, {"Status": False, "message": "Backtest result not found"})
            if user["role"] not in ("admin", "superadmin") and b["username"] != user["username"]:
                return self._send(403, {"Status": False, "message": "Not allowed"})
            res = _parse_json_field(b["result"], {}) or {}
            s = res.get("summary") or {}
            cfg = res.get("config") or _parse_json_field(b["config"], {}) or {}
            title = "Backtest Report - %s %s" % (b["strategy_name"], b["symbol"])
            subtitle = "%s to %s | %s | %s" % (cfg.get("from_date", ""), cfg.get("to_date", ""), res.get("data_source", "simulated"), str(b["created_at"] or "")[:16])
            cols = ["#", "Date", "Symbol", "Direction", "Underlying", "Entry", "Exit", "PnL", "PnL %", "Reason"]
            rows = [cols]
            for i, t in enumerate(res.get("trades") or [], 1):
                rows.append([i, t.get("date"), t.get("symbol"), t.get("direction"), t.get("underlying_price"), t.get("entry_price"),
                             t.get("exit_price"), t.get("pnl"), t.get("pnl_pct"), t.get("reason")])
            lines = ["## Summary",
                     "Net Profit: Rs %.2f    ROI: %.2f%%    Win Rate: %.2f%%    Trades: %d" % (float(s.get("net_profit") or 0), float(s.get("roi_pct") or 0), float(s.get("win_rate") or 0), int(s.get("total_trades") or 0)),
                     "Capital: Rs %.2f    Max Drawdown: Rs %.2f (%.2f%%)    Sharpe: %.2f    Calmar: %.2f    Benchmark ROI: %.2f%%" % (
                         float(s.get("capital") or cfg.get("capital") or 0), abs(float(s.get("max_drawdown") or 0)), float(s.get("max_drawdown_pct") or 0),
                         float(s.get("sharpe_ratio") or 0), float(s.get("calmar_ratio") or 0), float(s.get("benchmark_roi_pct") or 0)),
                     "Data: " + str(res.get("data_note") or res.get("data_source") or "-"), "", " | ".join(cols), "-" * 100]
            for r in rows[1:]:
                lines.append(" | ".join(str(x if x is not None else "") for x in r))
            base = "Backtest_%s_%s_%s" % (re.sub(r"[^A-Za-z0-9]+", "_", b["strategy_name"])[:20], b["symbol"], b["id"])
        elif kind == "ai":
            if user["role"] not in ("admin", "superadmin"):
                return self._send(403, {"Status": False, "message": "Admin privileges required"})
            jid = body.get("job_id")
            conn = db()
            j = conn.execute("SELECT * FROM ai_research WHERE id=?", (jid,)).fetchone()
            conn.close()
            if not j:
                return self._send(404, {"Status": False, "message": "AI research job not found"})
            job = row_dict(j)
            title = "AI Research - %s" % (job.get("symbol") or "")
            subtitle = "%s | %s | %s | %s" % (job.get("skill"), job.get("provider"), job.get("model"), job.get("status"))
            lines = ["## Question", str(job.get("question") or ""), "", "## Research Report", str(job.get("answer") or "(no answer)").replace("\r", ""), "", "## Metadata",
                     "Job #%s | Symbol: %s | Status: %s | Created: %s" % (job.get("id"), job.get("symbol"), job.get("status"), job.get("created_at"))]
            try:
                srcs = json.loads(job.get("sources") or "[]")
            except Exception:
                srcs = []
            if srcs:
                lines.append("## Sources")
                for s in srcs:
                    if isinstance(s, dict):
                        lines.append("[%s] %s" % (s.get("n") or "", s.get("label") or s.get("source") or s.get("tool") or ""))
            rows = [["Field", "Value"], ["Job ID", job.get("id")], ["Symbol", job.get("symbol")], ["Skill", job.get("skill")],
                    ["Provider", job.get("provider")], ["Model", job.get("model")], ["Status", job.get("status")],
                    ["Created", job.get("created_at")], ["Question", job.get("question")], ["", ""], ["Answer", ""]]
            for ln in str(job.get("answer") or "").split("\n"):
                rows.append(["", ln])
            base = "AI_Research_%s_%s" % (re.sub(r"[^A-Za-z0-9]+", "_", str(job.get("symbol") or "job"))[:20], job.get("id"))
        else:
            return self._send(200, {"Status": False, "message": "Unknown export type"})
        if fmt == "xlsx":
            data = _exports.make_xlsx(rows, sheet_name=title)
            mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            ext = "xlsx"
        else:
            data = _exports.make_pdf(title, lines, subtitle=subtitle)
            mime = "application/pdf"
            ext = "pdf"
        return self._send_download(data, base + "." + ext, mime)

    # ========================================================================
    # Account pages (profile, password, service report, script logs,
    # transaction requests, copy trading, master account, my funds)
    # ========================================================================
    def _client_ip(self):
        try:
            peer = self.client_address[0]
        except Exception:
            peer = ""
        # Behind a local reverse proxy (Nginx/Caddy) use the forwarded client address.
        if peer in ("127.0.0.1", "::1"):
            try:
                xff = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
                xri = (self.headers.get("X-Real-IP") or "").strip()
                if xff:
                    return xff[:64]
                if xri:
                    return xri[:64]
            except Exception:
                pass
        return peer

    def _account_profile_payload(self, conn, uid, token=None):
        u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if not u:
            return None
        plan = conn.execute("SELECT * FROM plans WHERE id=?", (u["plan_id"],)).fetchone() if u["plan_id"] else None
        tags = [r["name"] for r in conn.execute("SELECT t.name FROM user_tags ut JOIN strategy_tags t ON t.id=ut.tag_id WHERE ut.user_id=?", (uid,)).fetchall()]
        sub = conn.execute("SELECT username FROM users WHERE id=?", (u["subadmin_id"],)).fetchone() if u["subadmin_id"] else None
        sess = conn.execute("SELECT created_at, expires_at, last_seen, ip FROM sessions WHERE token=?", (token,)).fetchone() if token else None
        d = user_public_full(u)
        d.update({"created_at": u["created_at"], "tags": tags, "plan_name": plan["name"] if plan else "—",
                  "plan_price": float(plan["price"]) if plan else 0, "plan_days": int(plan["duration_days"]) if plan else 0,
                  "subadmin_name": sub["username"] if sub else "—",
                  "session_expires_at": sess["expires_at"] if sess else "", "session_created_at": sess["created_at"] if sess else "",
                  "session_ip": sess["ip"] if sess else ""})
        return d

    def api_profile_get(self, user, query):
        conn = db()
        d = self._account_profile_payload(conn, user["id"], getattr(self, "_current_token", None))
        conn.close()
        return self._send(200, {"Status": True, "Data": d})

    def api_profile_update(self, body, user):
        name = str(body.get("name") or "").strip()
        email = str(body.get("email") or "").strip()
        phone = str(body.get("phone") or "").strip()
        if len(name) < 2 or len(name) > 80:
            return self._send(200, {"Status": False, "message": "Full name must be 2-80 characters"})
        if email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
            return self._send(200, {"Status": False, "message": "Enter a valid email address"})
        if len(phone) > 20:
            return self._send(200, {"Status": False, "message": "Phone number is too long"})
        conn = db()
        conn.execute("UPDATE users SET name=?, email=?, phone=? WHERE id=?", (name, email, phone, user["id"]))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (name, user["role"].capitalize(), "Updated profile details", _now(0)))
        conn.commit()
        d = self._account_profile_payload(conn, user["id"], getattr(self, "_current_token", None))
        conn.close()
        return self._send(200, {"Status": True, "message": "Profile updated successfully", "Data": d})

    def api_change_password(self, body, user):
        cur = str(body.get("current_password") or "")
        new = str(body.get("new_password") or "")
        conn = db()
        u = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        if not u or not verify_password(cur, u["password"]):
            conn.close()
            return self._send(200, {"Status": False, "message": "Current password is incorrect"})
        prob = password_problem(new)
        if prob:
            conn.close()
            return self._send(200, {"Status": False, "message": prob})
        if verify_password(new, u["password"]):
            conn.close()
            return self._send(200, {"Status": False, "message": "New password must be different from the current password"})
        conn.execute("UPDATE users SET password=?, must_change_password=0 WHERE id=?", (hash_password(new), u["id"]))
        tok = getattr(self, "_current_token", None)
        if tok:
            conn.execute("DELETE FROM sessions WHERE user_id=? AND token<>?", (u["id"], tok))
        else:
            conn.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (u["name"] or u["username"], u["role"].capitalize(), "Changed account password", _ist_now_s(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Password changed successfully — other sessions were signed out"})

    # ---------- Forgot / Reset password (public, rate-limited) ----------
    def api_forgot_password(self, body):
        ident = str(body.get("identifier") or body.get("username") or body.get("email") or "").strip()
        if not ident:
            return self._send(200, {"Status": False, "message": "Enter your username or email address"})
        ip = self._client_ip()
        key = "forgot:" + ip
        cnt, retry = rate_limit_count(key, 900)
        if cnt >= 3:
            return self._send(429, {"Status": False, "status": False, "message": "Too many reset requests. Try again in %d seconds." % retry, "retry_after": retry})
        try:
            ttl_min = max(5, min(60, int(float(get_setting("reset_code_ttl_minutes", "15") or 15))))
        except Exception:
            ttl_min = 15
        generic = "If an account matches that username or email, a password reset code has been sent. It expires in %d minutes." % ttl_min
        conn = db()
        try:
            u = conn.execute("SELECT * FROM users WHERE lower(username)=lower(?) OR lower(COALESCE(email,''))=lower(?)", (ident, ident)).fetchone()
            rate_limit_hit(key, 900)
            if not u:
                return self._send(200, {"Status": True, "message": generic, "expires_in_minutes": ttl_min})
            code = "%06d" % (100000 + secrets.randbelow(900000))
            now = ist_now()
            exp_s = (now + timedelta(minutes=ttl_min)).strftime("%Y-%m-%d %H:%M:%S")
            conn.execute("UPDATE password_resets SET used=1 WHERE username=? AND used=0", (u["username"],))
            conn.execute("INSERT INTO password_resets (username, code_hash, expires_at, used, attempts, created_at, ip, code_enc) VALUES (?,?,?,?,?,?,?,?)",
                         (u["username"], hash_password(code), exp_s, 0, 0, now.strftime("%Y-%m-%d %H:%M:%S"), ip, _encrypt_secret(code)))
            company = get_setting("company_name", COMPANY) or COMPANY
            sent, err = False, ""
            if (u["email"] or "").strip() and (get_setting("smtp_host", "") or "").strip():
                text = ("Hello %s,\n\nYour %s password reset code is: %s\nIt expires in %d minutes. If you did not request this, ignore this email.\n\n%s Support"
                        % (u["name"] or u["username"], company, code, ttl_min, company))
                try:
                    sent, err = _smtp_send(u["email"], "[%s] Password reset code" % company, text, kind="password_reset")
                except Exception as e:
                    sent, err = False, str(e)
            if not sent:
                # Never return the code in the HTTP API response. Server operators can read it from the server log.
                print("[password-reset] %s (%s) reset code: %s (valid %d min; email %s)" % (
                    u["username"], u["role"], code, ttl_min, "failed: " + str(err) if err else "not configured"), flush=True)
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (u["name"] or u["username"], u["role"].capitalize(), "Requested password reset code", now.strftime("%Y-%m-%d %H:%M:%S")))
            conn.commit()
            return self._send(200, {"Status": True, "delivery": "email" if sent else "manual", "message": generic, "expires_in_minutes": ttl_min})
        finally:
            conn.close()

    def api_reset_password(self, body):
        ident = str(body.get("identifier") or body.get("username") or body.get("email") or "").strip()
        code = str(body.get("code") or "").strip()
        new = str(body.get("new_password") or "")
        confirm = str(body.get("confirm_password") if body.get("confirm_password") is not None else new)
        if not ident or not code:
            return self._send(200, {"Status": False, "message": "Username, reset code and new password are required"})
        prob = password_problem(new)
        if prob:
            return self._send(200, {"Status": False, "message": prob})
        if new != confirm:
            return self._send(200, {"Status": False, "message": "New password and confirmation do not match"})
        ip = self._client_ip()
        key = "reset:%s:%s" % (ip, ident.lower())
        cnt, retry = rate_limit_count(key, 900)
        if cnt >= 8:
            return self._send(429, {"Status": False, "status": False, "message": "Too many reset attempts. Try again in %d seconds." % retry, "retry_after": retry})
        conn = db()
        try:
            generic_fail = "Invalid or expired reset code — request a new code"
            u = conn.execute("SELECT * FROM users WHERE lower(username)=lower(?) OR lower(COALESCE(email,''))=lower(?)", (ident, ident)).fetchone()
            if not u:
                rate_limit_hit(key, 900)
                return self._send(200, {"Status": False, "message": generic_fail})
            r = conn.execute("SELECT * FROM password_resets WHERE username=? AND used=0 ORDER BY id DESC LIMIT 1", (u["username"],)).fetchone()
            if not r:
                return self._send(200, {"Status": False, "message": generic_fail})
            now = ist_now()
            try:
                expired = datetime.strptime(str(r["expires_at"])[:19], "%Y-%m-%d %H:%M:%S") < now
            except Exception:
                expired = True
            if expired:
                conn.execute("UPDATE password_resets SET used=1 WHERE id=?", (r["id"],)); conn.commit()
                return self._send(200, {"Status": False, "message": "Reset code has expired — request a new code"})
            if int(r["attempts"] or 0) >= 5:
                conn.execute("UPDATE password_resets SET used=1 WHERE id=?", (r["id"],)); conn.commit()
                return self._send(200, {"Status": False, "message": "Too many wrong attempts — request a new code"})
            if not verify_password(code, r["code_hash"]):
                conn.execute("UPDATE password_resets SET attempts=COALESCE(attempts,0)+1 WHERE id=?", (r["id"],)); conn.commit()
                rate_limit_hit(key, 900)
                return self._send(200, {"Status": False, "message": generic_fail})
            conn.execute("UPDATE users SET password=?, must_change_password=0 WHERE id=?", (hash_password(new), u["id"]))
            conn.execute("UPDATE password_resets SET used=1 WHERE id=?", (r["id"],))
            conn.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (u["name"] or u["username"], u["role"].capitalize(), "Reset password via verification code", now.strftime("%Y-%m-%d %H:%M:%S")))
            conn.commit()
            return self._send(200, {"Status": True, "message": "Password reset successfully — sign in with your new password"})
        finally:
            conn.close()

    def api_tx_requests_all(self, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = [row_dict(r) for r in conn.execute("SELECT tr.*, u.name AS user_name FROM transaction_requests tr LEFT JOIN users u ON u.username=tr.username ORDER BY tr.id DESC LIMIT 300").fetchall()]
        conn.close()
        return self._send(200, {"Status": True, "Data": rows, "summary": {"total": len(rows), "pending": sum(1 for r in rows if r["status"] == "Pending")}})

    def api_tx_request_review(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        rid = body.get("id")
        status = str(body.get("status") or "")
        if status not in ("Approved", "Rejected"):
            return self._send(200, {"Status": False, "message": "Status must be Approved or Rejected"})
        rnote = str(body.get("review_note") or "").strip()[:400]
        conn = db()
        r = conn.execute("SELECT * FROM transaction_requests WHERE id=?", (rid,)).fetchone()
        if not r:
            conn.close(); return self._send(404, {"Status": False, "message": "Request not found"})
        if r["status"] != "Pending":
            conn.close(); return self._send(200, {"Status": False, "message": "Request already " + str(r["status"])})
        u = conn.execute("SELECT * FROM users WHERE username=?", (r["username"],)).fetchone()
        now = _ist_now_s(0)
        if status == "Approved" and u:
            amt = float(r["amount"] or 0)
            if r["request_type"] == "Deposit":
                conn.execute("UPDATE users SET wallet = COALESCE(wallet,0) + ? WHERE id=?", (amt, u["id"]))
                conn.execute("INSERT INTO wallet_transactions (user_id, username, amount, note, created_at) VALUES (?,?,?,?,?)",
                             (u["id"], u["username"], amt, "Deposit request #%s approved (%s)" % (rid, user["username"]), now))
            elif r["request_type"] == "Withdraw":
                if float(u["wallet"] or 0) < amt:
                    conn.close(); return self._send(200, {"Status": False, "message": "Insufficient wallet balance — client has %s" % fmt_money_safe(float(u["wallet"] or 0))})
                conn.execute("UPDATE users SET wallet = COALESCE(wallet,0) - ? WHERE id=?", (amt, u["id"]))
                conn.execute("INSERT INTO wallet_transactions (user_id, username, amount, note, created_at) VALUES (?,?,?,?,?)",
                             (u["id"], u["username"], -amt, "Withdraw request #%s approved (%s)" % (rid, user["username"]), now))
        conn.execute("UPDATE transaction_requests SET status=?, review_note=?, reviewed_by=?, updated_at=? WHERE id=?", (status, rnote, user["username"], now, rid))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "%s transaction request #%s (%s)" % (status, rid, r["username"]), now))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Request #%s %s" % (rid, status.lower())})

    # ========================================================================
    # Auth: Signup + Subscription payments (Razorpay / manual UPI / free plan)
    # ========================================================================
    def api_register(self, body):
        name = str(body.get("name") or "").strip()[:80]
        username = str(body.get("username") or "").strip().lower()
        password = str(body.get("password") or "")
        email = str(body.get("email") or "").strip()
        phone = str(body.get("phone") or "").strip()[:20]
        plan_id = body.get("plan_id")
        if not username or not password:
            return self._send(200, {"Status": False, "message": "Username and password are required"})
        if not USERNAME_RE.match(username):
            return self._send(200, {"Status": False, "message": "Username must be 3-30 characters — letters, numbers, dot, dash or underscore only (no spaces)"})
        prob = password_problem(password)
        if prob:
            return self._send(200, {"Status": False, "message": prob})
        if email and not EMAIL_RE.match(email):
            return self._send(200, {"Status": False, "message": "Enter a valid email address"})
        ip = self._client_ip()
        rl_key = "register:" + (ip or "unknown")
        cnt, retry = rate_limit_count(rl_key, 3600)
        if cnt >= 5:
            return self._send(429, {"Status": False, "status": False, "message": "Too many signup attempts. Try again in %d seconds." % retry, "retry_after": retry})
        rate_limit_hit(rl_key, 3600)
        conn = db()
        try:
            if conn.execute("SELECT id FROM users WHERE lower(username)=?", (username,)).fetchone():
                return self._send(200, {"Status": False, "message": "This username is already taken"})
            plan = None
            try:
                plan = conn.execute("SELECT * FROM plans WHERE id=?", (plan_id,)).fetchone()
            except Exception:
                plan = None
            if not plan:
                return self._send(200, {"Status": False, "message": "Please choose a subscription plan"})
            price = float(plan["price"] or 0)
            cur = conn.execute("INSERT INTO users (username,password,name,role,email,phone,subadmin_id,plan_id,account_type,service_end,live_trading,ip_address,wallet,created_at,must_change_password) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                               (username, hash_password(password), name or username.title(), "user", email, phone, None, plan["id"], "live",
                                None, 0, ip or "127.0.0.1", 0, _now(0), 0))
            uid = cur.lastrowid
            u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if price <= 0:
                # activate_subscription adds the plan duration once (base = TODAY when service_end is empty)
                new_end = activate_subscription(conn, u, plan, note="Free plan on signup", by=username)
                conn.execute("INSERT INTO payments (username, plan_id, plan_name, amount, gateway, status, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
                             (username, plan["id"], plan["name"], 0, "free", "PAID", "Activated till " + new_end, _now(0), _now(0)))
            conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                         (u["name"] or username, "User", "Signed up — chose plan: " + plan["name"], _now(0)))
            token, exp_s = create_session(conn, uid, ip or "")
            conn.commit()
            u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            d = user_public_full(u)
            return self._send(200, {"Status": True, "status": True,
                                    "message": "Account created — choose a subscription to activate your panel" if d["subscription_required"] else "Account created — free plan activated",
                                    "token": token, "user": d, "requires_payment": bool(d["subscription_required"]),
                                    "session_expires_at": exp_s, "redirect": "#/user/subscribe" if d["subscription_required"] else "#/user/dashboard"})
        finally:
            conn.close()

    def _payment_config_bits(self):
        conn = db()
        st = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM settings").fetchall()}
        conn.close()
        kid = (st.get("razorpay_key_id") or "").strip()
        ksec = (st.get("razorpay_key_secret") or "").strip()
        return {"razorpay_key_id": kid, "razorpay_key_secret": ksec,
                "razorpay_enabled": bool(kid and ksec),
                "upi_id": (st.get("upi_id") or "").strip(),
                "payment_note": (st.get("payment_note") or "").strip(),
                "company_name": st.get("company_name") or COMPANY}

    def api_payment_info(self, user):
        c = self._payment_config_bits()
        return self._send(200, {"Status": True, "razorpay_enabled": c["razorpay_enabled"],
                                "razorpay_key_id": c["razorpay_key_id"] if c["razorpay_enabled"] else "",
                                "upi_id": c["upi_id"], "payment_note": c["payment_note"],
                                "company_name": c["company_name"], "today": TODAY})

    def api_payment_config_get(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        c = self._payment_config_bits()
        masked = ""
        if c["razorpay_key_secret"]:
            s = c["razorpay_key_secret"]
            masked = (s[:3] + "…" + s[-3:]) if len(s) > 8 else "••••••"
        return self._send(200, {"Status": True, "razorpay_key_id": c["razorpay_key_id"],
                                "razorpay_secret_set": bool(c["razorpay_key_secret"]), "razorpay_secret_masked": masked,
                                "razorpay_enabled": c["razorpay_enabled"], "upi_id": c["upi_id"], "payment_note": c["payment_note"]})

    def api_payment_config_save(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        st = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM settings").fetchall()}
        clear = str(body.get("clear_razorpay") or "") == "1"
        kid = str(body.get("razorpay_key_id") if body.get("razorpay_key_id") is not None else st.get("razorpay_key_id", "")).strip()
        ksec = str(body.get("razorpay_key_secret") or "").strip() or (st.get("razorpay_key_secret", "") if not clear else "")
        if clear:
            kid, ksec = "", ""
        upi = str(body.get("upi_id") if body.get("upi_id") is not None else st.get("upi_id", "")).strip()
        note = str(body.get("payment_note") if body.get("payment_note") is not None else st.get("payment_note", "")).strip()
        for k, v in (("razorpay_key_id", kid), ("razorpay_key_secret", ksec), ("upi_id", upi), ("payment_note", note)):
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)", (k, v))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Updated payment settings", _now(0)))
        conn.commit()
        conn.close()
        enabled = bool(kid and ksec)
        return self._send(200, {"Status": True, "message": "Payment settings saved — Razorpay " + ("enabled" if enabled else "not enabled (manual UPI mode)"),
                                "razorpay_enabled": enabled, "upi_id": upi})

    def _razorpay_request(self, method, path, payload=None):
        kid = get_setting("razorpay_key_id")
        ksec = get_setting("razorpay_key_secret")
        if not (kid and ksec):
            return None, "Razorpay keys are not configured"
        base = (os.environ.get("RAZORPAY_API_BASE") or "https://api.razorpay.com/v1").rstrip("/")
        auth = _base64.b64encode((kid + ":" + ksec).encode()).decode()
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        req = _urllib_request.Request(base + path, data=data, method=method,
                                      headers={"Authorization": "Basic " + auth, "Content-Type": "application/json",
                                               "User-Agent": "AriesPanel/1.0"})
        try:
            with _urllib_request.urlopen(req, timeout=15) as r:
                return json.loads(r.read().decode("utf-8", "replace")), None
        except _urllib_error.HTTPError as e:
            try:
                eb = json.loads(e.read().decode("utf-8", "replace"))
            except Exception:
                eb = {}
            msg = ""
            if isinstance(eb, dict):
                err = eb.get("error")
                msg = err.get("description") if isinstance(err, dict) else ""
            return None, msg or ("Razorpay HTTP " + str(e.code))
        except Exception as e:
            return None, "Razorpay error: " + str(e)

    def api_payment_order(self, body, user):
        plan_id = body.get("plan_id")
        conn = db()
        plan = conn.execute("SELECT * FROM plans WHERE id=?", (plan_id,)).fetchone() if plan_id else None
        conn.close()
        if not plan:
            return self._send(200, {"Status": False, "message": "Plan not found"})
        price = float(plan["price"] or 0)
        if price <= 0:
            return self._send(200, {"Status": False, "message": "This plan is free — activate it directly"})
        cfg = self._payment_config_bits()
        if not cfg["razorpay_enabled"]:
            return self._send(200, {"Status": False, "manual": True,
                                    "message": "Online payment gateway is not configured yet — pay via UPI and notify the admin to activate your plan.",
                                    "upi_id": cfg["upi_id"], "payment_note": cfg["payment_note"],
                                    "amount": price, "plan_id": plan["id"], "plan_name": plan["name"]})
        amount_paise = int(round(price * 100))
        receipt = ("rcpt_" + user["username"][:14] + "_" + str(int(_time.time())))[:40]
        order, err = self._razorpay_request("POST", "/orders", {"amount": amount_paise, "currency": "INR", "receipt": receipt,
                                                                "notes": {"plan": plan["name"], "username": user["username"]}})
        if err or not order or not order.get("id"):
            return self._send(200, {"Status": False, "message": err or "Could not create Razorpay order"})
        conn = db()
        cur = conn.execute("INSERT INTO payments (username, plan_id, plan_name, amount, gateway, gateway_order_id, status, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                           (user["username"], plan["id"], plan["name"], price, "razorpay", order["id"], "CREATED", "", _now(0), _now(0)))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], "User", "Started Razorpay payment for " + plan["name"], _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "order_id": order["id"], "amount": int(order.get("amount") or amount_paise),
                                "amount_rupees": price, "currency": order.get("currency") or "INR", "key_id": cfg["razorpay_key_id"],
                                "plan_id": plan["id"], "plan_name": plan["name"], "name": user["name"] or user["username"],
                                "email": user["email"] or "", "phone": user["phone"] or "", "payment_row": cur.lastrowid})

    def api_payment_verify(self, body, user):
        order_id = str(body.get("razorpay_order_id") or "").strip()
        payment_id = str(body.get("razorpay_payment_id") or "").strip()
        signature = str(body.get("razorpay_signature") or "").strip()
        req_plan_id = body.get("plan_id")
        ksec = get_setting("razorpay_key_secret")
        if not (order_id and payment_id and signature and ksec):
            return self._send(200, {"Status": False, "message": "Missing payment verification details"})
        conn = db()
        try:
            pay = conn.execute("SELECT * FROM payments WHERE gateway_order_id=?", (order_id,)).fetchone()
            if not pay:
                return self._send(200, {"Status": False, "message": "Payment order not found — create the order from the Plans page first"})
            if user["role"] == "user" and pay["username"] != user["username"]:
                return self._send(200, {"Status": False, "message": "Not allowed"})
            if str(pay["status"] or "").upper() == "PAID":
                return self._send(200, {"Status": False, "message": "This payment was already verified — plan already activated"})
            if conn.execute("SELECT id FROM payments WHERE gateway_payment_id=? AND id<>?", (payment_id, pay["id"])).fetchone():
                return self._send(200, {"Status": False, "message": "This payment id was already used for another order"})
            if req_plan_id not in (None, ""):
                try:
                    if req_plan_id is not None and int(float(req_plan_id)) != int(pay["plan_id"] or 0):
                        return self._send(200, {"Status": False, "message": "Plan does not match the payment order"})
                except Exception:
                    return self._send(200, {"Status": False, "message": "Plan does not match the payment order"})
            expected = _hmac.new(ksec.encode("utf-8"), (order_id + "|" + payment_id).encode("utf-8"), _hashlib.sha256).hexdigest()
            if not _hmac.compare_digest(expected, signature):
                conn.execute("UPDATE payments SET status='FAILED', gateway_payment_id=?, note=?, updated_at=? WHERE id=?",
                             (payment_id, "Signature verification failed", _now(0), pay["id"]))
                conn.commit()
                return self._send(200, {"Status": False, "message": "Payment verification failed — signature mismatch"})
            plan = conn.execute("SELECT * FROM plans WHERE id=?", (pay["plan_id"],)).fetchone()
            u = conn.execute("SELECT * FROM users WHERE username=?", (pay["username"],)).fetchone()
            if not plan or not u:
                return self._send(200, {"Status": False, "message": "Plan or user not found for this order"})
            try:
                paid_amt = float(pay["amount"] or 0)
                plan_amt = float(plan["price"] or 0)
            except Exception:
                paid_amt, plan_amt = 0.0, 0.0
            if plan_amt > 0 and paid_amt + 0.01 < plan_amt:
                return self._send(200, {"Status": False, "message": "Paid amount does not match the plan price"})
            cur = conn.execute("UPDATE payments SET status='PAID', gateway_payment_id=?, note=?, updated_at=? WHERE id=? AND status<>'PAID'",
                               (payment_id, "Verifying payment", _now(0), pay["id"]))
            if cur.rowcount != 1:
                return self._send(200, {"Status": False, "message": "This payment was already processed"})
            new_end = activate_subscription(conn, u, plan, note="Razorpay " + payment_id, by=u["username"])
            conn.execute("UPDATE payments SET note=?, updated_at=? WHERE id=?", ("Activated till " + new_end, _now(0), pay["id"]))
            conn.commit()
            return self._send(200, {"Status": True, "message": "Payment successful — " + plan["name"] + " activated till " + new_end,
                                    "service_end": new_end, "plan": plan["name"], "payment_id": payment_id})
        finally:
            conn.close()

    def api_subscribe_free(self, body, user):
        if user["role"] != "user":
            return self._send(200, {"Status": False, "message": "Only client accounts can subscribe"})
        plan_id = body.get("plan_id")
        conn = db()
        try:
            plan = conn.execute("SELECT * FROM plans WHERE id=?", (plan_id,)).fetchone() if plan_id else None
            if not plan:
                return self._send(200, {"Status": False, "message": "Plan not found"})
            if float(plan["price"] or 0) > 0:
                return self._send(200, {"Status": False, "message": "This plan requires payment"})
            u = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            if conn.execute("SELECT id FROM payments WHERE username=? AND gateway='free' LIMIT 1", (u["username"],)).fetchone():
                return self._send(200, {"Status": False, "message": "The free plan can only be activated once per account — please choose a paid plan."})
            new_end = activate_subscription(conn, u, plan, note="Free plan activated", by=u["username"])
            conn.execute("INSERT INTO payments (username, plan_id, plan_name, amount, gateway, status, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
                         (u["username"], plan["id"], plan["name"], 0, "free", "PAID", "Activated till " + new_end, _now(0), _now(0)))
            conn.commit()
            u2 = conn.execute("SELECT * FROM users WHERE id=?", (u["id"],)).fetchone()
            return self._send(200, {"Status": True, "message": plan["name"] + " activated till " + new_end,
                                    "service_end": new_end, "user": user_public_full(u2)})
        finally:
            conn.close()

    def api_payment_history(self, user):
        conn = db()
        if user["role"] in ("admin", "superadmin"):
            rows = conn.execute("SELECT * FROM payments ORDER BY id DESC LIMIT 100").fetchall()
        else:
            rows = conn.execute("SELECT * FROM payments WHERE username=? ORDER BY id DESC LIMIT 50", (user["username"],)).fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})

    def api_payments(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = conn.execute("SELECT * FROM payments ORDER BY id DESC LIMIT 150").fetchall()
        conn.close()
        items = [row_dict(r) for r in rows]
        paid = [x for x in items if x.get("status") == "PAID"]
        summary = {"total_collected": round(sum(float(x.get("amount") or 0) for x in paid), 2),
                   "paid_count": len(paid),
                   "pending_count": len([x for x in items if x.get("status") in ("CREATED", "PENDING")]),
                   "failed_count": len([x for x in items if x.get("status") == "FAILED"])}
        return self._send(200, {"Status": True, "Data": items, "summary": summary})

    # ========================================================================
    # Admin: AI Research (TradingAgents)
    # ========================================================================
    def _ai_status_payload(self):
        cfg = _ai_config()
        cli = _ai_cli_info()
        envf = _read_env_file()
        key = cfg.get("key") or ""
        masked = ""
        if key:
            masked = (key[:4] + "…" + key[-4:]) if len(key) > 10 else "••••••"
        providers = []
        for k, v in AI_PROVIDER_KEYS.items():
            saved_key = _ai_key_for_provider(k, envf)
            providers.append({
                "key": k, "label": v[1], "key_env": v[0],
                "suggestions": AI_MODEL_SUGGESTIONS.get(k, []),
                "default_model": (AI_MODEL_SUGGESTIONS.get(k) or [""])[0],
                "key_saved": bool(saved_key),
                "key_hint": ((saved_key[:4] + "…" + saved_key[-4:]) if len(saved_key) > 10 else ("••••••" if saved_key else "")),
            })
        return {
            "Status": True, "cli": cli, "configured": bool(cli.get("available") and cfg.get("configured")),
            "provider": cfg.get("provider") or "",
            "provider_label": AI_PROVIDER_KEYS.get(cfg.get("provider") or "", ("", ""))[1],
            "key_env": cfg.get("key_var") or "", "key_set": bool(key), "key_masked": masked,
            "model": cfg.get("model") or "", "base_url": cfg.get("base_url") or "",
            "reasoning": cfg.get("reasoning") or "", "time_limit": cfg.get("time_limit") or "5m",
            "env_file": AI_ENV_PATH,
            "repo_url": "https://github.com/tauricresearch/tradingagents",
            "providers": providers,
            "skills": [{"key": k, "label": v[0], "hint": v[1].replace("{symbol}", "<symbol>")}
                       for k, v in AI_SKILLS.items()],
        }

    def api_ai_status(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        return self._send(200, self._ai_status_payload())

    def api_ai_config(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        provider = str(body.get("provider") or "").strip().lower()
        if provider not in AI_PROVIDER_KEYS:
            return self._send(200, {"Status": False, "message": "Please choose a valid AI provider"})
        old = _ai_config()
        key = str(body.get("api_key") or "").strip()
        model = str(body.get("model") or "").strip()
        base_url = str(body.get("base_url") or "").strip().rstrip("/")
        reasoning = str(body.get("reasoning") or "").strip().lower()
        time_limit = str(body.get("time_limit") or "5m").strip()
        if reasoning not in ("", "none", "minimal", "low", "medium", "high", "xhigh", "max"):
            reasoning = ""
        key_var = AI_PROVIDER_KEYS[provider][0]
        envf = _read_env_file()
        if not key:
            key = _ai_key_for_provider(provider, envf)
        if provider == "openai-compatible":
            if not base_url:
                return self._send(200, {"Status": False, "message": "Base URL is required for an OpenAI-compatible server (e.g. http://localhost:11434/v1)"})
            if not model:
                return self._send(200, {"Status": False, "message": "Model name is required for an OpenAI-compatible server"})
            if model.lower().startswith("openai-compatible/"):
                model = model[len("openai-compatible/"):]
        else:
            if not key:
                return self._send(200, {"Status": False, "message": "API key is required for " + AI_PROVIDER_KEYS[provider][1]})
        envf["AI_PROVIDER"] = provider
        if key:
            envf[key_var] = key
        if model:
            envf["TRADINGAGENTS_MODEL"] = model
        else:
            envf.pop("TRADINGAGENTS_MODEL", None)
        if provider == "openai-compatible":
            envf["TRADINGAGENTS_BASE_URL"] = base_url
        else:
            envf.pop("TRADINGAGENTS_BASE_URL", None)
        if reasoning:
            envf["AI_REASONING"] = reasoning
        else:
            envf.pop("AI_REASONING", None)
        envf["AI_TIME_LIMIT"] = time_limit or "5m"
        _write_env_file(envf)
        payload = self._ai_status_payload()
        payload["message"] = "AI settings saved — " + AI_PROVIDER_KEYS[provider][1] + " configured"
        return self._send(200, payload)

    def api_ai_run(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        cli = _ai_cli_info()
        if not cli.get("available"):
            return self._send(200, {"Status": False, "message": "TradingAgents CLI is not available on the server"})
        cfg, cfg_err = _ai_run_config(body)
        if cfg_err:
            return self._send(200, {"Status": False, "message": cfg_err})
        symbol = str(body.get("symbol") or "").strip()
        skill = str(body.get("skill") or "full-analysis").strip()
        if skill not in AI_SKILLS:
            skill = "full-analysis"
        question = str(body.get("question") or "").strip()
        if len(question) > 4000:
            return self._send(200, {"Status": False, "message": "Question is too long (max 4000 characters)"})
        if skill == "custom" and not question:
            return self._send(200, {"Status": False, "message": "Please type your research question"})
        if skill != "custom" and not symbol:
            return self._send(200, {"Status": False, "message": "Please enter a symbol (e.g. ^NSEI, RELIANCE.NS, AAPL)"})
        prompt = _ai_build_prompt(skill, symbol, question)
        limit = str(body.get("time_limit") or cfg.get("time_limit") or "5m").strip()
        conn = db()
        cur = conn.execute("INSERT INTO ai_research (username, symbol, skill, question, status, model, provider, created_at) VALUES (?,?,?,?,?,?,?,?)",
                           (user["username"], symbol or "-", skill, prompt, "RUNNING", cfg.get("model_display") or cfg.get("model") or "provider default", cfg.get("provider") or "", _now(0)))
        jid = cur.lastrowid
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), ("Started TradingAgents research #%s (%s %s)" % (jid, skill, symbol)).strip(), _now(0)))
        conn.commit()
        conn.close()
        _threading.Thread(target=_ai_run_job, args=(jid, prompt, cfg, limit), daemon=True).start()
        return self._send(200, {"Status": True, "message": "TradingAgents research started — it will appear in the Jobs list", "id": jid})

    def _ai_job_public(self, r, full=False):
        d = {"id": r["id"], "username": r["username"], "symbol": r["symbol"], "skill": r["skill"],
             "skill_label": (AI_SKILLS.get(r["skill"]) or ("Custom question", ""))[0],
             "question": r["question"] or "", "status": r["status"], "model": r["model"] or "",
             "provider": r["provider"] or "", "error": r["error"] or "", "exit_code": r["exit_code"],
             "duration_ms": r["duration_ms"], "input_tokens": r["input_tokens"], "output_tokens": r["output_tokens"],
             "created_at": r["created_at"], "completed_at": r["completed_at"]}
        try:
            src = json.loads(r["sources"] or "[]")
        except Exception:
            src = []
        d["sources_count"] = len(src) if isinstance(src, list) else 0
        if full:
            d["sources"] = src if isinstance(src, list) else []
            d["answer"] = r["answer"] or ""
            try:
                ev = json.loads(r["events"] or "[]")
            except Exception:
                ev = []
            if not isinstance(ev, list):
                ev = []
            d["events_count"] = len(ev)
            agents = []
            for e in ev:
                if isinstance(e, dict) and e.get("type") == "agent.started":
                    lab = e.get("label") or e.get("agent") or "Agent"
                    if lab not in agents:
                        agents.append(lab)
            d["agents"] = agents[:10]
        return d

    def api_ai_jobs(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = conn.execute("SELECT * FROM ai_research ORDER BY id DESC LIMIT 80").fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [self._ai_job_public(r) for r in rows]})

    def api_ai_result(self, jid, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        row = conn.execute("SELECT * FROM ai_research WHERE id=?", (jid,)).fetchone()
        conn.close()
        if not row:
            return self._send(404, {"Status": False, "message": "Research job not found"})
        return self._send(200, {"Status": True, "job": self._ai_job_public(row, full=True)})

    def api_ai_delete(self, jid, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        row = conn.execute("SELECT * FROM ai_research WHERE id=?", (jid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Research job not found"})
        if row["status"] == "RUNNING":
            conn.close()
            return self._send(200, {"Status": False, "message": "Job is still running — wait for it to finish"})
        conn.execute("DELETE FROM ai_research WHERE id=?", (jid,))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Research job deleted"})

    def api_ai_to_signal(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        job_id = body.get("job_id")
        tsymbol = str(body.get("tsymbol") or "").strip().upper()
        if not tsymbol:
            return self._send(200, {"Status": False, "message": "Symbol is required"})
        ttype = str(body.get("ttype") or "BUY").strip().upper()
        if ttype not in ("BUY", "SELL"):
            ttype = "BUY"
        segment = str(body.get("segment") or "NFO").strip()
        strategy_tag = str(body.get("strategy_tag") or "AI Research").strip() or "AI Research"
        status = str(body.get("status") or "Not Executed").strip()
        try:
            entry_price = float(body.get("entry_price") or 0)
            sl = float(body.get("sl") or 0)
            target = float(body.get("target") or 0)
        except Exception:
            return self._send(200, {"Status": False, "message": "Entry, SL and Target must be numbers"})
        conn = db()
        note = ("TradingAgents AI Research #" + str(job_id)) if job_id else "TradingAgents AI Research"
        conn.execute("INSERT INTO signals (segment, tsymbol, strategy_tag, ttype, entry_time, entry_price, status, sl, target, username, exit_time, expirydate, optiontype, price, data_source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                     (segment, tsymbol, strategy_tag, ttype, _now(0), entry_price, status, sl, target, user["username"],
                      "", body.get("expirydate") or "", body.get("optiontype") or "", entry_price, note))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), "Added AI signal %s (%s) from research #%s" % (tsymbol, ttype, job_id), _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Signal added for " + tsymbol + " (" + ttype + ")"})

    # ========================================================================
    # Admin: Vibe Trading (HKUDS/Vibe-Trading GitHub repo integration)
    # ========================================================================
    def _vt_status_payload(self):
        cfg = _vt_config()
        cli = _vt_cli_info()
        key = cfg.get("key") or ""
        masked = ((key[:4] + "…" + key[-4:]) if len(key) > 10 else ("••••••" if key else ""))
        providers = []
        for p in VT_PROVIDERS:
            providers.append({
                "name": p.get("name"), "key": p.get("name"), "label": p.get("label") or p.get("name"),
                "api_key_env": p.get("api_key_env") or "", "base_url_env": p.get("base_url_env") or "",
                "default_model": p.get("default_model") or "", "default_base_url": p.get("default_base_url") or "",
                "api_key_required": bool(p.get("api_key_required", True)),
                "auth_type": p.get("auth_type") or "", "login_command": p.get("login_command") or "",
                "suggestions": p.get("model_options") or ([p.get("default_model")] if p.get("default_model") else []),
            })
        return {
            "Status": True,
            "cli": {"available": bool(cli.get("available")), "version": cli.get("version") or "",
                    "path": cli.get("path") or "", "dir": cli.get("dir") or ""},
            "configured": bool(cli.get("available") and cfg.get("configured")),
            "provider": cfg.get("provider") or "", "provider_label": cfg.get("provider_label") or "",
            "model": cfg.get("model") or "", "base_url": cfg.get("base_url") or "",
            "reasoning": cfg.get("reasoning") or "", "timeout": cfg.get("timeout") or 300,
            "max_iter": cfg.get("max_iter") or 25, "key_set": bool(key), "key_masked": masked,
            "env_file": VT_ENV_PATH, "home": VT_HOME, "repo_url": VT_REPO_URL,
            "providers": providers, "sample_prompts": VT_SAMPLE_PROMPTS,
            "reasoning_choices": list(VT_REASONING_CHOICES),
        }

    def api_vt_status(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        return self._send(200, self._vt_status_payload())

    def api_vt_config(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        cfg, err = _vt_save_config(body)
        if err:
            return self._send(200, {"Status": False, "message": err})
        payload = self._vt_status_payload()
        payload["message"] = "Vibe Trading AI settings saved — %s · %s" % (cfg.get("provider_label") or cfg.get("provider"), cfg.get("model"))
        return self._send(200, payload)

    def api_vt_test(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        if body.get("provider"):
            cfg, err = _vt_save_config(body)
            if err:
                return self._send(200, {"Status": False, "message": err})
            payload = self._vt_status_payload()
        else:
            cfg = _vt_config()
            payload = {}
        cli = _vt_cli_info()
        if not cli.get("available"):
            return self._send(200, {"Status": False, "message": "Vibe-Trading CLI is not installed on this server"})
        if not cfg.get("configured"):
            return self._send(200, {"Status": False, "message": "AI provider is not configured — choose a provider, model and API key first."})
        prompt = "Reply with exactly: VIBE_TRADING_OK. Do not call any tools."
        cmd = list(cli.get("cmd") or []) + ["run", "-p", prompt, "--json", "--max-iter", "2"]
        started_wall = _time.time()
        started = _time.monotonic()
        try:
            flags = getattr(_subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
            with _VT_RUN_LOCK:
                proc = _subprocess.run(cmd, cwd=VT_HOME, env=_vt_build_env(cfg), capture_output=True, text=True,
                                       encoding="utf-8", errors="replace", timeout=90, creationflags=flags)
            out = (proc.stdout or "").strip()
            result = {}
            for line in reversed(out.splitlines()):
                line = line.strip()
                if line.startswith("{") and line.endswith("}"):
                    try:
                        result = json.loads(line)
                        break
                    except Exception:
                        pass
            extracted = _vt_extract_turn(os.path.join(VT_HOME, "sessions"), prompt, started_wall)
            answer = str((extracted or {}).get("answer") or "").strip()
            status = str(result.get("status") or "").lower()
            ok = status in ("success", "waiting_user")
            err = ""
            if not ok:
                err = str(result.get("reason") or "")
                if not err:
                    te = (extracted or {}).get("turn_end") or {}
                    err = str(te.get("error") or te.get("summary") or "")
                if not err:
                    lines = [ln.strip() for ln in (proc.stderr or "").splitlines() if ln.strip()]
                    err = " ".join(lines[-3:]) or ("exited with code %s" % proc.returncode)
            res = dict(payload or self._vt_status_payload())
            res["Status"] = bool(ok)
            res["ok"] = bool(ok)
            res["answer"] = answer[:500]
            res["duration_ms"] = int((_time.monotonic() - started) * 1000)
            res["message"] = (("AI connection works — model replied: " + (answer[:200] or "OK")) if ok else ("AI test failed — " + err[:300]))
            return self._send(200, res)
        except _subprocess.TimeoutExpired:
            return self._send(200, {"Status": False, "message": "AI test timed out after 90s — check provider, base URL, API key and model"})
        except Exception as e:
            return self._send(200, {"Status": False, "message": "%s: %s" % (type(e).__name__, e)})

    def api_vt_run(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        cli = _vt_cli_info()
        if not cli.get("available"):
            return self._send(200, {"Status": False, "message": "Vibe-Trading CLI is not installed on this server"})
        if body.get("provider"):
            cfg, err = _vt_save_config(body)
            if err:
                return self._send(200, {"Status": False, "message": err})
        else:
            cfg = _vt_config()
        if not cfg.get("configured"):
            return self._send(200, {"Status": False, "message": "AI provider is not configured — select a provider, model and API key above first."})
        prompt = str(body.get("prompt") or "").strip()
        if not prompt:
            return self._send(200, {"Status": False, "message": "Please type a prompt for Vibe-Trading"})
        if len(prompt) > 8000:
            return self._send(200, {"Status": False, "message": "Prompt is too long (max 8000 characters)"})
        max_iter = int(body.get("max_iter") or cfg.get("max_iter") or 25)
        max_iter = max(1, min(100, max_iter))
        timeout_s = int(body.get("timeout") or cfg.get("timeout") or 300)
        timeout_s = max(30, min(3600, timeout_s))
        conn = db()
        cur = conn.execute(
            "INSERT INTO vibe_trading_jobs (username, prompt, status, provider, model, created_at) VALUES (?,?,?,?,?,?)",
            (user["username"], prompt, "RUNNING", cfg.get("provider") or "", cfg.get("model") or "", _now(0)))
        jid = cur.lastrowid
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(),
                      "Started Vibe Trading run #%s (%s / %s)" % (jid, cfg.get("provider"), cfg.get("model")), _now(0)))
        conn.commit()
        conn.close()
        _threading.Thread(target=_vt_run_job, args=(jid, prompt, cfg, max_iter, timeout_s), daemon=True).start()
        return self._send(200, {"Status": True, "message": "Vibe Trading started — it will appear in the Jobs list", "id": jid})

    def _vt_job_public(self, r, full=False):
        d = {"id": r["id"], "username": r["username"], "prompt": r["prompt"] or "", "status": r["status"],
             "provider": r["provider"] or "", "model": r["model"] or "", "error": r["error"] or "",
             "run_id": r["run_id"] or "", "session_id": r["session_id"] or "", "run_dir": r["run_dir"] or "",
             "exit_code": r["exit_code"], "duration_ms": r["duration_ms"],
             "input_tokens": r["input_tokens"], "output_tokens": r["output_tokens"],
             "created_at": r["created_at"], "completed_at": r["completed_at"]}
        try:
            tools = json.loads(r["tools"] or "[]")
        except Exception:
            tools = []
        d["tools_count"] = len(tools) if isinstance(tools, list) else 0
        if full:
            d["answer"] = r["answer"] or ""
            d["tools"] = tools if isinstance(tools, list) else []
            try:
                d["usage"] = json.loads(r["usage"] or "{}")
            except Exception:
                d["usage"] = {}
        return d

    def api_vt_jobs(self, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        rows = conn.execute("SELECT * FROM vibe_trading_jobs ORDER BY id DESC LIMIT 80").fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [self._vt_job_public(r) for r in rows]})

    def api_vt_result(self, jid, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        try:
            jid = int(jid)
        except Exception:
            return self._send(404, {"Status": False, "message": "Job not found"})
        conn = db()
        row = conn.execute("SELECT * FROM vibe_trading_jobs WHERE id=?", (jid,)).fetchone()
        conn.close()
        if not row:
            return self._send(404, {"Status": False, "message": "Job not found"})
        return self._send(200, {"Status": True, "job": self._vt_job_public(row, full=True)})

    def api_vt_delete(self, jid, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        try:
            jid = int(jid)
        except Exception:
            return self._send(404, {"Status": False, "message": "Job not found"})
        conn = db()
        row = conn.execute("SELECT * FROM vibe_trading_jobs WHERE id=?", (jid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Job not found"})
        if row["status"] == "RUNNING":
            conn.close()
            return self._send(200, {"Status": False, "message": "Job is still running — wait for it to finish"})
        conn.execute("DELETE FROM vibe_trading_jobs WHERE id=?", (jid,))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Vibe Trading job deleted"})

    # ========================================================================
    # Admin: Coupons
    # ========================================================================
    def _coupon_row(self, r, today=None):
        today = today or TODAY
        exp = (r["expiry"] or "")[:10]
        expired = bool(exp and exp < today) or (r["status"] or "Active").lower() == "expired"
        u = r["username"] or ""
        return {"id": r["id"], "plan_id": r["plan_id"], "plan_name": r["plan_name"] or "-",
                "coupon_code": r["code"], "code": r["code"], "discount": r["discount"],
                "username": u, "user": u or "All Users", "expiry": exp,
                "status": "Expired" if expired else "Active", "created_by": r["created_by"],
                "created_at": r["created_at"]}

    def api_coupons(self, query, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        st = (query.get("status") or ["Active"])[0].strip().lower()
        q = (query.get("q") or [""])[0].strip().lower()
        conn = db()
        rows = conn.execute("SELECT * FROM coupons ORDER BY id DESC").fetchall()
        conn.close()
        items = [self._coupon_row(r) for r in rows]
        active = [c for c in items if c["status"] == "Active"]
        expired = [c for c in items if c["status"] == "Expired"]
        out = expired if st.startswith("exp") else active
        if q:
            out = [c for c in out if q in (c["coupon_code"] or "").lower() or q in (c["plan_name"] or "").lower() or q in (c["username"] or "").lower()]
        return self._send(200, {"Status": True, "Data": out, "counts": {"Active": len(active), "Expired": len(expired)},
                                "total": len(items)})

    def api_coupon_create(self, body, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        code = str(body.get("coupon_code") or body.get("couponCode") or body.get("code") or "").strip().upper()
        if not code:
            return self._send(200, {"Status": False, "message": "Coupon code is required"})
        if len(code) > 24:
            return self._send(200, {"Status": False, "message": "Coupon code is too long (max 24 characters)"})
        plan_id = body.get("plan_id")
        plan_name = str(body.get("plan_name") or body.get("planName") or "").strip()
        raw_disc = body.get("discount") if body.get("discount") is not None else body.get("discountPer")
        try:
            discount = float(raw_disc)
        except Exception:
            discount = 0.0
        if not (0 < discount <= 100):
            return self._send(200, {"Status": False, "message": "Discount must be between 1 and 100"})
        expiry = normalize_date(body.get("expiry") or "") or str(body.get("expiry") or "")[:10]
        if not expiry:
            return self._send(200, {"Status": False, "message": "Expiry date is required"})
        username = str(body.get("user") or body.get("username") or "").strip()
        if username.lower() in ("all", "all users", "select..."):
            username = ""
        conn = db()
        if not plan_name and plan_id:
            pr = conn.execute("SELECT name FROM plans WHERE id=?", (plan_id,)).fetchone()
            plan_name = pr["name"] if pr else ""
        elif plan_name and not plan_id:
            pr = conn.execute("SELECT id FROM plans WHERE name=?", (plan_name,)).fetchone()
            plan_id = pr["id"] if pr else None
        if not plan_name:
            conn.close()
            return self._send(200, {"Status": False, "message": "Plan name is required"})
        if username and not conn.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone():
            conn.close()
            return self._send(200, {"Status": False, "message": "Selected user does not exist"})
        if conn.execute("SELECT id FROM coupons WHERE code=?", (code,)).fetchone():
            conn.close()
            return self._send(200, {"Status": False, "message": "This coupon code already exists"})
        status = "Expired" if expiry < TODAY else "Active"
        cur = conn.execute("INSERT INTO coupons (plan_id, plan_name, code, discount, username, status, expiry, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                           (plan_id, plan_name, code, discount, username, status, expiry, user["username"], _now(0)))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Added coupon {code} ({discount:g}% off {plan_name})", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": f"Coupon {code} added successfully", "id": cur.lastrowid})

    def api_coupon_delete(self, cid, user):
        if user["role"] not in ("admin", "superadmin"):
            return self._send(403, {"Status": False, "message": "Admin privileges required"})
        conn = db()
        row = conn.execute("SELECT * FROM coupons WHERE id=?", (cid,)).fetchone()
        if not row:
            conn.close()
            return self._send(404, {"Status": False, "message": "Coupon not found"})
        conn.execute("DELETE FROM coupons WHERE id=?", (cid,))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(), f"Deleted coupon {row['code']}", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Coupon deleted"})

    # ========================================================================
    # User allotted scripts
    # ========================================================================
    def _user_scripts_rows(self, conn, user_id):
        rows = conn.execute("""SELECT cs.id AS allot_id, cs.active AS active, cs.allotted_at,
                                      s.id AS script_id, s.main_strategy, s.strategy, s.symbol, s.exchange,
                                      s.config, s.trading, s.task_status, s.owner
                               FROM client_scripts cs JOIN scripts s ON s.id = cs.script_id
                               WHERE cs.user_id=? ORDER BY s.main_strategy, s.id""", (user_id,)).fetchall()
        out = []
        for r in rows:
            cfg = json.loads(r["config"] or "{}")
            out.append({
                "id": r["allot_id"], "script_id": r["script_id"],
                "family": r["main_strategy"] if r["main_strategy"] != "Golden Strategy" else "Golden Strategy",
                "strategy": r["strategy"], "symbol": r["symbol"], "exchange": r["exchange"],
                "owner": r["owner"], "active": bool(r["active"]), "allotted_at": r["allotted_at"],
                "config": cfg,
            })
        return out

    def api_user_scripts(self, user):
        conn = db()
        scripts = self._user_scripts_rows(conn, user["id"])
        conn.close()
        return self._send(200, {"Status": True, "scripts": scripts})

    def api_user_script_toggle(self, body, user):
        cid = body.get("client_script_id") or body.get("id")
        active = 1 if body.get("active") else 0
        conn = db()
        row = conn.execute("SELECT * FROM client_scripts WHERE id=?", (cid,)).fetchone()
        if not row or (row["user_id"] != user["id"] and user["role"] not in ("admin", "superadmin")):
            conn.close()
            return self._send(404, {"Status": False, "message": "Script not found"})
        conn.execute("UPDATE client_scripts SET active=? WHERE id=?", (active, cid))
        conn.execute("INSERT INTO activity_logs (user, role, action, created_at) VALUES (?,?,?,?)",
                     (user["name"] or user["username"], user["role"].capitalize(),
                      ("Continued" if active else "Discontinued") + " a strategy script", _now(0)))
        conn.commit()
        conn.close()
        return self._send(200, {"Status": True, "message": "Strategy " + ("activated" if active else "paused")})

    def api_activity(self, user):
        conn = db()
        if user["role"] in ("admin", "superadmin"):
            rows = conn.execute("SELECT user, role, action, created_at FROM activity_logs ORDER BY id DESC LIMIT 20").fetchall()
        else:
            rows = conn.execute("SELECT user, role, action, created_at FROM activity_logs WHERE user LIKE ? ORDER BY id DESC LIMIT 20",
                                (f"%{user['name']}%",)).fetchall()
        conn.close()
        return self._send(200, {"Status": True, "Data": [row_dict(r) for r in rows]})


def ensure_migrations(conn):
    """Add columns introduced after the initial schema to an existing aries.db."""
    def _add(table, coldefs):
        try:
            cols = [r[1] for r in conn.execute("PRAGMA table_info(%s)" % table).fetchall()]
            for cname, ctype in coldefs:
                if cname not in cols:
                    conn.execute("ALTER TABLE %s ADD COLUMN %s %s" % (table, cname, ctype))
        except Exception:
            pass
    _add("trades", [("is_test", "INTEGER DEFAULT 0"), ("contract_symbol", "TEXT"), ("lots", "REAL"), ("lot_size", "REAL"),
                    ("segment", "TEXT"), ("index_name", "TEXT"), ("data_source", "TEXT"), ("strategy_tag", "TEXT"), ("entry_spot", "REAL"),
                    ("signal_id", "INTEGER")])
    _add("signals", [("contract_symbol", "TEXT"), ("index_name", "TEXT"), ("trade_mode", "TEXT"), ("lots", "REAL"), ("lot_size", "REAL")])
    _add("scripts", [("inc_rule_id", "INTEGER")])
    _add("sessions", [("expires_at", "TEXT"), ("last_seen", "TEXT"), ("ip", "TEXT")])
    _add("password_resets", [("code_enc", "TEXT DEFAULT ''")])
    _add("broker_accounts", [("broker_name", "TEXT"), ("userid", "TEXT"), ("api_key", "TEXT"), ("pwd", "TEXT"),
                             ("dob", "TEXT"), ("mobileno", "TEXT"), ("api_password", "TEXT"), ("auth_key", "TEXT"),
                             ("connected", "INTEGER DEFAULT 0"), ("connected_at", "TEXT"), ("created_at", "TEXT"),
                             ("updated_at", "TEXT")])
    try:
        # Normalise legacy broker codes (e.g. ANGEL_IP / ALICEBLUE_NEW) to canonical names.
        for _old, _new in [("ALICEBLUE_NEW", "ALICEBLUE"), ("ALICEBLUE_IP", "ALICEBLUE"), ("ANGEL_IP", "ANGEL"),
                           ("ZERODHA_IP", "ZERODHA"), ("DHAN_IP", "DHAN"), ("KOTAK_NEW", "KOTAK"),
                           ("FYERS_IP", "FYERS"), ("UPSTOX_IP", "UPSTOX")]:
            conn.execute("UPDATE broker_accounts SET broker_name=? WHERE upper(trim(broker_name))=?", (_new, _old))
    except Exception:
        pass
    try:
        # Dhan now logs in with API Key + API Secret (Aries flow). Older rows stored the daily
        # Access Token in api_key — move it to auth_key so api_key is free for the Dhan API Key.
        conn.execute("""UPDATE broker_accounts
                        SET auth_key = api_key, api_key = ''
                        WHERE upper(trim(broker_name)) IN ('DHAN','DHAN_IP')
                          AND COALESCE(api_key, '') <> ''
                          AND COALESCE(pwd, '') = ''
                          AND COALESCE(auth_key, '') = ''""")
    except Exception:
        pass
    _add("users", [("auto_deactivate", "INTEGER DEFAULT 1"), ("validity_cycle", "TEXT DEFAULT 'Custom'"),
                   ("must_change_password", "INTEGER DEFAULT 0"), ("live_trading_date", "TEXT")])
    try:
        # Existing users who already had Live Trading ON keep it valid only for today;
        # from the next day onward the daily toggle auto-turns OFF at 3:30 PM IST.
        conn.execute("UPDATE users SET live_trading_date=? WHERE live_trading=1 AND (live_trading_date IS NULL OR live_trading_date='')",
                     (_live_trading_today(),))
    except Exception:
        pass
    # Keep the Aries strategy tag list in sync for existing databases (idempotent, case-insensitive).
    try:
        for _tag in DEFAULT_STRATEGY_TAGS:
            if not conn.execute("SELECT 1 FROM strategy_tags WHERE lower(name)=lower(?)", (_tag,)).fetchone():
                conn.execute("INSERT INTO strategy_tags (name, created_by, created_at) VALUES (?,?,?)",
                             (_tag, "admin", _now(0)))
    except Exception:
        pass
    try:
        _sync_master_research_products(conn)
    except Exception:
        pass
    backfill_trade_contracts(conn)
    backfill_engine_futures_prices(conn)
    backfill_signal_meta(conn)
    # generate_charting_feed(conn)  # disabled — no demo feed auto-generation
    try:
        hash_all_plaintext_passwords(conn)
        exp_s = _ist_now_s(_session_ttl_hours())
        conn.execute("UPDATE sessions SET expires_at=?, last_seen=?, created_at=COALESCE(NULLIF(created_at,''), ?) WHERE expires_at IS NULL OR expires_at=''", (exp_s, _ist_now_s(0), _ist_now_s(0)))
        for k, v in [("session_ttl_hours", "24"), ("login_max_attempts", "5"), ("login_lockout_seconds", "900"), ("reset_code_ttl_minutes", "15")]:
            if not conn.execute("SELECT key FROM settings WHERE key=?", (k,)).fetchone():
                conn.execute("INSERT INTO settings (key, value) VALUES (?,?)", (k, v))
        conn.commit()
    except Exception:
        pass
    _add("trade_responses", [("broker_name", "TEXT"), ("nord_no", "TEXT"), ("stat", "TEXT"), ("st_code", "TEXT"),
                             ("order_detail", "TEXT"), ("response_json", "TEXT"), ("exit_response_json", "TEXT"),
                             ("side", "TEXT"), ("source", "TEXT")])
    _add("panels", [("cash_fund", "REAL DEFAULT 100000"), ("lot", "INTEGER DEFAULT 1"), ("trade_count", "INTEGER DEFAULT 5"),
                    ("exit_day", "TEXT DEFAULT '15:15:00'"), ("as_status", "TEXT DEFAULT 'On'"), ("strategy_tag", "TEXT DEFAULT ''"),
                    ("segment", "TEXT DEFAULT 'NIFTY'"), ("running_trade_limit", "INTEGER DEFAULT 1")])
    try:
        sync_client_lots_from_charting(conn)
    except Exception:
        pass
    try:
        # seed SuperAdmin account (can manage admins, offers, permissions, branding, system settings)
        if not conn.execute("SELECT id FROM users WHERE role='superadmin' LIMIT 1").fetchone():
            sa_pw = bootstrap_password("superadmin", "SUPERADMIN_PASSWORD")
            conn.execute("""INSERT INTO users (username,password,name,role,email,phone,subadmin_id,plan_id,account_type,service_end,live_trading,ip_address,wallet,created_at,must_change_password)
                          VALUES ('superadmin',?,'Super Admin','superadmin','super@aries.in','9800000000',NULL,NULL,'live','2030-01-01',0,'127.0.0.1',0,?,1)""",
                         (hash_password(sa_pw), _now(0)))
        # default system/branding settings
        for k, v in [("active_theme", "default"), ("logo_url", ""), ("favicon_url", ""), ("brand_color", ""),
                     ("smtp_host", ""), ("smtp_port", "587"), ("smtp_user", ""), ("smtp_pass", ""), ("smtp_from", ""),
                     ("smtp_tls", "1"), ("alert_email", ""), ("notify_expiry_days", "3"), ("system_timezone", "Asia/Kolkata"),
                     ("maintenance_mode", "0"), ("panel_version", "1")]:
            if not conn.execute("SELECT key FROM settings WHERE key=?", (k,)).fetchone():
                conn.execute("INSERT INTO settings (key, value) VALUES (?,?)", (k, v))
        # seed demo Admin Offers once
        if not conn.execute("SELECT id FROM admin_offers LIMIT 1").fetchone():
            conn.execute("""INSERT INTO admin_offers (title, code, discount_pct, plan_id, applies_to, valid_till, status, notes, created_by, created_at, updated_at)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                         ("Year End Premium Offer", "YEAREND20", 20, 4, "Premium Pro", "2027-01-31", "Active",
                          "20% off on Premium Pro annual-style plan for reseller clients", "superadmin", _now(0), _now(0)))
            conn.execute("""INSERT INTO admin_offers (title, code, discount_pct, plan_id, applies_to, valid_till, status, notes, created_by, created_at, updated_at)
                          VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                         ("Reseller Partner Offer", "PARTNER10", 10, 1, "Live Account", "2027-03-31", "Active",
                          "10% partner discount on Live Account plan", "superadmin", _now(0), _now(0)))
        try:
            for br in conn.execute("SELECT * FROM broker_accounts").fetchall():
                sets_b, vals_b = [], []
                for k in _BROKER_ENC_FIELDS:
                    v = br[k] if k in br.keys() else ""
                    if v and not str(v).startswith(_SECRET_PREFIX):
                        sets_b.append(k + "=?"); vals_b.append(_encrypt_secret(v))
                if sets_b:
                    vals_b.append(br["id"])
                    conn.execute("UPDATE broker_accounts SET %s WHERE id=?" % ", ".join(sets_b), vals_b)
        except Exception:
            pass
        hash_all_plaintext_passwords(conn)
        conn.commit()
    except Exception:
        pass


def main():
    args = sys.argv[1:]
    port = DEFAULT_PORT
    if "--reset" in args and os.path.exists(DB_PATH):
        os.remove(DB_PATH)
    if "--port" in args:
        try:
            port = int(args[args.index("--port") + 1])
        except Exception:
            port = DEFAULT_PORT
    if not os.path.exists(DB_PATH):
        seed()
    conn = db()
    conn.executescript(SCHEMA)
    ensure_migrations(conn)
    conn.commit()
    try:
        _inc_seed_data(conn)
    except Exception:
        pass
    try:
        _sync_increnzo_scripts(conn)
        conn.commit()
    except Exception:
        pass
    try:
        _ensure_admin_charting_settings(conn)
    except Exception:
        pass
    conn.close()
    try:
        auto_off_live_trading()
    except Exception:
        pass
    try:
        auto_arm_daily_trading()
    except Exception:
        pass
    print(f"  {COMPANY} clone panel running at http://localhost:{port}")
    print("  Initial passwords are generated on first run (or set ADMIN_PASSWORD / SUBADMIN_PASSWORD / SUPERADMIN_PASSWORD).")
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    try:
        _threading.Thread(target=_live_trading_reset_loop, name="live-trading-daily-reset", daemon=True).start()
    except Exception:
        pass
    try:
        _threading.Thread(target=_yahoo_worker_loop, name="fast-tick-feed", daemon=True).start()
    except Exception:
        pass
    try:
        _threading.Thread(target=_engine_worker_loop, name="strategy-engine-worker", daemon=True).start()
    except Exception:
        pass
    try:
        _threading.Thread(target=_broker_advice_worker_loop, name="broker-advice-auto-updater", daemon=True).start()
    except Exception:
        pass
    try:
        _threading.Thread(target=_charting_bot_worker_loop, name="charting-bot-worker", daemon=True).start()
    except Exception:
        pass
    try:
        _threading.Thread(target=_trade_ltp_loop, name="trade-option-ltp", daemon=True).start()
    except Exception:
        pass
    try:
        _threading.Thread(target=_commodity_worker_loop, name="commodity-market-feed", daemon=True).start()
    except Exception:
        pass
    try:
        _threading.Thread(target=_inc_rule_worker_loop, name="inc-rule-worker", daemon=True).start()
    except Exception:
        pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
