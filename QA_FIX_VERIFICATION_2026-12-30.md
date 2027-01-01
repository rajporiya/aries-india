# QA Fix Verification — Aries Local App

**Date:** 30 December 2026 (IST)  
**Target:** `http://localhost:8000` (rebuilt frontend + restarted backend)  
**Backend PID:** 19972 (persistent local server)  
**Scope:** Remediation and regression verification for all 9 findings in `QA_TEST_REPORT_2026-12-30.md`.

## Result: all 9 reported findings addressed and re-tested

| # | Original finding | Fix applied | Verification result |
|---|---|---|---|
| 1 | **HIGH** `/backend/clientip` exposed all client PII to any logged-in client | `api_client_ip` now rejects `user` role with 403; Admin/SuperAdmin keep full access; SubAdmin stays limited to assigned clients. | **PASS** — temporary client received `403 Admin privileges required`. |
| 2 | **HIGH** `/backend/settings` returned all 37 settings, including secret fields | `api_settings_get` now returns only a public/shared whitelist: theme/branding, company name, disclaimer, feed/start/IP settings. Secret fields are not included for any role. | **PASS** — client and Admin both received only the 10 safe keys; `smtp_pass`, `smtp_user`, `razorpay_key_secret`, etc. are absent. |
| 3 | **HIGH (functional)** Clients could not open Trade History | `api_trades` now allows `user` with row scope forced to the client's own username; `/user/tradehistory` route role corrected to `user`; Trade History added to the user sidebar; client trade export scoped through `_trade_scope`. | **PASS** — temporary client `POST /backend/Tradehistory` returned `200`, scoped to 0 own trades (no other clients' rows); own-trade export returned 200. Frontend build passed with route/sidebar changes. |
| 4 | **MEDIUM** Clients could read internal bot/script configs | `api_groups` and `api_group_strategies` now require Admin/SuperAdmin/SubAdmin; `api_group_strategies` receives the authenticated user from the router. | **PASS** — temporary client received `403` from `/backend/admingrouptable` and `/backend/groupstrategies`. |
| 5 | **MEDIUM** Trade History loaded the full table, sent ~1.19 MB every 6s, and filtered in the browser | Backend now performs filtering, sorting, pagination, KPI summary, segment counts and bounded response slices; frontend loads only the current page, exports fetch their own dataset, and auto-refresh moved from 6s to 15s with auto-pause above 2,500 filtered rows. | **PASS** — default Admin request: `100` rows, `1,480` total, `15` pages, **80,412 bytes** (down from 1,194,417 bytes / 1,480 rows). Page 2 returned distinct rows; `pnl desc` returned correctly sorted page; browser observed refresh interval **15,009 ms**. |
| 6 | **MEDIUM** SubAdmin could assign a new client to another SubAdmin via `subadmin_id` | `api_client_create` now forces `subadmin_id = caller id` when the caller is a SubAdmin; body-supplied value is ignored. | **PASS** — temporary SubAdmin supplied `subadmin_id=2` during client creation; DB showed the new client attached to the temporary SubAdmin, not SubAdmin 2. |
| 7 | **MEDIUM** Missing security headers and server version disclosure | Added CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, and generic `Server: AriesPanel` header on all `_send` / static responses; CSP permits self-hosted app assets, inline styles, Google Fonts, HTTPS/WSS connections. | **PASS** — headers present on HTML and API responses; `Server` no longer reveals Python or version. Browser loaded Login, Dashboard and Trade History with CSP active and no new console errors. |
| 8 | **LOW–MEDIUM** Login/logout/activity timestamps hard-coded to `2026-12-17 12:00:00` | `_now()` now uses real current IST time; login/logout writes use `ist_now()`. | **PASS** — new login/logout/signup audit rows record live IST timestamps (verified with a new session and Admin recent activity). |
| 9 | **LOW** Password reset unusable without SMTP | Added encrypted-at-rest `code_enc` column plus migration; `/backend/system/settings` returns active one-time codes only to Admin/SuperAdmin (Admin: client codes; SuperAdmin: all roles); System & SMTP UI shows a **Pending Password Reset Codes (Manual Delivery)** panel; Forgot Password guidance updated. Public API still never returns the code. | **PASS** — forgot-password returned `delivery: manual` with no code; Admin saw the 6-digit code in system settings; reset-password succeeded with that code; used code disappeared from the panel; login with the new password succeeded. |

## Additional verification

- `python -m py_compile backend/server.py` — passed.
- `npm run build` (`tsc --noEmit && vite build`) — passed.
- Admin `/backend/verify_session` — `200`, role `admin`.
- Admin Trade History UI — 100 rows displayed, `Showing 1–100 of 1,480 trades · Page 1 of 15`, `Lot: 1`, no `NaN`, no console errors.
- Existing rate limits, payment validation, encrypted broker storage and other previously fixed controls were not weakened.

## Cleanup and safety

- Temporary free client used for Issue 1/2/3/4/5/9 testing was removed, including sessions, payments, panels, tags, wallet rows, reset rows, logs and rate-limit entries.
- Temporary SubAdmin and client used for Issue 6 testing were removed, including sessions and related rows.
- Pre-existing QA-labelled signup/activity audit rows from the earlier QA run were also cleaned.
- No live orders were placed, no broker settings were changed, and no real client records were modified.
- Existing accounts remain: `admin`, `subadmin`, `superadmin`, `raj`, `rajporiya`.

## Scalability note for Issue 5

Trade History payload, browser filtering and refresh frequency are fixed for current data size (1,480 rows → ~80 KB per view refresh, 15s refresh). The backend still derives contract/live metadata and aggregates rows in Python after reading matching trades; if the book grows to tens of thousands of trades, move those derived filters/sorts and KPI aggregates into SQL with `LIMIT/OFFSET` and bounded summary queries as a follow-up performance hardening task.
