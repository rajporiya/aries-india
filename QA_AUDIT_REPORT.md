# Senior QA / Security Audit — Aries India Research Panel

**Date:** 18 Dec 2026 (real IST) · **Target:** `http://localhost:8000` (local `aries-web` build, clean DB state)
**Method:** manual code review of `server.py` / `public/app.js` / `brokers.py` + live black-box testing against the running server with 5 temporary roles (admin, subadmin, 3 clients + public attacker) — every finding below was reproduced live. All test accounts/data were removed afterwards; settings, permissions and passwords restored.

---

## Summary

| # | Severity | Finding | Where |
|---|---|---|---|
| 1 | **CRITICAL** | Forgot-password returns the reset code on-site → any account (incl. SuperAdmin/Admin) takeover | `POST /backend/forgot-password` → `POST /backend/reset-password` |
| 2 | **CRITICAL** | Public login page shows working SuperAdmin / Admin / SubAdmin credentials (“Demo accounts — click to fill”) | `#/login` (`renderLogin`) |
| 3 | **HIGH** | Razorpay verify: client can pay for a cheap plan and activate any expensive plan (`plan_id` from request body) | `POST /backend/payment/verify` |
| 4 | **HIGH** | Razorpay verify replay: same payment/signature can be submitted repeatedly → unlimited subscription extension | `POST /backend/payment/verify` |
| 5 | **HIGH** | Free plan abuse: unlimited `/subscribe/free` stacking, demo→live `account_type` escalation, invalid free-plan durations, unlimited free signups | `POST /backend/subscribe/free`, `POST /backend/register` |
| 6 | **HIGH** | AdminPermission bypass: denied modules still accessible through unmapped endpoints (Signals, Strategy Bots/Scripts, Strategy Tags, Strategy Today, TradingStatus, Scripts) | `_module_denied` in `server.py` |
| 7 | **MEDIUM** | SubAdmin can list and modify tickets of clients outside their scope (IDOR) | `GET /backend/tickets`, `PUT /backend/tickets/reply` |
| 8 | **MEDIUM** | Unhandled exception → HTTP 500 on invalid plan price | `POST /backend/addnewplan` |
| 9 | **MEDIUM** | No validation on plan price/duration (negative price/duration, 100-year free plan accepted) | `POST /backend/addnewplan` |
| 10 | **MEDIUM** | Client update accepts invalid `plan_id` (corrupts data), invalid `account_type`, invalid `service_end` (shows Active forever) | `PUT /backend/updateclient` |
| 11 | **MEDIUM** | Broker credentials/PINs stored in plaintext in SQLite; “connected / Live Trading ON” without validating credentials | `broker_accounts`, `POST /backend/ConnectBroker`, `POST /backend/Broker` |
| 12 | **MEDIUM** | Weak/default credentials everywhere (`client123`, `admin123`, `subadmin123`, `super123`), no forced password change | client create, login page |
| 13 | **LOW** | Registration allows HTML metacharacters in usernames (`qa_bad"<x>` accepted) — no XSS found in tested pages, but input policy is unsafe | `POST /backend/register` |
| 14 | **LOW** | 6 SPA pages are defined twice in `app.js` (dead code; last definition silently wins) | `public/app.js` |
| 15 | **LOW** | SubAdmin can read live-trading/broker status of non-scoped clients | `GET /backend/TradingStatus/{username}` |
| 16 | **LOW** | Ticket reply returns success for non-e xistent ticket IDs (silent no-op); subadmin scope | `PUT /backend/tickets/reply` |
| 17 | **LOW** | `_client_ip()` ignores `X-Forwarded-For` → behind a reverse proxy all users share one rate-limit bucket (global lockouts) | `server.py` `_client_ip` |
| 18 | **LOW** | Demo clock hardcoded `TODAY = 2026-12-17` on server and `TODAY_STR` in `app.js` (status/validity use fixed date, not today) | `server.py`, `public/app.js` |
| 19 | **LOW** | Rate limiter is in-memory only (resets on restart; not shared across workers) | `_RATE_BUCKETS` |

---

## Detailed findings & evidence

### 1. CRITICAL — Forgot-password reset code returned on-site → full account takeover
- **Code:** `api_forgot_password` returns `{"Status": true, "delivery": "onsite", "demo_code": "<6 digits>"}` whenever SMTP is not configured (current state: `smtp_host` is empty).
- **Reproduced live:**
  - `POST /backend/forgot-password {"identifier":"superadmin"}` → `HTTP 200` `Status=true, delivery="onsite", demo_code="486432"`.
  - `POST /backend/reset-password {"identifier":"superadmin","code":"486432","new_password":"Hacked@123","confirm_password":"Hacked@123"}` → `Status=true — Password reset successfully`.
  - `POST /backend/login {"Username":"superadmin","password":"Hacked@123"}` → `Status=true, role=superadmin, token issued`.
