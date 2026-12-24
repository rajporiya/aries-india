# -*- coding: utf-8 -*-
"""
Broker adapters + paper execution engine for the Aries clone.

Supports live order placement / positions for:
  - Dhan (client id + API key/secret OAuth -> access token) -> auth.dhan.co + api.dhan.co/v2
  - Angel One SmartAPI (client id + API key)     -> apiconnect.angelone.in
  - Zerodha Kite (API key + access token)        -> api.kite.trade
  - Fyers (App ID + access token)                -> api-t1.fyers.in
  - Upstox (access token)                        -> api.upstox.com
  - Alice Blue (userSession token)               -> a3.aliceblueonline.com
  - Groww (TOTP token + TOTP secret)             -> api.groww.in
  - Kotak Neo (consumer key + TOTP + MPIN)       -> mis.kotaksecurities.com / returned baseUrl
  - Other brokers / when no live token           -> paper execution (simulated fill)

exchange_token() converts OAuth callback codes (Zerodha / Fyers / Upstox / Alice Blue)
into access tokens which are saved to broker_accounts.auth_key.

Set BROKER_API_BASE to point every adapter at a mock/test server
(e.g. http://127.0.0.1:4030). Pure standard library.
"""
from __future__ import annotations

import base64
import csv
import datetime as _dt
import hashlib
import hmac
import json
import os
import random
import re
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

DHAN_AUTH_BASE = "https://auth.dhan.co"
DHAN_SCRIP_MASTER_URL = "https://images.dhan.co/api-data/api-scrip-master.csv"
DHAN_SCRIP_CACHE_TTL = 12 * 3600
_DHAN_SCRIP_LOCK = threading.Lock()
_DHAN_SCRIP_INDEX = None
_DHAN_SCRIP_INDEX_AT = 0.0
_DHAN_EXCH_SEGMENT = {
    ("NSE", "D"): "NSE_FNO",
    ("BSE", "D"): "BSE_FNO",
    ("MCX", "D"): "MCX_COMM",
    ("NSE", "E"): "NSE_EQ",
    ("BSE", "E"): "BSE_EQ",
    ("NSE", "C"): "NSE_CURRENCY",
    ("BSE", "C"): "BSE_CURRENCY",
}
_DHAN_OPT_RE = re.compile(r"^([A-Z0-9&]+?)(\d{2}[A-Z]{3}\d{2})([CP])(\d+(?:\.\d+)?)$")
_DHAN_FUT_RE = re.compile(r"^([A-Z0-9&]+?)(\d{2}[A-Z]{3}\d{2})F$")

DEFAULT_BASES = {
    "DHAN": "https://api.dhan.co",
    "ANGEL": "https://apiconnect.angelone.in",
    "ZERODHA": "https://api.kite.trade",
    "FYERS": "https://api-t1.fyers.in",
    "UPSTOX": "https://api.upstox.com",
    "ALICEBLUE": "https://a3.aliceblueonline.com",
    "GROWW": "https://api.groww.in",
    "KOTAK": "https://mis.kotaksecurities.com",
}
SUPPORTED_BROKERS = ["DHAN", "ANGEL", "ZERODHA", "FYERS", "UPSTOX", "ALICEBLUE", "GROWW", "KOTAK"]
BROKER_ALIASES = {"ALICEBLUE_NEW": "ALICEBLUE", "ALICEBLUE_IP": "ALICEBLUE", "ALICE_BLUE": "ALICEBLUE",
                  "ANGEL_IP": "ANGEL", "ZERODHA_IP": "ZERODHA", "DHAN_IP": "DHAN", "KOTAK_NEW": "KOTAK",
                  "FYERS_IP": "FYERS", "UPSTOX_IP": "UPSTOX", "GROWW_NEW": "GROWW"}


def _canon(name):
    n = str(name or "").strip().upper()
    return BROKER_ALIASES.get(n, n)
# Brokers whose connection is verified strictly (invalid credentials block connect).
STRICT_VERIFY = {"DHAN", "ANGEL", "ZERODHA", "FYERS", "UPSTOX"}
_ANGEL_TOKENS = {}  # (api_key, userid, pwd) -> (jwt, fetched_at)
_GROWW_TOKENS = {}  # (api_key, secret) -> (token, fetched_at)
_KOTAK_SESSIONS = {}  # (api_key, mobile, ucc, pwd) -> (token, sid, base, fetched_at)


class BrokerError(Exception):
    pass


def broker_base(name: str) -> str:
    override = (os.environ.get("BROKER_API_BASE") or "").strip().rstrip("/")
    if override:
        return override
    return DEFAULT_BASES.get(str(name or "").upper(), "").rstrip("/")


def dhan_auth_base() -> str:
    """Dhan consent/login host (auth.dhan.co). DHAN_AUTH_BASE (or BROKER_API_BASE for tests) overrides it."""
    override = (os.environ.get("DHAN_AUTH_BASE") or "").strip().rstrip("/")
    if override:
        return override
    api_override = (os.environ.get("BROKER_API_BASE") or "").strip().rstrip("/")
    if api_override:
        return api_override
    return DHAN_AUTH_BASE


def _http(method, url, headers=None, data=None, form=False, timeout=12):
    headers = dict(headers or {})
    body = None
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode("utf-8")
            headers.setdefault("Content-Type", "application/x-www-form-urlencoded")
        else:
            body = json.dumps(data).encode("utf-8")
            headers.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "replace")
            try:
                return r.status, json.loads(raw)
            except Exception:
                return r.status, {"raw": raw}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            j = json.loads(raw)
        except Exception:
            j = {"raw": raw}
        return e.code, j
    except Exception as e:
        raise BrokerError(f"{type(e).__name__}: {e}")


