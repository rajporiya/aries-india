# Senior QA / Security Review — Aries Local App

**Date:** 30 December 2026 (IST)  
**Target:** `http://localhost:8000` (local running build)  
**Method:** Source review + controlled black-box API testing with the existing Admin account and one temporary Free Demo client.  
**Safety:** The temporary client was deleted and its sessions, payment record, panel, allotments, wallet rows, logs, tags and rate-limit rows were removed afterward. No production/external user data was modified.

---

## Issue summary

| # | Severity | Issue | Location |
|---|---|---|---|
| 1 | **HIGH** | Any logged-in client can read every client's name, username, IP address, account type and expiry via `/backend/clientip` | `server.py: api_client_ip` |
| 2 | **HIGH** | `/backend/settings` returns payment/SMTP settings to ordinary clients; currently empty but would expose secrets once configured | `server.py: api_settings_get` |
| 3 | **HIGH (functional)** | Clients cannot open their own Trade History — `/backend/Tradehistory` returns 403 for user role | `server.py: api_trades`, route role map |
| 4 | **MEDIUM** | Clients can read all internal bot/script configs through `/backend/admingrouptable` and `/backend/groupstrategies` | `server.py: api_groups`, `api_group_strategies` |
| 5 | **MEDIUM** | Trade History loads the complete trade table into memory and sends the full dataset every 6 seconds | `server.py: api_trades`, `TradeHistoryPage.tsx` |
| 6 | **MEDIUM** | SubAdmin can create a client assigned to any other SubAdmin by supplying `subadmin_id` | `server.py: api_client_create` |
| 7 | **MEDIUM** | Missing browser security headers on HTML/API responses | `Handler._send` / static responses |
| 8 | **LOW–MEDIUM** | Login/logout activity timestamps are hard-coded to 2026-12-17 12:00 instead of real time | `server.py: api_login`, `api_logout`, `log_activity` |
| 9 | **LOW (functional)** | When SMTP is not configured, password reset code is only printed to server console; user/admin has no delivery path | `server.py: api_forgot_password` |

---

## 1. HIGH — Client PII exposure through `/backend/clientip`

**What I tested**

1. Registered a temporary Free Demo client.
2. Called `GET /backend/clientip` using that ordinary client token.
3. Response was HTTP 200 and returned all client rows with these fields:
   - `username`
   - `name`
   - `ip_address`
   - `account_type`
   - `status`
   - `service_end`

**Observed result**

```text
clientip 200 rows 3 fields ['account_type', 'ip_address', 'name', 'service_end', 'status', 'username']
```

**Why it happens**

`api_client_ip(user)` only scopes the query for `subadmin`. For every other role, including `user`, it returns all `role='user'` rows:

```python
if user["role"] == "subadmin":
    rows = ... subadmin_id=? ...
else:
    rows = conn.execute("SELECT * FROM users WHERE role='user' ORDER BY id").fetchall()
```

The Client IP page is supposed to be Admin/SubAdmin-only.

**Impact**

A free self-registered demo client can enumerate all clients and collect names, usernames, last IP addresses and service-expiry data. This is a privacy/security issue and should be fixed before exposing the panel publicly.

**Fix**

Explicitly require `admin`/`superadmin` for full access and allow `subadmin` only for assigned clients. Reject `user` with 403.

---

## 2. HIGH — `/backend/settings` returns secret-bearing settings to any authenticated user

**What I tested**

Called `GET /backend/settings` using the temporary client token.

**Observed result**

```text
settings 200 Data keys 37
```

The response includes settings keys used by the payment and mail systems, including:

- `razorpay_key_secret`
- `smtp_pass`
- `smtp_user`
- `razorpay_key_id`
- `upi_id`
- other system/configuration fields

The current local DB has empty SMTP/Razorpay values, so no real secret was exposed during this test. The code path is still unsafe: once real credentials are entered in Payment Settings or SMTP settings, any logged-in client can retrieve them.

**Why it happens**

`api_settings_get(self, user)` performs no role check and returns `_settings_dict(conn)` unfiltered. The route is only behind the standard auth/subscription gate.

**Impact**

- Full payment-gateway secret leak if Razorpay is configured.
- SMTP credential leak if email is configured.
- Internal system configuration disclosure.

**Fix**

- Restrict `GET /settings` to Admin/SuperAdmin, or return a public/read-only whitelist to clients.
- Never return `smtp_pass` or `razorpay_key_secret`; return masked status flags instead, as `api_payment_config_get` already does.

---

## 3. HIGH (functional) — Clients cannot access Trade History

**What I tested**

Using the temporary client token:

```text
POST /backend/Tradehistory
→ HTTP 403
→ "Trade History is available only to Admin"
```

Using the Admin token, the same endpoint returns HTTP 200 and the full trade table.

**Additional routing mismatch**

- `/user/tradehistory` renders the shared `TradeHistoryPage`.
- `ROUTE_ROLES['/user/tradehistory']` is currently `['admin']`, not `['user']`.
- The user sidebar does not include a working Trade History tab.
- The user menu has `Trade Response` and `Net P&L`, but no own-trade history screen.

This conflicts with the documented client panel and with the Master Research client flow, where users can inspect their own trade history.

**Fix**

- In `api_trades`, allow `user` with `_trade_scope(...)` forced to the caller's own username; keep Admin/SuperAdmin/SubAdmin scoping separately.
- Correct `ROUTE_ROLES['/user/tradehistory']` to include `'user'`.
- Add the Trade History sidebar item for `user`.

