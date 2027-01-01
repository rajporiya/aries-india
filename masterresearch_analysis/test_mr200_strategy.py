import unittest
from decimal import Decimal

from mr200_strategy import (
    MR200SignalReplayer,
    ResearchSignal,
    ServiceConfig,
    ValidationError,
    demo_payload,
    run_payload,
)


class MR200StrategyTests(unittest.TestCase):
    def test_observed_demo_reconciles_to_website_gross_pnl(self):
        report = run_payload(demo_payload())
        summary = report["summary"]
        self.assertEqual(summary["completed_trades"], 4)
        self.assertEqual(summary["open_positions"], 0)
        self.assertEqual(summary["wins"], 3)
        self.assertEqual(summary["losses"], 1)
        self.assertEqual(summary["gross_pnl"], "1173.25")
        self.assertEqual(summary["win_rate_percent"], "75.00")
        self.assertEqual(summary["live_orders_enabled"], False)
        self.assertEqual(
            [trade["gross_pnl"] for trade in report["trades"]],
            ["620.75", "191.75", "-110.50", "471.25"],
        )
        self.assertTrue(all(trade["quantity"] == 65 for trade in report["trades"]))

    def test_fifo_matching_preserves_overlapping_entries(self):
        report = run_payload(demo_payload())
        self.assertEqual(report["trades"][2]["entry_signal_id"], "demo-5")
        self.assertEqual(report["trades"][2]["exit_signal_id"], "demo-7")
        self.assertEqual(report["trades"][3]["entry_signal_id"], "demo-6")
        self.assertEqual(report["trades"][3]["exit_signal_id"], "demo-8")

    def test_short_trade_pnl(self):
        payload = demo_payload()
        payload["signals"] = [
            {
                "_id": "short-entry",
                "type": "SE",
                "symbol": "NIFTY",
                "trade_symbol": "NIFTY05JAN2725500PE",
                "price": "100",
                "createdAt": "2026-12-30T05:00:00Z",
            },
            {
                "_id": "short-exit",
                "type": "SX",
                "symbol": "NIFTY",
                "trade_symbol": "NIFTY05JAN2725500PE",
                "price": "90",
                "createdAt": "2026-12-30T05:01:00Z",
            },
        ]
        report = run_payload(payload)
        self.assertEqual(report["summary"]["gross_pnl"], "650.00")

    def test_duplicate_signal_is_not_applied_twice(self):
        payload = demo_payload()
        payload["signals"] = [payload["signals"][0], payload["signals"][0]]
        report = run_payload(payload)
        self.assertEqual(report["summary"]["entries_applied"], 1)
        self.assertEqual(report["summary"]["open_positions"], 1)
        self.assertEqual(report["summary"]["skipped_signals"], 1)

    def test_quantity_cannot_exceed_configured_maximum(self):
        with self.assertRaises(ValidationError):
            ServiceConfig(symbol="NIFTY", lot_size=65, max_qty=65, lots=2)

    def test_inactive_service_rejects_entry(self):
        payload = demo_payload()
        payload["services"][0]["active"] = False
        payload["signals"] = [payload["signals"][0]]
        report = run_payload(payload)
        self.assertEqual(report["summary"]["entries_applied"], 0)
        self.assertEqual(report["summary"]["skipped_signals"], 1)

    def test_unmatched_exit_is_skipped(self):
        service = ServiceConfig(symbol="NIFTY", lot_size=65, max_qty=650)
        signal = ResearchSignal.from_dict(
            {
                "_id": "exit-only",
                "type": "LX",
                "symbol": "NIFTY",
                "trade_symbol": "NIFTY05JAN2725500CE",
                "price": "120",
                "createdAt": "2026-12-30T05:00:00Z",
            }
        )
        replayer = MR200SignalReplayer([service]).replay([signal])
        self.assertEqual(replayer.summary()["skipped_signals"], 1)
        self.assertEqual(replayer.summary()["gross_pnl"], "0.00")


if __name__ == "__main__":
    unittest.main()