def _totp(secret: str) -> str:
    s = str(secret or "").strip().replace(" ", "").upper()
    key = base64.b32decode(s + "=" * ((8 - len(s) % 8) % 8))
    counter = int(time.time() // 30)
    h = hmac.new(key, counter.to_bytes(8, "big"), hashlib.sha1).digest()
    off = h[-1] & 0x0F
    code = (int.from_bytes(h[off:off + 4], "big") & 0x7FFFFFFF) % 1000000
    return str(code).zfill(6)


def _creds(row):
    d = {}
    try:
        for k in row.keys():
            d[k] = row[k]
    except Exception:
        d = dict(row or {})
    return d


def _exchange_bits(exchange, segment):
    ex = str(exchange or segment or "NSE").upper().strip()
    seg = str(segment or "").upper()
    if seg.startswith("NSE_OPT") or seg.startswith("NSE_FUT"):
        return "NSE", "NSE_FNO", "NFO"
    if seg.startswith("BSE_OPT") or seg.startswith("BSE_FUT"):
        return "BSE", "BSE_FNO", "BFO"
    if seg.startswith("MCX"):
        return "MCX", "MCX_COMM", "MCX"
    if ex in ("NFO", "NSE_FNO"):
        return "NSE", "NSE_FNO", "NFO"
    if ex in ("BFO", "BSE_FNO"):
        return "BSE", "BSE_FNO", "BFO"
    if ex == "MCX":
        return "MCX", "MCX_COMM", "MCX"
    if ex == "BSE":
        return "BSE", "BSE_EQ", "BSE"
    return "NSE", "NSE_EQ", "NSE"


def _qty(order):
    try:
        return max(1, int(round(float(order.get("quantity") or 1))))
    except Exception:
        return 1


def _price(order):
    try:
        return round(float(order.get("price") or 0), 2)
    except Exception:
        return 0.0


def _trading_symbol(order):
    return str(order.get("trading_symbol") or order.get("symbol") or "").strip()


def _order_type(order):
    ot = str(order.get("order_type") or "MARKET").upper()
    return "LIMIT" if ot == "LIMIT" else "MARKET"


def _product(order):
    return str(order.get("product") or "INTRADAY").upper()


# ---------------------------------------------------------------------------
# Paper execution
# ---------------------------------------------------------------------------
def paper_order(order):
    side = str(order.get("transaction_type") or "BUY").upper()
    px = _price(order)
    if px <= 0:
        px = 100.0
    if _order_type(order) == "LIMIT":
        fill = px
    else:
        slip = random.uniform(0.0002, 0.0012)
        fill = round(px * (1 + slip) if side == "BUY" else px * (1 - slip), 2)
    oid = "PAPER-" + uuid.uuid4().hex[:10].upper()
    return {"ok": True, "order_id": oid, "status": "COMPLETE", "filled_price": fill, "mode": "PAPER",
            "message": "Paper order executed (simulated fill at live price)", "raw": {"paper": True, "side": side}}


# ---------------------------------------------------------------------------
# Dhan v2 adapter (API Key & API Secret browser consent flow -> access token)
# ---------------------------------------------------------------------------
def _dhan_msg(resp, code=0):
    if isinstance(resp, dict):
        for k in ("userMessage", "errorMessage", "internalErrorMessage", "message", "error", "emsg", "raw"):
            v = resp.get(k)
            if v:
                return str(v)[:300]
        data = resp.get("data")
        if isinstance(data, dict):
            for k in ("userMessage", "errorMessage", "message", "error"):
                if data.get(k):
                    return str(data[k])[:300]
    txt = str(resp)[:300] if resp not in (None, "") else ""
    return txt or ("HTTP %s" % code if code else "unknown error")


def _dhan_headers(c):
    """Headers for api.dhan.co/v2. The 24h access token is saved in auth_key after Dhan login."""
    cid = str(c.get("userid") or "").strip()
    tok = str(c.get("auth_key") or "").strip()
    if not tok:
        # Backward compatibility: rows saved before the API Key/Secret login stored the access token in api_key.
        legacy = str(c.get("api_key") or "").strip()
        if legacy and not str(c.get("pwd") or "").strip():
            tok = legacy
    if not cid or not tok:
        raise BrokerError("Dhan needs Client ID and an active Dhan access token. Turn ON Live Trading to sign in with your Dhan API Key & API Secret.")
    return {"access-token": tok, "client-id": cid, "Accept": "application/json"}


def dhan_generate_consent(api_key, api_secret, client_id, redirect_url=""):
    """Step 1 of Dhan API Key & Secret login: POST auth.dhan.co/app/generate-consent.
    Returns {ok, consent_app_id, login_url, message}.
    redirect_url (Aries style): the panel's own Dhan callback (/backend/broker/Dhan?state=<username>),
    passed on the login URL so Dhan partner login returns to the panel and the clone never relies on
    a per-client Redirect URL being registered in Dhan."""
    api_key = str(api_key or "").strip()
    api_secret = str(api_secret or "").strip()
    client_id = str(client_id or "").strip()
    if not (api_key and api_secret and client_id):
        return {"ok": False, "message": "Dhan needs Client ID, API Key and API Secret"}
    base = dhan_auth_base()
    url = base + "/app/generate-consent?client_id=" + urllib.parse.quote(client_id)
    headers = {"app_id": api_key, "app_secret": api_secret, "Accept": "application/json"}
    try:
        code, resp = _http("POST", url, headers, None)
    except BrokerError as e:
        return {"ok": False, "message": "Could not reach Dhan (%s)" % e}
    consent_id = ""
    if isinstance(resp, dict):
        consent_id = str(resp.get("consentAppId") or resp.get("consentId") or "")
    if code < 300 and consent_id:
        login_url = base + "/login/consentApp-login?consentAppId=" + urllib.parse.quote(consent_id)
        if redirect_url:
            # Aries passes &redirect_url=https://<panel>/backend/broker/Dhan?state=<username>
            # so auth.dhan.co redirects the browser to partner-login.dhan.co and back to the panel.
            login_url += "&redirect_url=" + urllib.parse.quote(str(redirect_url), safe=":/?=&")
        return {"ok": True, "consent_app_id": consent_id, "login_url": login_url,
                "message": "Dhan consent session created", "raw": resp}
    return {"ok": False, "message": "Dhan generate-consent failed (HTTP %s): %s" % (code, _dhan_msg(resp, code)),
            "raw": resp}


def dhan_consume_consent(api_key, api_secret, token_id):
    """Step 3 of Dhan API Key & Secret login: POST auth.dhan.co/app/consumeApp-consent.
    Exchanges tokenId (from the browser redirect) for the 24-hour access token."""
    api_key = str(api_key or "").strip()
    api_secret = str(api_secret or "").strip()
    token_id = str(token_id or "").strip()
    if not (api_key and api_secret and token_id):
        return {"ok": False, "message": "Dhan needs tokenId, API Key and API Secret"}
    base = dhan_auth_base()
    url = base + "/app/consumeApp-consent?tokenId=" + urllib.parse.quote(token_id)
    headers = {"app_id": api_key, "app_secret": api_secret, "Accept": "application/json"}
    try:
        code, resp = _http("POST", url, headers, None)
    except BrokerError as e:
        return {"ok": False, "message": "Could not reach Dhan (%s)" % e}
    tok = ""
    if isinstance(resp, dict):
        tok = str(resp.get("accessToken") or resp.get("access_token") or "")
    if code < 300 and tok:
        return {"ok": True, "access_token": tok,
                "client_id": str((resp or {}).get("dhanClientId") or ""),
                "client_name": str((resp or {}).get("dhanClientName") or ""),
                "expiry": str((resp or {}).get("expiryTime") or ""),
                "message": "Dhan access token generated and saved", "raw": resp}
    return {"ok": False, "message": "Dhan consume-consent failed (HTTP %s): %s" % (code, _dhan_msg(resp, code)),
            "raw": resp}


def _norm_expiry(v):
    s = str(v or "").strip()
    if not s:
        return ""
    if re.match(r"^\d{4}-\d{2}-\d{2}", s):
        return s[:10]
    compact = s.replace("-", "").replace(" ", "").upper()
    m = re.match(r"^(\d{2})([A-Z]{3})(\d{2}|\d{4})$", compact)
    if m:
        year = int(m.group(3)) if len(m.group(3)) == 4 else 2000 + int(m.group(3))
        try:
            month = _dt.datetime.strptime(m.group(2).title(), "%b").month
            return _dt.date(year, month, int(m.group(1))).isoformat()
        except Exception:
            return ""
    try:
        return _dt.datetime.strptime(s[:11].title().replace(" ", "-"), "%d-%b-%Y").date().isoformat()
    except Exception:
        return s[:10]


def _dhan_scrip_csv_path():
    override = (os.environ.get("DHAN_SCRIP_MASTER_FILE") or "").strip()
    if override and os.path.exists(override):
        return override
    path = os.path.join(tempfile.gettempdir(), "aries_dhan_scrip_master.csv")
    try:
        if (os.path.exists(path) and os.path.getsize(path) > 1_000_000
                and (time.time() - os.path.getmtime(path)) < DHAN_SCRIP_CACHE_TTL):
            return path
    except Exception:
        pass
    url = (os.environ.get("DHAN_SCRIP_MASTER_URL") or DHAN_SCRIP_MASTER_URL).strip()
    tmp = path + ".tmp"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=90) as r, open(tmp, "wb") as f:
            while True:
                chunk = r.read(1024 * 256)
                if not chunk:
                    break
                f.write(chunk)
        os.replace(tmp, path)
        return path
    except Exception as e:
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except Exception:
            pass
        if os.path.exists(path) and os.path.getsize(path) > 1_000_000:
            return path
        raise BrokerError("Could not download Dhan instrument master: %s" % str(e)[:160])


