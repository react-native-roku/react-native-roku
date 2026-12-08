import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "deep"))
from directions import analyze_stress, assess


class SustainedNavigation(unittest.TestCase):
    def test_correct_second_key_cannot_mask_wrong_final_destination(self):
        trial = dict(route="long", complete=True, detail={"title": "Mountain route 64"},
                     back={"offset": 2520}, finalWindow={"rows": [8, 9]}, SelectGesture=True,
                     moves=[{"linkedSwapCandidateMs": 95}] * 9, expectedFocusOrder=list(range(9)),
                     settledBeforeSelect={"error": "observed Card 52 instead of Card 64"})
        self.assertFalse(assess(trial, False))
        trial["settledBeforeSelect"] = {"offset": 2520}
        self.assertTrue(assess(trial, False))
        trial["moves"][3] = {"linkedSwapCandidateMs": None}
        self.assertFalse(assess(trial, False))

    def test_marked_pair_requires_callback_and_both_swaps(self):
        step = dict(detail=True, back=True, SelectGesture=True, first={"keyToCorrectSwapMs": 104},
                    second={"keyToCorrectSwapMs": 95}, activation=False)
        self.assertTrue(assess([step], False))
        self.assertFalse(assess([step], True))
        step["activation"] = True
        self.assertTrue(assess([step], True))
        step["second"]["keyToCorrectSwapMs"] = None
        self.assertFalse(assess([step], True))

    def test_long_final_swap_must_complete_before_select(self):
        native = dict(apply=110_000_000, applyStart=109_000_000,
                      marks=[{"kind": "focus", "value": {"focus": [63]}}])
        down = dict(id=1, ts=100_000_000, name="keyEvent", key="down", press="1")
        select = dict(id=2, ts=200_000_000, name="keyEvent", key="OK", press="1")
        release = dict(select, id=3, press="0")
        back = dict(id=4, ts=400_000_000, name="keyEvent", key="back", press="1")
        step = {"id": 63, "offset": 2520}
        replay = dict(route="long", directions=[0], select=1, back=2, steps=[step],
                      complete=True, commands=[{"ok": True}] * 3)
        fixture = SimpleNamespace(
            replay=replay, keys=[down, select, back], keys_match=True, marked=True,
            rows=[down, select, release, back], native=[native], activations=[step],
            key_transfer=lambda key: {"receive": key["ts"]},
            swap_after=lambda _applied, cutoff: (
                (205_000_000, 215_000_000) if cutoff > 215_000_000 else (None, None)
            ),
            path=Path("/not-a-saved-replay"),
        )
        with patch("directions.move", return_value={}), patch("directions.marked_complete", return_value=True):
            result = analyze_stress(fixture)
        self.assertIsNone(result["moves"][0]["directKeyToEligibleSwapMs"])
