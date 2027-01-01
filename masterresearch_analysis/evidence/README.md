# Evidence scope

- `manifest.json`: URL, byte count, SHA-256, and local temporary path for the public JavaScript download inventory.
- `static_inventory.json`: route strings, lazy chunks, external-host literals, and backend path candidates extracted from the downloaded files.
- `rea-evidence-bundle.zip`: compressed retained REA investigation checkpoint (contains `rea-evidence-bundle.json`).

The downloaded JavaScript remains in the session temporary directory and is not duplicated here. Runtime API observations were made through the account's ordinary logged-in browser session. Sensitive profile values, authentication material, IP addresses, referral identifiers, and broker credentials are not included in these deliverables.

Static route/API candidates do not prove runtime reachability, permission, or backend implementation. See the main report for coverage limits.