- **Impact:** anyone on the internet can take over **any** account including SuperAdmin and Admin in one request (rate limit of 3 requests / 15 min is irrelevant — one request is enough).
- **Fix:** never put the code in the HTTP response; deliver only via email/SMS or show it only in an explicit local-dev mode protected by an env flag AND bind to localhost. Invalidate sessions, log/alert resets, require email possession.

### 2. CRITICAL — Public login page exposes working admin credentials
- **Code/UI:** `renderLogin` renders the “Demo accounts — click to fill” box with working `superadmin / super123`, `admin / admin123`, `subadmin / subadmin123` and fills the form on click.
- **Impact:** anyone who opens the site can sign in as SuperAdmin/Admin. The default passwords are also weak and there is no forced-change flow.
- **Fix:** remove the demo box for production builds, set strong unique passwords, force change on first login, optionally disable public SuperAdmin login URL.

### 3. HIGH — Payment verification plan-swap fraud (when Razorpay is enabled)
- **Code:** `api_payment_verify` reads `plan_id = body.get("plan_id")` and activates that plan; the stored order (`payments.plan_id`, `payments.amount`) is ignored. The HMAC signature only covers `order_id|payment_id`, not the plan or amount.
- **Reproduced live (temporary test keys `rzp_test_qa` / `qa_secret_123`, test order record: Basic Plan ₹1,999):**
  - Valid signature for `order_qa_cheap|pay_qa_fake1` + `plan_id: 4` → `Status=true — Premium Pro activated till 2027-04-16` (₹9,999 / 90-day plan for a ₹1,999 order).
- **Fix:** take plan exclusively from the `payments` row for that order; verify `amount` equals plan price; activate only if `status IN ('CREATED','PENDING')`; optionally include plan/amount in the order notes and re-check with Razorpay.

### 4. HIGH — Payment verification replay
- **Code:** same function; after a payment is marked PAID it still re-activates the subscription on every resubmission.
- **Reproduced live:** submitting the identical `{razorpay_order_id, razorpay_payment_id, razorpay_signature, plan_id:4}` a second time → `Status=true — Premium Pro activated till 2027-07-15` (service_end extended by another 90 days, from 2027-04-16).
- **Fix:** reject if the `payments` row is already `PAID` (idempotency + unique `gateway_payment_id`), and check that `gateway_payment_id` is not used by another order.

### 5. HIGH — Free plan / signup abuse
- **`POST /subscribe/free`** accepts any plan whose price ≤ 0, with no cooldown/once-only rule:
  - Expired demo client `qa_gamma` (service_end 2026-12-01): dashboard returned `403 SUBSCRIPTION_REQUIRED`; after `/subscribe/free {plan_id:2}`:
    - call #1 → `Free Demo Account activated till 2026-12-24` (`account_type` changed **demo → live**)
    - call #2 → `2026-12-31`, call #3 → `2027-01-07` → dashboard now `200`
  - With an admin-created plan `price 0, duration 36500` → `activated till 2126-12-14`.
- **`POST /register`** with the free plan creates unlimited active accounts + panels with no captcha/rate-limit: `qa_spam1`, `qa_spam2` both `Status=true, requires_payment=false, subscription_active=true` (7-day stacking each). Register with paid plan correctly gates.
- **Impact:** permanent free access, demo accounts escalated to live `account_type`, spam account/panel bloat, 100-year plans.
- **Fix:** allow free plan once per user (or only on signup, not repeatable), never extend a free plan; don’t force `account_type='live'` in `activate_subscription` for demo/free plans; validate plan duration (e.g., 1–365 days); add rate-limit/captcha/email verification to `/register`.