def _build_dhan_scrip_index():
    global _DHAN_SCRIP_INDEX, _DHAN_SCRIP_INDEX_AT
    path = _dhan_scrip_csv_path()
    cutoff = _dt.date.today().isoformat()
    options, opt_by, futures, cash = {}, {}, {}, {}
    try:
        with open(path, "r", encoding="utf-8", errors="replace", newline="") as f:
            rd = csv.DictReader(f)
            for row in rd:
                ex = str(row.get("SEM_EXM_EXCH_ID") or "").strip().upper()
                seg_raw = str(row.get("SEM_SEGMENT") or "").strip().upper()
                seg = _DHAN_EXCH_SEGMENT.get((ex, seg_raw))
                if not seg:
                    continue
                sid = str(row.get("SEM_SMST_SECURITY_ID") or "").strip()
                if not sid or not sid.isdigit():
                    continue
                tsym = str(row.get("SEM_TRADING_SYMBOL") or "").strip()
                custom = str(row.get("SEM_CUSTOM_SYMBOL") or "").strip()
                inst = str(row.get("SEM_INSTRUMENT_NAME") or "").strip().upper()
                ex_inst = str(row.get("SEM_EXCH_INSTRUMENT_TYPE") or "").strip().upper()
                expiry_raw = str(row.get("SEM_EXPIRY_DATE") or "").strip()
                expiry = expiry_raw[:10] if len(expiry_raw) >= 10 else ""
                underlying = (tsym.split("-")[0] if "-" in tsym else (custom.split(" ")[0] if custom else "")).strip().upper()
                if inst in ("OPTIDX", "OPTSTK") or ex_inst == "OP":
                    if not expiry or expiry < cutoff or not underlying:
                        continue
                    try:
                        strike = round(float(row.get("SEM_STRIKE_PRICE") or 0), 4)
                    except Exception:
                        continue
                    if strike <= 0:
                        continue
                    opt = str(row.get("SEM_OPTION_TYPE") or "").strip().upper()
                    if opt.startswith("CALL"):
                        opt = "CE"
                    elif opt.startswith("PUT"):
                        opt = "PE"
                    if opt not in ("CE", "PE"):
                        continue
                    options[(seg, underlying, expiry, strike, opt)] = (sid, tsym)
                    opt_by.setdefault((seg, underlying, strike, opt), []).append((expiry, sid, tsym))
                elif inst in ("FUTIDX", "FUTSTK") or ex_inst == "FUT":
                    if not expiry or expiry < cutoff or not underlying:
                        continue
                    futures.setdefault((seg, underlying), []).append((expiry, sid, tsym))
                elif seg_raw == "E" or inst in ("EQ", "ES"):
                    for nm in (tsym.upper(), str(row.get("SM_SYMBOL_NAME") or "").strip().upper(), underlying):
                        if nm:
                            cash[(seg, nm)] = (sid, tsym or nm)
    except BrokerError:
        raise
    except Exception as e:
        raise BrokerError("Could not parse Dhan instrument master: %s" % str(e)[:160])
    for lst in opt_by.values():
        lst.sort(key=lambda x: x[0])
    for lst in futures.values():
        lst.sort(key=lambda x: x[0])
    _DHAN_SCRIP_INDEX = {"options": options, "opt_by": opt_by, "futures": futures, "cash": cash}
    _DHAN_SCRIP_INDEX_AT = time.time()
    return _DHAN_SCRIP_INDEX


def _get_dhan_scrip_index():
    now = time.time()
    if _DHAN_SCRIP_INDEX is not None and (now - _DHAN_SCRIP_INDEX_AT) < DHAN_SCRIP_CACHE_TTL:
        return _DHAN_SCRIP_INDEX
    with _DHAN_SCRIP_LOCK:
        now = time.time()
        if _DHAN_SCRIP_INDEX is not None and (now - _DHAN_SCRIP_INDEX_AT) < DHAN_SCRIP_CACHE_TTL:
            return _DHAN_SCRIP_INDEX
        return _build_dhan_scrip_index()


def resolve_dhan_security(order, exchange_segment=None):
    """Resolve a Dhan numeric securityId from the public instrument master for
    synthetic / token-less contracts (e.g. NIFTY29DEC26C25400, NIFTY29DEC26F, NIFTY)."""
    _ex, dseg, _short = _exchange_bits(order.get("exchange"), order.get("segment"))
    seg = str(exchange_segment or dseg or "").upper()
    tsym = str(order.get("trading_symbol") or "").strip().upper()
    raw_sym = str(order.get("symbol") or "").strip().upper().split()[0] if str(order.get("symbol") or "").strip() else ""
    underlying = str(order.get("underlying") or "").strip().upper().split()[0] if str(order.get("underlying") or "").strip() else ""
    if not underlying:
        underlying = raw_sym
    expiry = _norm_expiry(order.get("expiry") or order.get("expirydate") or "")
    optype = str(order.get("option_type") or order.get("optiontype") or "").strip().upper()
    try:
        strike = float(order.get("strike")) if order.get("strike") not in (None, "") else 0.0
    except Exception:
        strike = 0.0
    m_opt = _DHAN_OPT_RE.match(tsym)
    if m_opt:
        underlying = m_opt.group(1)
        expiry = expiry or _norm_expiry(m_opt.group(2))
        if optype not in ("CE", "PE"):
            optype = "CE" if m_opt.group(3) == "C" else "PE"
        if strike <= 0:
            try:
                strike = float(m_opt.group(4))
            except Exception:
                strike = 0.0
    else:
        m_fut = _DHAN_FUT_RE.match(tsym)
        if m_fut:
            if not underlying:
                underlying = m_fut.group(1)
            expiry = expiry or _norm_expiry(m_fut.group(2))
    idx = _get_dhan_scrip_index()
    instr_u = str(order.get("instrument") or order.get("instrument_type") or "").strip().upper()
    is_future_instr = instr_u in ("FUTIDX", "FUTSTK", "FUTURE", "FUT", "FUTURES")
    is_option_instr = instr_u.startswith("OPT") or instr_u in ("IO", "SO", "OPTION")
    is_option = (not is_future_instr) and (is_option_instr or strike > 0 or optype in ("CE", "PE"))
    if is_option:
        if seg.endswith("_FNO") and underlying and strike > 0 and optype in ("CE", "PE"):
            key = (seg, underlying, expiry, round(strike, 4), optype) if expiry else None
            if key and key in idx["options"]:
                sid, dts = idx["options"][key]
                return {"security_id": sid, "trading_symbol": dts, "exchange_segment": seg}
            cands = idx["opt_by"].get((seg, underlying, round(strike, 4), optype)) or []
            if cands:
                today_iso = _dt.date.today().isoformat()
                future = [x for x in cands if x[0] >= today_iso]
                pool = future or cands
                pick = None
                if expiry:
                    try:
                        target_d = _dt.date.fromisoformat(expiry)
                        pick = min(pool, key=lambda x: abs((_dt.date.fromisoformat(x[0]) - target_d).days))
                    except Exception:
                        pick = None
                if pick is None:
                    pick = pool[0]
                return {"security_id": pick[1], "trading_symbol": pick[2], "exchange_segment": seg, "expiry": pick[0]}
        return None
    if seg.endswith("_FNO") and underlying:
        cands = idx["futures"].get((seg, underlying)) or []
        if cands:
            if expiry:
                hit = next((x for x in cands if x[0] == expiry), None)
                if hit:
                    return {"security_id": hit[1], "trading_symbol": hit[2], "exchange_segment": seg, "expiry": hit[0]}
            exp, sid, dts = cands[0]
            return {"security_id": sid, "trading_symbol": dts, "exchange_segment": seg, "expiry": exp}
    for nm in (tsym, raw_sym, underlying):
        if nm and (seg, nm) in idx["cash"]:
            sid, dts = idx["cash"][(seg, nm)]
            return {"security_id": sid, "trading_symbol": dts, "exchange_segment": seg}
    return None


