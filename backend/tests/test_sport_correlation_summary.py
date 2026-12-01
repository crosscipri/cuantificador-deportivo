import asyncio
import json
import unittest

from bson import ObjectId
from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport

from comparisons.sport_validation import (build_sport_correlation_summary, build_sport_validation,
                                          rank_against_others, router)


def session(device_id, sport, ref, dev):
    return {"_id": ObjectId(), "device_id": device_id, "sport_type": sport,
            "fc_data": {"reference": ref, "device": dev, "time": list(range(len(ref))), "step": 1}}


class FakeCursor:
    def __init__(self, docs):
        self.docs = docs

    def __aiter__(self):
        self._it = iter(self.docs)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs
        self.calls = []

    def find(self, *args, **kwargs):
        self.calls.append(args)
        return FakeCursor(self.docs)


class RankTests(unittest.TestCase):
    def test_perc_is_share_of_others_below(self):
        # 11 demás: 3 por debajo y 8 por encima → perc 27,3 %, mejores 72,7 %.
        others = [0.5, 0.6, 0.7] + [0.96 + i * 0.001 for i in range(8)]
        rank = rank_against_others(0.95, others)
        self.assertEqual((rank["worse"], rank["ties"], rank["better"], rank["n_others"]), (3, 0, 8, 11))
        self.assertEqual(rank["perc"], 27.3)
        self.assertEqual(rank["better_pct"], 72.7)
        self.assertEqual(rank["worse_pct"], 27.3)

    def test_worse_pct_matches_counts_with_eight_others(self):
        others = [0.99, 0.995, 0.98, 0.97, 0.96, 0.95, 0.5, 0.4]
        rank = rank_against_others(0.975, others)
        self.assertEqual((rank["worse"], rank["n_others"]), (5, 8))
        self.assertEqual(rank["worse_pct"], 62.5)
        self.assertEqual(rank_against_others(0.999, others)["worse_pct"], 100.0)
        self.assertEqual(rank_against_others(0.1, others)["worse_pct"], 0.0)

    def test_ties_count_half_and_empty_is_none(self):
        rank = rank_against_others(0.9, [0.8, 0.9, 0.95, 0.9])
        self.assertEqual((rank["worse"], rank["ties"], rank["better"]), (1, 2, 1))
        self.assertEqual(rank["perc"], 50.0)
        self.assertEqual(rank["better_pct"], 25.0)
        self.assertIsNone(rank_against_others(0.9, [])["perc"])
        self.assertIsNone(rank_against_others(None, [0.8])["better_pct"])
        self.assertIsNone(rank_against_others(None, [0.8])["worse_pct"])
        self.assertEqual(rank_against_others(0.9, [None, float("nan")])["n_others"], 0)


class SummaryTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c, self.biceps = ObjectId(), ObjectId(), ObjectId(), ObjectId()
        self.devices = [{"_id": self.a, "name": "Garmin Cirqa"}, {"_id": self.b, "name": "Fitbit Air"},
                        {"_id": self.c, "name": "Realme Watch 5"}, {"_id": self.biceps, "name": "FitBit Air Biceps"}]
        self.sessions = [
            session(self.a, "running", [100, 110, 120, 130], [101, 111, 121, 129]),
            session(self.a, "running", [130, 140, 150], [129, 141, 152]),
            session(self.b, "running", [100, 110, 120, 130], [100, 110, 120, 130]),
            session(self.c, "running", [100, 110, 120, 130], [120, 100, 135, 110]),
            session(self.c, "gym", [90, 100, 110], [91, 99, 112]),
            session(self.biceps, "running", [100, 110, 120], [150, 90, 100]),
            session(self.b, "swimming", [100, 110, 120], [100, 110, 120]),
            session(self.b, "cycling", [], []),
        ]

    def test_same_r_as_sport_validation(self):
        full = build_sport_validation(self.devices, self.sessions)
        summary = build_sport_correlation_summary(self.devices, self.sessions)
        for sport, items in summary["sports"].items():
            expected = {d["device_id"]: (d["r"], d["n"], d["sessions"]) for d in full["sports"][sport] if d["r"] is not None}
            got = {d["device_id"]: (d["r"], d["n"], d["sessions"]) for d in items}
            self.assertEqual(got, expected, sport)
        self.assertEqual(set(summary["sports"]), {"running", "gym", "cycling"})

    def test_rank_excludes_self_and_skips_missing_sports(self):
        out = build_sport_correlation_summary(self.devices, self.sessions)
        running = out["sports"]["running"]
        self.assertEqual([d["name"] for d in running], ["Fitbit Air", "Garmin Cirqa", "Realme Watch 5"])
        self.assertEqual(running[0]["rank"]["perc"], 100.0)
        self.assertEqual(running[0]["rank"]["better_pct"], 0.0)
        self.assertEqual(running[1]["rank"]["n_others"], 2)
        self.assertEqual(running[1]["rank"]["perc"], 50.0)
        self.assertEqual(running[2]["rank"]["better_pct"], 100.0)
        gym = out["sports"]["gym"]
        self.assertEqual(len(gym), 1)
        self.assertEqual(gym[0]["rank"]["n_others"], 0)
        self.assertIsNone(gym[0]["rank"]["perc"])
        self.assertEqual(out["sports"]["cycling"], [])
        names = {d["name"] for items in out["sports"].values() for d in items}
        self.assertNotIn("FitBit Air Biceps", names)

    def test_payload_is_light(self):
        out = build_sport_correlation_summary(self.devices, self.sessions)
        item = out["sports"]["running"][0]
        self.assertEqual(set(item), {"device_id", "name", "sessions", "n", "r", "rank"})
        self.assertLess(len(json.dumps(out)), 3000)


class SummaryEndpointTests(unittest.TestCase):
    def test_endpoint_reads_only_hr_fields(self):
        d = ObjectId()
        sessions = FakeCollection([session(d, "cycling", [100, 110, 120], [101, 112, 119])])
        app = FastAPI()
        app.include_router(router)
        app.state.db = type("Db", (), {"devices": FakeCollection([{"_id": d, "name": "Garmin Cirqa"}]), "sessions": sessions})()

        async def call():
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                return await client.get("/api/sport-validation/correlation-summary")

        response = asyncio.run(call())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["version"], "sport-correlation-summary-1")
        self.assertEqual(body["sports"]["cycling"][0]["n"], 3)
        projection = sessions.calls[0][1]
        self.assertEqual(set(projection), {"device_id", "sport_type", "fc_data.reference", "fc_data.device"})


if __name__ == "__main__":
    unittest.main()