### 6. HIGH — AdminPermission matrix bypass via unmapped endpoints
- **Code:** `_module_denied` only maps a subset of paths for 12 modules. Signals, Strategy Bots/Scripts, Strategy Tags, Strategy Today, `/scripts/all`, `/TradingStatus/...`, `POST /Broker`, `POST /ConnectBroker` are not mapped.
- **Reproduced live:** SuperAdmin set **all 12 modules** for `admin` to `view=false, edit=false`. Results with the same admin token:
  - Blocked correctly: `GET /clients` 403, `GET /panels` 403, `GET /admin-trades` 403, `GET /reports/client-activity` 403, `POST /addnewplan` 403.
  - **Still allowed:** `GET /admingrouptable` 200, `GET /StrategyTag` 200, **`POST /ChartingStretegyTag` 200 “Strategy Tag added”**, `GET /signals` 200, `GET /strategy-today` 200, `GET /scripts/all` 200, `GET /TradingStatus/qa_beta` 200.
  - By code reading also unmapped: `POST /signals`, `POST /signals/generate`, `POST /strategy-today/test`, `/AdminAddscript`, `/deletegroup`, `/Continue`, `/Discontinue`, `/Squareoff`, `POST /Broker`, `POST /ConnectBroker`.
- **Fix:** map every admin/subadmin endpoint to a module (add modules for Signals / Strategy Bots / Strategy Tags / Strategy Today) and enforce on all methods; also hide restricted menu items in the UI.

### 7. MEDIUM — SubAdmin ticket IDOR (read + reply/close other clients’ tickets)
- **Reproduced live:** `qa_sub` (only owns `qa_alpha`) called `GET /tickets` → response contained `qa_beta`’s ticket (`QA Beta ticket SECRET`); then `PUT /tickets/reply {id: <beta ticket>, reply: "SUBADMIN-INJECTED-REPLY", status: "Closed"}` → `HTTP 200 {"Status":true}`; admin view confirmed the ticket became `Closed` with the injected reply.
- Q&A, Bugs, Plan Requests, Client IP are properly scoped for subadmin — only tickets are not.
- **Fix:** filter tickets for subadmin to `username IN (own clients) ∪ {self}` and enforce the same check before replying.

### 8. MEDIUM — Unhandled exception → HTTP 500
- `POST /backend/addnewplan {"name":"QA Bad Plan","price":"abc","duration_days":"xyz","categories":["Scalping"]}` → **HTTP 500** `{"status":false,"Status":false,"message":"Server error: could not convert string to float: 'abc'"}`.
- **Fix:** coerce/validate `price` & `duration_days` in try/except and return a clean 200/400 validation message; add a generic JSON error wrapper for handler exceptions.