def dhan_place_order(c, order):
    base = broker_base("DHAN")
    ex_nse, seg, _ = _exchange_bits(order.get("exchange"), order.get("segment"))
    token = str(order.get("token") or "").strip()
    resolved = None
    if not token or not token.isdigit():
        resolved = resolve_dhan_security(order, seg)
        if not resolved:
            raise BrokerError("Dhan requires a numeric instrument securityId/token for the order (could not resolve contract %s on %s)" % (_trading_symbol(order) or order.get("symbol") or "?", seg))
        token = str(resolved.get("security_id") or "")
        if not token or not token.isdigit():
            raise BrokerError("Dhan securityId resolution failed for %s" % (_trading_symbol(order) or "?"))
        order = dict(order)
        order["token"] = token
        order["resolved_trading_symbol"] = resolved.get("trading_symbol") or ""
    body = {
        "dhanClientId": str(c.get("userid") or "").strip(),
        "transactionType": str(order.get("transaction_type") or "BUY").upper(),
        "exchangeSegment": seg,
        "productType": "CNC" if _product(order) in ("DELIVERY", "CNC") else "INTRADAY",
        "orderType": _order_type(order),
        "validity": "DAY",
        "securityId": token,
        "quantity": _qty(order),
        "disclosedQuantity": 0,
        "price": _price(order) if _order_type(order) == "LIMIT" else 0,
        "triggerPrice": 0,
        "afterMarketOrder": False,
    }
    code, resp = _http("POST", base + "/v2/orders", _dhan_headers(c), body)
    if code < 300 and isinstance(resp, dict) and (resp.get("orderId") or resp.get("orderStatus")):
        return {"ok": True, "order_id": str(resp.get("orderId") or ""), "status": str(resp.get("orderStatus") or "CONFIRMED"),
                "filled_price": _price(order), "mode": "LIVE", "message": "Dhan order placed", "raw": resp,
                "security_id": token, "resolved_trading_symbol": order.get("resolved_trading_symbol") or ""}
    msg = ""
    if isinstance(resp, dict):
        code_tag = str(resp.get("errorCode") or resp.get("error_code") or "").strip()
        msg = str(resp.get("errorMessage") or resp.get("userMessage") or resp.get("message")
                  or resp.get("error") or resp.get("raw") or resp)[:300]
        if code_tag and code_tag not in msg:
            msg = (code_tag + " " + msg).strip()
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Dhan rejected order (HTTP {code}): {msg}", "raw": resp,
            "security_id": token, "resolved_trading_symbol": order.get("resolved_trading_symbol") or ""}


def dhan_positions(c):
    base = broker_base("DHAN")
    code, resp = _http("GET", base + "/v2/positions", _dhan_headers(c))
    return {"ok": code < 300, "status": code, "data": resp}


# ---------------------------------------------------------------------------
# Angel One SmartAPI adapter
# ---------------------------------------------------------------------------
def _angel_headers(c, jwt=None):
    h = {
        "X-PrivateKey": str(c.get("api_key") or "").strip(),
        "X-UserType": "USER",
        "X-SourceID": "WEB",
        "X-ClientLocalIP": "127.0.0.1",
        "X-ClientPublicIP": "127.0.0.1",
        "X-MACAddress": "00:00:00:00:00:00",
        "Accept": "application/json",
    }
    if jwt:
        h["Authorization"] = "Bearer " + jwt
    return h


def _angel_login(c, force=False):
    api_key = str(c.get("api_key") or "").strip()
    client = str(c.get("userid") or "").strip()
    if not api_key or not client:
        raise BrokerError("Angel One needs Client ID and App API Key")
    pwd_raw = str(c.get("pwd") or "").strip()
    if not pwd_raw:
        raise BrokerError("Angel One needs Password / TOTP (PIN or PIN|TOTP_SECRET)")
    key = (api_key, client, pwd_raw)
    now = time.time()
    if not force and key in _ANGEL_TOKENS and (now - _ANGEL_TOKENS[key][1]) < 8 * 3600:
        return _ANGEL_TOKENS[key][0]
    pin = pwd_raw
    totp = ""
    if "|" in pwd_raw:
        pin, secret = pwd_raw.split("|", 1)
        try:
            totp = _totp(secret)
        except Exception as e:
            raise BrokerError(f"Angel TOTP secret invalid: {e}")
    body = {"clientcode": client, "password": pin}
    if totp:
        body["totp"] = totp
    code, resp = _http("POST", broker_base("ANGEL") + "/rest/auth/angelbroking/user/v1/loginByPassword",
                       _angel_headers(c), body)
    jwt = ""
    if isinstance(resp, dict):
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        jwt = str(data.get("jwtToken") or "")
    if code < 300 and jwt:
        _ANGEL_TOKENS[key] = (jwt, time.time())
        return jwt
    msg = str((resp or {}).get("message") if isinstance(resp, dict) else resp)[:250]
    raise BrokerError(f"Angel One login failed (HTTP {code}): {msg}")