---

## 4. MEDIUM — Internal bot/script configuration exposed to clients

**What I tested**

With the temporary client token:

```text
GET /backend/admingrouptable
→ 200, 9 groups, 14 script entries

POST /backend/groupstrategies {"Group":"MR200"}
→ 200, 3 items with full config returned in config
```

`api_groups` and `api_group_strategies` have no role check. They expose all bot configurations, symbols, owners, task states and internal strategy parameters to any authenticated role.

**Impact**

- Leaks internal automation configuration and proprietary strategy setup.
- Makes future authorization mistakes easier because strategy endpoints are accessible without role checks.

**Fix**

Require `admin` or `superadmin` for full bot/script configuration endpoints; give SubAdmin a read-only explicitly scoped view if required. Never expose internal configs to normal users.

---

## 5. MEDIUM — Trade History performance and payload size

**Measured with Admin token**

```text
POST /backend/Tradehistory
status 200
time   0.65 s
bytes  1,194,417 (~1.19 MB)
rows   1,480
```

The endpoint loads every matching trade into Python, derives contract/live metadata, and returns the full list. The page then filters, sorts and paginates only in the browser. It repeats the request every 6 seconds while the page is open.

**Impact**

At 10k–100k trades this becomes slow, memory-heavy and expensive for every open Admin tab. It also creates unnecessary network traffic and can cause the 6-second refresh to overlap/skip work.

**Fix**

- Move pagination, sorting and filtering to SQL with bounded `LIMIT/OFFSET`.
- Return only visible columns for the current page.
- Return aggregate KPIs from a separate bounded summary query.
- Use a manually controlled refresh or longer polling interval for large datasets.

---

## 6. MEDIUM — SubAdmin can assign a new client to another SubAdmin

**Code review**

`api_client_create` accepts `subadmin_id` from the request body:

```python
sub_id = body.get("subadmin_id") or (user["id"] if user["role"] == "subadmin" else None)
```

For a SubAdmin caller it never forces `sub_id` to the caller's own ID. A SubAdmin can create a client attached to a different SubAdmin. `api_client_update` had the corresponding field removed for SubAdmin, but creation does not.

**Fix**

For `user["role"] == "subadmin"`, always force `subadmin_id = user["id"]`; ignore the body value. Also reject attempts to move existing clients to another SubAdmin.

---

## 7. MEDIUM — Missing security headers

**Observed response headers on `/` and API endpoints**

Present:

- `Content-Type`
- `Content-Length`
- `Cache-Control: no-store`
- `Server: AriesPanel/1.0 Python/3.14.3`

Missing:

- `Content-Security-Policy`
- `X-Frame-Options` / CSP `frame-ancestors`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy`
- `Permissions-Policy`
- HSTS when served over HTTPS

**Impact**

- Admin panel can be embedded in third-party frames (clickjacking).
- No CSP defense-in-depth if an injection/third-party script issue appears later.
- Server stack/version information is disclosed.

**Fix**

Add security headers in `_send` and `_file` (or reverse proxy), and consider a restrictive CSP/Frame-Ancestors policy for the SPA.

---

## 8. LOW–MEDIUM — Audit log timestamps are hard-coded

**Code locations**

- `api_login` inserts login activity using `datetime(2026, 12, 17, 12, 0, 0)`.
- `api_logout` does the same.
- `log_activity()` also uses the fixed date.

**Observed in UI**

Admin Dashboard's Recent Activity showed the Admin Login at `2026-12-17 12:00:00`, although the login occurred on 2026-12-30.

**Impact**

Audit and activity logs cannot be trusted for investigations, monitoring or login history.

**Fix**

Use `ist_now().strftime("%Y-%m-%d %H:%M:%S")` in all login/logout/activity writes.

---

## 9. LOW (functional) — Password reset is unusable without SMTP

When SMTP is not configured, `/backend/forgot-password` prints the six-digit code only to the server console and returns `delivery: manual`. There is no admin UI to view or deliver the code, and the user receives only a generic message. A password-forgotten client cannot recover access without server console access.

**Fix**

Either configure SMTP/SMS and disable manual delivery in production, or provide a secure admin-only reset workflow/code delivery mechanism. Do not return the code in the public HTTP response.

---

## Previously reported issues that appear fixed in current code

These should still be re-tested after production configuration, but current code shows fixes:

- Forgot-password no longer returns `demo_code` in HTTP response.
- Public login demo-credential box is removed.
- Payment verification now reads plan from stored payment row and checks plan/amount mismatch and replay.
- Free-plan activation blocks second activation per account.
- Registration validates username/password and rate-limits signups.
- Ticket read/reply scope for SubAdmin checks ownership.
- Broker credentials use an encrypted storage format at rest.
- Admin permission mapping now includes more modules/endpoints.
- Browser dynamic date is used for most current-day logic.

---

## Recommended fix order

1. Fix `/clientip` role scoping (**Issue 1**) and remove secrets from `/settings` (**Issue 2**).
2. Restore client Trade History access and correct route roles (**Issue 3**).
3. Lock down bot/script configuration endpoints (**Issue 4**).
4. Enforce SubAdmin `subadmin_id` ownership on client creation (**Issue 6**).
5. Add security headers and correct activity timestamps (**Issues 7, 8**).
6. Refactor Trade History to server-side pagination/aggregation (**Issue 5**).
7. Improve password-reset delivery when SMTP is unavailable (**Issue 9**).