### 9. MEDIUM — No validation of plan price/duration
- `POST /addnewplan {name:'QA Neg Plan', price:-500, duration_days:-30}` → accepted (plan #6 created).
- `POST /addnewplan {name:'QA Century Plan', price:0, duration_days:36500}` → accepted (plan #7) and later activated for **2126-12-14**.
- **Fix:** price ≥ 0 (or > 0 for paid), 1 ≤ duration_days ≤ 3650, unique non-empty name, categories whitelist.

### 10. MEDIUM — Client update accepts invalid plan/account_type/service_end
- `PUT /updateclient {id:<qa_beta>, plan_id:"notaplan"}` → `Status=true`; client `plan_id` became the text `notaplan` (plan shows “-”) — corrupts the record.
- `PUT /updateclient {id:<qa_beta>, account_type:"superhacker", service_end:"not-a-date"}` → `Status=true`; client status displayed **active** because `"not-a-date" >= TODAY` (string comparison) — invalid date silently means “never expires”; arbitrary `account_type` bypasses the `== "demo"` live-trading guard.
- **Fix:** verify `plan_id` exists in `plans`; `account_type ∈ {live, demo, trial3}`; strict `service_end` `YYYY-MM-DD` validation; ignore/reject unknown fields.

### 11. MEDIUM — Broker secrets stored in plaintext; connection not validated
- `broker_accounts` stores `api_key`, `api_secret`, `auth_key`, `pin` etc. unencrypted in `aries.db` (no encryption layer in `server.py` / `brokers.py`).
- `POST /ConnectBroker {enable:true}` simply sets `connected=1`, `live_trading=1`, `panels.trading_status='On'` without calling the broker — placeholder credentials (e.g., `A12345`) count as “Connected / Live ON”. Actual orders later fall back to paper only because `engine_live_exec=0`.
- **Fix:** encrypt secrets at rest or keep them in env/secret store; test credentials against the broker on connect; show “Connected” only after a successful broker API call; never return `has_credentials` for empty placeholders.

### 12. MEDIUM — Default / weak credentials and no forced change
- Login page shows admin passwords; new clients default to `client123` (placeholder “default: client123”) and subadmins default to `subadmin123`; SuperAdmin/Admin seeded passwords are weak. `register` allows 4-character passwords.
- **Fix:** strong password policy (≥ 8 chars, mix), generate random onboarding passwords or email invite links, force change on first login, remove demo credentials from the public page.

### 13–19. LOW / code quality
- **13. Username validation:** `register` accepted `qa_bad"<x>` (only length/no-space checked). XSS test with `<img src=x onerror=...>` payloads in client name, profile name, ticket subject/message, Q&A, bug title/description/steps, transaction note fired **no** script on admin/superadmin/subadmin/client pages tested (escaping is solid), but usernames should be restricted to `[a-z0-9_.-]` (3–30) as defense-in-depth.
- **14. Duplicate functions in `public/app.js`:** `pageSignals`, `pageTradeHistory`, `pageTradeResponse`, `pageReconciliation`, `pagePanelTrack`, `pageOptionChain` are each defined twice (first definition dead). Remove older copies — maintenance risk (editing the wrong copy has no effect).
- **15. `GET /TradingStatus/{username}`:** subadmin can query non-scoped clients (returns connected/has_broker/account_type/live_trading). Restrict to admin or own clients.
- **16. `PUT /tickets/reply`:** returns `Status:true` for non-existent ticket IDs (no row-exists check); `UPDATE` affects 0 rows silently.
- **17. `_client_ip()`** returns `self.client_address[0]` and ignores `X-Forwarded-For`: behind Nginx/Caddy all requests look like `127.0.0.1` → per-IP login/forgot limits become global (one attacker can lock everyone out, and rate limits are shared across all users). Use trusted-proxy header parsing for deployment.
- **18. Demo clock:** `TODAY = "2026-12-17"` in `server.py` and `TODAY_STR = '2026-12-17'` in `app.js` — subscription status, validity date maths (“Monthly → 2027-01-16”), expiry alerts use a fixed date, not real today (real date 18 Dec 2026 → 1-day drift). Replace with real `ist_now().date()` for production.
- **19. Rate limiter:** `_RATE_BUCKETS` is per-process in-memory; resets on restart and won’t work with multiple workers. Fine for single process, note for scaling.

---

## What passed (controls verified working)

- **Client (user) data scoping:** `/clients` returns empty (no other clients), `/panels`, `/positions?username=other`, `/orders`, `/traderesponse`, `/Tradehistory` with `Username=other`, `/netpnl`, `/reconciliation`, `/user/admin-trades` — no cross-client leaks; `POST /positions/close` (other’s position) → 403; `POST /user/script-toggle` (other’s client_script row) → 404; `PUT /updateclient`, `DELETE /deleteclient`, `PUT /panels/update`, `POST /panels/delete`, `POST /admin-trades/send`, `PUT /plan-requests/review` → 403/404.
- **SubAdmin scoping:** `/clients`, `/panels`, `/positions`, `/orders`, `/traderesponse`, `/Tradehistory`, `/plan-requests`, `/qa`, `/bugs`, `/clientip` only own clients (except tickets — finding 7); `PUT /updateclient` on non-owned client → 403 “You can only manage your own clients”; `/signals`, `/admin-trades/send`, `/account/transaction-requests/all`, `/AdminBroker`, `/payment/config`, `/system/settings`, `/ai-research/*`, `/permissions`, `/superadmin/*` → 403.
- **Admin/SuperAdmin separation:** `/permissions` save is SuperAdmin-only; SuperAdmin-only endpoints reject admin/subadmin/user.
- **Payment-gate & subscription gate:** expired client dashboard blocked with `403 SUBSCRIPTION_REQUIRED` until activation; Razorpay verify rejects invalid signature and missing secret.
- **XSS:** stored HTML payloads tested on admin/superadmin/subadmin/client pages — all rendered escaped (no script execution, no injected `<img>`).
- **Auth basics:** passwords PBKDF2-HMAC-SHA256 (hashed), session tokens 24-byte random hex, single active session, password change keeps only current session, login lockout after 5 failed attempts, forgot/reset rate limits exist.

---

## Recommended fix order
1. Remove `demo_code` from forgot-password response + remove demo credential box & change default passwords **(Critical 1, 2, 12)**.
2. Fix payment verify (plan from order row, amount check, PAID/replay guard) **(High 3, 4)**.
3. Fix free-plan abuse + registration abuse + plan validation **(High 5, Medium 8, 9, 10)**.
4. Complete AdminPermission mapping **(High 6)**.
5. Scope SubAdmin tickets **(Medium 7)** and move broker secrets to encrypted storage **(Medium 11)**.
6. Clean-up low items (duplicate JS functions, username allowlist, `_client_ip`, real clock, TradingStatus scope, reply row check).