def angel_place_order(c, order):
    jwt = _angel_login(c)
    ex, seg, ex_short = _exchange_bits(order.get("exchange"), order.get("segment"))
    body = {
        "variety": "NORMAL",
        "tradingsymbol": _trading_symbol(order),
        "symboltoken": str(order.get("token") or "").strip(),
        "exchange": ex_short if ex_short in ("NSE", "NFO", "BSE", "BFO", "MCX") else "NSE",
        "transactiontype": str(order.get("transaction_type") or "BUY").upper(),
        "ordertype": "MARKET" if _order_type(order) == "MARKET" else "LIMIT",
        "producttype": "CARRYFORWARD" if _product(order) in ("DELIVERY", "CNC") else "INTRADAY",
        "duration": "DAY",
        "price": str(_price(order)) if _order_type(order) == "LIMIT" else "0",
        "squareoff": "0",
        "stoploss": "0",
        "quantity": str(_qty(order)),
    }
    code, resp = _http("POST", broker_base("ANGEL") + "/rest/secure/angelbroking/order/v1/placeOrder",
                       _angel_headers(c, jwt), body)
    if code < 300 and isinstance(resp, dict) and resp.get("status"):
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        return {"ok": True, "order_id": str(data.get("orderid") or data.get("uniqueorderid") or ""), "status": "CONFIRMED",
                "filled_price": _price(order), "mode": "LIVE", "message": "Angel One order placed", "raw": resp}
    msg = str((resp or {}).get("message") if isinstance(resp, dict) else resp)[:300]
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Angel One rejected order (HTTP {code}): {msg}", "raw": resp}


def angel_positions(c):
    try:
        jwt = _angel_login(c)
        code, resp = _http("GET", broker_base("ANGEL") + "/rest/secure/angelbroking/order/v1/getPosition", _angel_headers(c, jwt))
        return {"ok": code < 300, "status": code, "data": resp}
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}


# ---------------------------------------------------------------------------
# Zerodha Kite adapter (needs access token in ZERODHA_ACCESS_TOKEN or auth_key)
# ---------------------------------------------------------------------------
def _kite_headers(c):
    api_key = str(c.get("api_key") or "").strip()
    token = (os.environ.get("ZERODHA_ACCESS_TOKEN") or str(c.get("auth_key") or "")).strip()
    if not api_key or not token:
        raise BrokerError("Zerodha needs API Key + access token (set ZERODHA_ACCESS_TOKEN after Kite login)")
    return {"Authorization": f"token {api_key}:{token}", "X-Kite-Version": "3", "Accept": "application/json"}


def zerodha_place_order(c, order):
    h = _kite_headers(c)
    _, _, ex_short = _exchange_bits(order.get("exchange"), order.get("segment"))
    form = {
        "tradingsymbol": _trading_symbol(order),
        "exchange": ex_short if ex_short in ("NSE", "NFO", "BSE", "BFO", "MCX") else "NSE",
        "transaction_type": str(order.get("transaction_type") or "BUY").upper(),
        "order_type": _order_type(order),
        "quantity": _qty(order),
        "product": "CNC" if _product(order) in ("DELIVERY", "CNC") else "MIS",
        "validity": "DAY",
        "price": _price(order) if _order_type(order) == "LIMIT" else 0,
        "trigger_price": 0,
        "disclosed_quantity": 0,
    }
    code, resp = _http("POST", broker_base("ZERODHA") + "/orders/regular", h, form, form=True)
    if code < 300 and isinstance(resp, dict) and resp.get("status") == "success":
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        return {"ok": True, "order_id": str(data.get("order_id") or ""), "status": "CONFIRMED", "filled_price": _price(order),
                "mode": "LIVE", "message": "Zerodha order placed", "raw": resp}
    msg = str((resp or {}).get("message") if isinstance(resp, dict) else resp)[:300]
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Zerodha rejected order (HTTP {code}): {msg}", "raw": resp}


def zerodha_positions(c):
    try:
        code, resp = _http("GET", broker_base("ZERODHA") + "/portfolio/positions", _kite_headers(c))
        return {"ok": code < 300, "status": code, "data": resp}
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}


# ---------------------------------------------------------------------------
# Fyers adapter (needs access token in FYERS_ACCESS_TOKEN or auth_key)
# ---------------------------------------------------------------------------
def _fyers_headers(c):
    api_key = str(c.get("api_key") or "").strip()
    token = (os.environ.get("FYERS_ACCESS_TOKEN") or str(c.get("auth_key") or "")).strip()
    if not api_key or not token:
        raise BrokerError("Fyers needs App ID + access token (set FYERS_ACCESS_TOKEN after OAuth login)")
    return {"Authorization": f"{api_key}:{token}", "Accept": "application/json"}


def fyers_place_order(c, order):
    h = _fyers_headers(c)
    _, _, ex_short = _exchange_bits(order.get("exchange"), order.get("segment"))
    sym = _trading_symbol(order)
    if ":" not in sym:
        sym = (ex_short if ex_short in ("NSE", "NFO", "BSE", "BFO", "MCX") else "NSE") + ":" + sym
    body = {
        "symbol": sym,
        "qty": _qty(order),
        "type": 1 if _order_type(order) == "LIMIT" else 2,
        "side": 1 if str(order.get("transaction_type") or "BUY").upper() == "BUY" else -1,
        "productType": "CNC" if _product(order) in ("DELIVERY", "CNC") else "INTRADAY",
        "limitPrice": _price(order) if _order_type(order) == "LIMIT" else 0,
        "stopPrice": 0,
        "validity": "DAY",
        "disclosedQty": 0,
        "offlineOrder": False,
    }
    code, resp = _http("POST", broker_base("FYERS") + "/api/v3/orders/sync", h, body)
    if code < 300 and isinstance(resp, dict) and str(resp.get("s")) == "ok":
        return {"ok": True, "order_id": str(resp.get("id") or ""), "status": "CONFIRMED", "filled_price": _price(order),
                "mode": "LIVE", "message": "Fyers order placed", "raw": resp}
    msg = str((resp or {}).get("message") if isinstance(resp, dict) else resp)[:300]
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Fyers rejected order (HTTP {code}): {msg}", "raw": resp}


def fyers_positions(c):
    try:
        code, resp = _http("GET", broker_base("FYERS") + "/api/v3/positions", _fyers_headers(c))
        return {"ok": code < 300, "status": code, "data": resp}
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}


# ---------------------------------------------------------------------------
# Upstox adapter (needs access token in UPSTOX_ACCESS_TOKEN or auth_key)
# ---------------------------------------------------------------------------
def _upstox_headers(c):
    token = (os.environ.get("UPSTOX_ACCESS_TOKEN") or str(c.get("auth_key") or "")).strip()
    if not token:
        raise BrokerError("Upstox needs an access token (set UPSTOX_ACCESS_TOKEN after OAuth login)")
    return {"Authorization": f"Bearer {token}", "Accept": "application/json"}


def upstox_place_order(c, order):
    h = _upstox_headers(c)
    body = {
        "instrument_token": str(order.get("token") or _trading_symbol(order)).strip(),
        "quantity": _qty(order),
        "product": "D" if _product(order) in ("DELIVERY", "CNC") else "I",
        "validity": "DAY",
        "price": _price(order) if _order_type(order) == "LIMIT" else 0,
        "tag": "aries",
        "order_type": _order_type(order),
        "transaction_type": str(order.get("transaction_type") or "BUY").upper(),
        "disclosed_quantity": 0,
        "trigger_price": 0,
        "is_amo": False,
        "slice": False,
    }
    code, resp = _http("POST", broker_base("UPSTOX") + "/v3/order/place", h, body)
    if code < 300 and isinstance(resp, dict) and str(resp.get("status")) == "success":
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        ids = data.get("order_ids") or []
        return {"ok": True, "order_id": str(ids[0] if ids else ""), "status": "CONFIRMED", "filled_price": _price(order),
                "mode": "LIVE", "message": "Upstox order placed", "raw": resp}
    msg = ""
    if isinstance(resp, dict):
        errs = resp.get("errors")
        msg = str((errs[0].get("message") if isinstance(errs, list) and errs and isinstance(errs[0], dict) else None)
                  or resp.get("message") or resp.get("raw") or resp)[:300]
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Upstox rejected order (HTTP {code}): {msg}", "raw": resp}


def upstox_positions(c):
    try:
        code, resp = _http("GET", broker_base("UPSTOX") + "/v2/portfolio/short-term-positions", _upstox_headers(c))
        return {"ok": code < 300, "status": code, "data": resp}
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}


# ---------------------------------------------------------------------------
# Alice Blue v2 adapter (userSession token)
# ---------------------------------------------------------------------------
def _alice_headers(c, alt=False):
    uid = str(c.get("userid") or "").strip()
    session = (str(c.get("auth_key") or "").strip() or os.environ.get("ALICEBLUE_SESSION_TOKEN", "")).strip()
    if not uid or not session:
        raise BrokerError("Alice Blue needs User ID + Session Token (Auth Key). Log in through Alice Blue OAuth or paste the userSession token.")
    auth = ("Bearer " + uid + " " + session) if alt else ("Bearer " + session)
    return {"Authorization": auth, "Accept": "application/json", "Content-Type": "application/json"}


def _alice_request(c, method, path, body=None):
    """Call Alice Blue v2; retry once with the legacy 'Bearer <userId> <session>' header on 401/403."""
    url = broker_base("ALICEBLUE") + path
    code, resp = _http(method, url, _alice_headers(c), body)
    if code in (401, 403):
        try:
            code2, resp2 = _http(method, url, _alice_headers(c, alt=True), body)
            if code2 < 400 or code2 < code:
                return code2, resp2
        except BrokerError:
            pass
    return code, resp


def aliceblue_place_order(c, order):
    h = _alice_headers(c)
    ex, _seg, _short = _exchange_bits(order.get("exchange"), order.get("segment"))
    token = str(order.get("token") or "").strip()
    if not token:
        raise BrokerError("Alice Blue requires instrumentId (token) for the order")
    body = [{
        "exchange": ex if ex in ("NSE", "BSE", "MCX") else "NSE",
        "instrumentId": token,
        "transactionType": str(order.get("transaction_type") or "BUY").upper(),
        "quantity": _qty(order),
        "product": "DELIVERY" if _product(order) in ("DELIVERY", "CNC") else "INTRADAY",
        "orderComplexity": "REGULAR",
        "orderType": "LIMIT" if _order_type(order) == "LIMIT" else "MARKET",
        "validity": "DAY",
        "price": _price(order) if _order_type(order) == "LIMIT" else 0,
        "slLegPrice": 0, "targetLegPrice": 0, "slTriggerPrice": 0, "disclosedQuantity": 0,
        "orderTag": "aries",
    }]
    code, resp = _alice_request(c, "POST", "/open-api/od/v1/orders/placeorder", body)
    ok = code < 300 and isinstance(resp, dict) and (
        str(resp.get("status") or resp.get("stat") or "").lower() in ("ok", "success"))
    oid = ""
    if ok:
        res = resp.get("result")
        if isinstance(res, list) and res and isinstance(res[0], dict):
            oid = str(res[0].get("brokerOrderId") or res[0].get("NOrdNo") or "")
        oid = oid or str(resp.get("NOrdNo") or resp.get("orderId") or "")
        return {"ok": True, "order_id": oid, "status": "CONFIRMED", "filled_price": _price(order),
                "mode": "LIVE", "message": "Alice Blue order placed", "raw": resp}
    msg = ""
    if isinstance(resp, dict):
        msg = str(resp.get("message") or resp.get("emsg") or resp.get("error") or resp.get("raw") or resp)[:300]
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Alice Blue rejected order (HTTP {code}): {msg}", "raw": resp}


def aliceblue_positions(c):
    try:
        code, resp = _alice_request(c, "GET", "/open-api/od/v1/positions")
        ok = code < 300 and isinstance(resp, dict) and str(resp.get("status") or resp.get("stat") or "ok").lower() in ("ok", "success")
        return {"ok": ok, "status": code, "data": resp}
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}


# ---------------------------------------------------------------------------
# Groww Trade API adapter (TOTP token + TOTP secret -> daily access token)
# ---------------------------------------------------------------------------
def _err_msg(resp, fallback=""):
    """Extract a readable error message from broker responses (incl. nested Groww errors)."""
    if isinstance(resp, dict):
        for k in ("message", "emsg", "error", "errorMessage", "error_message", "raw", "detail"):
            v = resp.get(k)
            if isinstance(v, dict):
                v = v.get("message") or v.get("error") or v.get("code") or v.get("detail")
            if v:
                return str(v)[:300]
        return (str(resp) if resp else fallback)[:300]
    return (str(resp) if resp is not None else fallback)[:300]


def _groww_token(c, force=False):
    api_key = str(c.get("api_key") or "").strip()
    secret = str(c.get("pwd") or "").strip()
    pasted = str(c.get("auth_key") or "").strip() or os.environ.get("GROWW_ACCESS_TOKEN", "").strip()
    if pasted:
        return pasted
    if not api_key:
        raise BrokerError("Groww needs TOTP Token / API Key")
    key = (api_key, secret)
    now = time.time()
    if not force and key in _GROWW_TOKENS and (now - _GROWW_TOKENS[key][1]) < 6 * 3600:
        return _GROWW_TOKENS[key][0]
    # Build the token request bodies we can try:
    #  - TOTP flow: needs a base32 TOTP secret (auto-generated 6-digit code)
    #  - Approval flow: API Key + Secret with SHA256(secret + timestamp) checksum
    attempts = []
    if secret:
        try:
            attempts.append({"key_type": "totp", "totp": _totp(secret)})
        except Exception:
            pass
        ts = str(int(time.time()))
        checksum = hashlib.sha256((secret + ts).encode("utf-8")).hexdigest()
        attempts.append({"key_type": "approval", "checksum": checksum, "timestamp": ts})
    if not attempts:
        raise BrokerError("Groww needs TOTP Secret (base32) or API Secret, or paste an Access Token")
    last_code, last_resp = 0, {}
    for body in attempts:
        try:
            code, resp = _http("POST", broker_base("GROWW") + "/v1/token/api/access",
                               {"Authorization": "Bearer " + api_key, "Accept": "application/json"}, body)
        except BrokerError as e:
            last_code, last_resp = 0, {"message": str(e)}
            continue
        token = ""
        if isinstance(resp, dict):
            token = str(resp.get("token") or resp.get("access_token") or "")
            if not token and isinstance(resp.get("payload"), dict):
                token = str(resp["payload"].get("token") or resp["payload"].get("access_token") or "")
        if code < 300 and token:
            _GROWW_TOKENS[key] = (token, time.time())
            return token
        last_code, last_resp = code, resp
    raise BrokerError(f"Groww token generation failed (HTTP {last_code}): {_err_msg(last_resp)}")


def _groww_headers(token):
    return {"Authorization": "Bearer " + token, "X-API-VERSION": "1.0", "Accept": "application/json"}


def groww_place_order(c, order):
    token = _groww_token(c)
    _, seg, ex_short = _exchange_bits(order.get("exchange"), order.get("segment"))
    exchange = ex_short if ex_short in ("NSE", "BSE") else "NSE"
    segment = "FNO" if ex_short in ("NFO", "BFO") or seg in ("NSE_FNO", "BSE_FNO") else "CASH"
    body = {
        "validity": "DAY",
        "exchange": exchange,
        "transaction_type": str(order.get("transaction_type") or "BUY").upper(),
        "order_type": _order_type(order),
        "price": _price(order) if _order_type(order) == "LIMIT" else 0,
        "product": "CNC" if _product(order) in ("DELIVERY", "CNC") else "MIS",
        "quantity": _qty(order),
        "segment": segment,
        "trading_symbol": _trading_symbol(order),
    }
    code, resp = _http("POST", broker_base("GROWW") + "/v1/order/create", _groww_headers(token), body)
    ok = code < 300 and isinstance(resp, dict) and str(resp.get("status") or "").upper() in ("SUCCESS", "OK")
    if ok:
        payload = resp.get("payload") if isinstance(resp.get("payload"), dict) else {}
        oid = str(payload.get("order_id") or payload.get("groww_order_id") or resp.get("order_id") or "")
        return {"ok": True, "order_id": oid, "status": "CONFIRMED", "filled_price": _price(order),
                "mode": "LIVE", "message": "Groww order placed", "raw": resp}
    msg = _err_msg(resp)
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Groww rejected order (HTTP {code}): {msg}", "raw": resp}


def groww_positions(c):
    try:
        token = _groww_token(c)
        code, resp = _http("GET", broker_base("GROWW") + "/v1/positions/user", _groww_headers(token))
        status_s = str((resp or {}).get("status") or "SUCCESS").upper() if isinstance(resp, dict) else ""
        ok = code < 300 and status_s not in ("FAILED", "FAILURE", "ERROR")
        return {"ok": ok, "status": code, "data": resp}
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}


# ---------------------------------------------------------------------------
# Kotak Neo v2 adapter (Consumer Key + TOTP + MPIN)
# ---------------------------------------------------------------------------
def _kotak_login(c, force=False):
    api_key = str(c.get("api_key") or "").strip()
    mobile = str(c.get("mobileno") or "").strip()
    ucc = str(c.get("userid") or "").strip()
    pwd_raw = str(c.get("pwd") or "").strip()
    if not api_key or not mobile or not ucc or not pwd_raw:
        raise BrokerError("Kotak Neo needs UCC, Mobile Number, Consumer Key and Password as MPIN|TOTP_SECRET")
    if "|" not in pwd_raw:
        raise BrokerError("Kotak Neo password must be MPIN|BASE32_TOTP_SECRET")
    mpin, totp_secret = pwd_raw.split("|", 1)
    key = (api_key, mobile, ucc, pwd_raw)
    now = time.time()
    if not force and key in _KOTAK_SESSIONS and (now - _KOTAK_SESSIONS[key][3]) < 8 * 3600:
        return _KOTAK_SESSIONS[key][:3]
    try:
        totp = _totp(totp_secret)
    except Exception as e:
        raise BrokerError(f"Kotak TOTP secret invalid: {e}")
    override = (os.environ.get("BROKER_API_BASE") or "").strip().rstrip("/")
    login_base = override or "https://mis.kotaksecurities.com"
    h = {"Authorization": api_key, "neo-fin-key": "neotradeapi", "Accept": "application/json"}
    code, resp = _http("POST", login_base + "/login/1.0/tradeApiLogin", h,
                       {"mobileNumber": mobile, "ucc": ucc, "totp": totp})
    data = resp.get("data") if isinstance(resp, dict) and isinstance(resp.get("data"), dict) else {}
    view_token = str(data.get("token") or "")
    view_sid = str(data.get("sid") or "")
    if code >= 300 or not view_token or not view_sid:
        msg = str((resp or {}).get("message") if isinstance(resp, dict) else resp)[:220]
        raise BrokerError(f"Kotak Neo login failed (HTTP {code}): {msg}")
    h2 = dict(h)
    h2["sid"] = view_sid
    h2["Auth"] = view_token
    code2, resp2 = _http("POST", login_base + "/login/1.0/tradeApiValidate", h2, {"mpin": mpin})
    data2 = resp2.get("data") if isinstance(resp2, dict) and isinstance(resp2.get("data"), dict) else {}
    token = str(data2.get("token") or "")
    sid = str(data2.get("sid") or "")
    if code2 >= 300 or not token or not sid:
        msg = str((resp2 or {}).get("message") if isinstance(resp2, dict) else resp2)[:220]
        raise BrokerError(f"Kotak Neo MPIN validation failed (HTTP {code2}): {msg}")
    base = override or str(data2.get("baseUrl") or "").rstrip("/") or "https://cis.kotaksecurities.com"
    _KOTAK_SESSIONS[key] = (token, sid, base, time.time())
    return token, sid, base


def _kotak_segment(order):
    _, seg, ex_short = _exchange_bits(order.get("exchange"), order.get("segment"))
    if ex_short == "NFO":
        return "nse_fo"
    if ex_short == "BFO":
        return "bse_fo"
    if ex_short == "MCX":
        return "mcx_fo"
    if ex_short == "BSE":
        return "bse_cm"
    return "nse_cm"


def kotak_place_order(c, order):
    token, sid, base = _kotak_login(c)
    jdata = {
        "am": "NO", "dq": "0", "es": _kotak_segment(order), "mp": "0",
        "pc": "CNC" if _product(order) in ("DELIVERY", "CNC") else "MIS", "pf": "N",
        "pr": str(_price(order) if _order_type(order) == "LIMIT" else 0),
        "pt": "L" if _order_type(order) == "LIMIT" else "MKT",
        "qt": str(_qty(order)), "rt": "DAY", "tp": "0",
        "ts": _trading_symbol(order),
        "tt": "B" if str(order.get("transaction_type") or "BUY").upper() == "BUY" else "S",
    }
    h = {"Auth": token, "Sid": sid, "neo-fin-key": "neotradeapi", "Accept": "application/json"}
    code, resp = _http("POST", base + "/quick/order/rule/ms/place", h, {"jData": json.dumps(jdata)}, form=True)
    ok = code < 300 and isinstance(resp, dict) and str(resp.get("stat") or "").lower() == "ok"
    if ok:
        return {"ok": True, "order_id": str(resp.get("nOrdNo") or ""), "status": "CONFIRMED",
                "filled_price": _price(order), "mode": "LIVE", "message": "Kotak Neo order placed", "raw": resp}
    msg = str((resp or {}).get("emsg") or (resp or {}).get("message") or (resp or {}).get("error") or (resp or {}).get("raw") or resp)[:300] if resp else ""
    return {"ok": False, "order_id": "", "status": "REJECTED", "filled_price": 0, "mode": "LIVE",
            "message": f"Kotak Neo rejected order (HTTP {code}): {msg}", "raw": resp}


def kotak_positions(c):
    try:
        token, sid, base = _kotak_login(c)
        h = {"Auth": token, "Sid": sid, "neo-fin-key": "neotradeapi", "Accept": "application/json"}
        code, resp = _http("GET", base + "/quick/user/positions", h)
        ok = code < 300 and not (isinstance(resp, dict) and str(resp.get("stat") or "").lower() in ("not_ok", "error"))
        return {"ok": ok, "status": code, "data": resp}
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}


# ---------------------------------------------------------------------------
# OAuth code -> access token exchange (used by /backend/broker/callback)
# ---------------------------------------------------------------------------
def _sha256_hex(text):
    return hashlib.sha256(str(text).encode("utf-8")).hexdigest()


def exchange_token(broker_name, broker_row, params, redirect_uri=""):
    """Exchange an OAuth code / request_token for an access token. Returns {ok, access_token, message}."""
    name = _canon(broker_name)
    c = _creds(broker_row) if broker_row is not None else {}
    p = {str(k).lower(): str(v or "").strip() for k, v in (params or {}).items()}
    try:
        if name == "ZERODHA":
            req = p.get("request_token") or p.get("code") or p.get("auth_code")
            api_key = str(c.get("api_key") or "").strip()
            secret = str(c.get("pwd") or "").strip()
            if not (req and api_key and secret):
                return {"ok": False, "message": "Zerodha needs request_token, API Key and API Secret"}
            checksum = _sha256_hex(api_key + req + secret)
            code, resp = _http("POST", broker_base("ZERODHA") + "/session/token",
                               {"X-Kite-Version": "3", "Accept": "application/json"},
                               {"api_key": api_key, "request_token": req, "checksum": checksum}, form=True)
            data = resp.get("data") if isinstance(resp, dict) and isinstance(resp.get("data"), dict) else {}
            tok = str(data.get("access_token") or "")
            if code < 300 and tok:
                return {"ok": True, "access_token": tok, "message": "Zerodha access token generated and saved"}
            return {"ok": False, "message": "Zerodha token exchange failed (HTTP %s): %s" % (code, str((resp or {}).get("message") or resp)[:200])}
        if name == "FYERS":
            auth_code = p.get("auth_code") or p.get("code")
            app_id = str(c.get("api_key") or "").strip()
            secret = str(c.get("pwd") or "").strip()
            if not (auth_code and app_id and secret):
                return {"ok": False, "message": "Fyers needs auth_code, App Client ID and Secret Key"}
            body = {"appIdHash": _sha256_hex(app_id + ":" + secret), "code": auth_code, "grant_type": "authorization_code"}
            code, resp = _http("POST", broker_base("FYERS") + "/api/v3/token", {"Accept": "application/json"}, body)
            tok = ""
            if isinstance(resp, dict):
                tok = str(resp.get("access_token") or resp.get("accessToken") or "")
                if not tok and isinstance(resp.get("data"), dict):
                    tok = str(resp["data"].get("access_token") or "")
            if code < 300 and tok:
                return {"ok": True, "access_token": tok, "message": "Fyers access token generated and saved"}
            return {"ok": False, "message": "Fyers token exchange failed (HTTP %s): %s" % (code, str((resp or {}).get("message") or resp)[:200])}
        if name == "UPSTOX":
            auth_code = p.get("code") or p.get("auth_code")
            api_key = str(c.get("api_key") or "").strip()
            secret = str(c.get("pwd") or "").strip()
            redir = str(c.get("dob") or "").strip()
            if not redir.startswith("http"):
                redir = redirect_uri
            if not (auth_code and api_key and secret and redir):
                return {"ok": False, "message": "Upstox needs code, API Key, Secret Key and Redirect URI"}
            code, resp = _http("POST", broker_base("UPSTOX") + "/v2/login/authorization/token", {"Accept": "application/json"},
                               {"code": auth_code, "client_id": api_key, "client_secret": secret,
                                "redirect_uri": redir, "grant_type": "authorization_code"}, form=True)
            tok = ""
            if isinstance(resp, dict):
                tok = str(resp.get("access_token") or "")
                if not tok and isinstance(resp.get("data"), dict):
                    tok = str(resp["data"].get("access_token") or "")
            if code < 300 and tok:
                return {"ok": True, "access_token": tok, "message": "Upstox access token generated and saved"}
            return {"ok": False, "message": "Upstox token exchange failed (HTTP %s): %s" % (code, str((resp or {}).get("message") or resp)[:200])}
        if name == "ALICEBLUE":
            auth_code = p.get("auth_code") or p.get("authcode") or p.get("code")
            uid = str(c.get("userid") or "").strip()
            secret = str(c.get("pwd") or "").strip()
            if not (auth_code and uid and secret):
                return {"ok": False, "message": "Alice Blue needs authCode, User ID and API Secret"}
            checksum = _sha256_hex(uid + auth_code + secret)
            code, resp = _http("POST", broker_base("ALICEBLUE") + "/open-api/od/v1/vendor/getUserDetails",
                               {"Accept": "application/json"}, {"checkSum": checksum})
            tok = str((resp or {}).get("userSession") or "") if isinstance(resp, dict) else ""
            if code < 300 and tok:
                return {"ok": True, "access_token": tok, "message": "Alice Blue userSession generated and saved"}
            return {"ok": False, "message": "Alice Blue session exchange failed (HTTP %s): %s" % (code, str((resp or {}).get("emsg") or (resp or {}).get("message") or resp)[:200])}
    except Exception as e:
        return {"ok": False, "message": f"{name} token exchange error: {e}"}
    return {"ok": False, "message": f"{name} does not support automatic token exchange"}


# ---------------------------------------------------------------------------
# Dispatcher
# ---------------------------------------------------------------------------
_ADAPTERS = {
    "DHAN": (dhan_place_order, dhan_positions),
    "ANGEL": (angel_place_order, angel_positions),
    "ZERODHA": (zerodha_place_order, zerodha_positions),
    "FYERS": (fyers_place_order, fyers_positions),
    "UPSTOX": (upstox_place_order, upstox_positions),
    "ALICEBLUE": (aliceblue_place_order, aliceblue_positions),
    "GROWW": (groww_place_order, groww_positions),
    "KOTAK": (kotak_place_order, kotak_positions),
}


def place_order(broker_name, broker_row, order, live=True):
    """Place an order. live=False -> paper fill. live=True -> broker adapter (paper fallback on missing token)."""
    name = _canon(broker_name)
    if not live:
        r = paper_order(order)
        r["fallback_reason"] = ""
        return r
    if name not in _ADAPTERS or not broker_row:
        r = paper_order(order)
        r["fallback_reason"] = "No live adapter/credentials for this broker — paper fill used"
        return r
    fn = _ADAPTERS[name][0]
    c = _creds(broker_row)
    try:
        res = fn(c, order)
        if not res.get("ok"):
            paper = paper_order(order)
            paper["fallback_reason"] = res.get("message") or "broker rejected order"
            paper["live_attempt"] = {"ok": False, "message": res.get("message"), "raw": res.get("raw")}
            paper["order_id"] = paper["order_id"]
            if res.get("security_id"):
                paper["security_id"] = res.get("security_id")
            return paper
        return res
    except BrokerError as e:
        paper = paper_order(order)
        paper["fallback_reason"] = str(e)
        paper["live_attempt"] = {"ok": False, "message": str(e)}
        return paper


def positions(broker_name, broker_row):
    name = _canon(broker_name)
    if name not in _ADAPTERS or not broker_row:
        return {"ok": False, "status": 0, "data": {"message": "No live adapter for this broker"}}
    fn = _ADAPTERS[name][1]
    try:
        return fn(_creds(broker_row))
    except BrokerError as e:
        return {"ok": False, "status": 0, "data": {"message": str(e)}}
