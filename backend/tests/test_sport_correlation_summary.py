import asyncio
import json
import unittest

from bson import ObjectId
from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport

from comparisons.sport_validation import build_sport_correlation_summary, rank_against_others, router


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


def ccc_session(device_id, sport, ccc):
    return {"_id": ObjectId(), "device_id": device_id, "sport_type": sport, "metrics": {"ccc": ccc}}


class RankTests(unittest.TestCase):
    def test_perc_and_better_pct(self):
        # 11 demás: 3 por debajo y 8 por encima → perc 27,3 %, mejores 72,7 %.
        others = [0.5, 0.6, 0.7] + [0.96 + i * 0.001 for i in range(8)]
        rank = rank_against_others(0.95, others)
        self.assertEqual((rank["worse"], rank["ties"], rank["better"], rank["n_others"]), (3, 0, 8, 11))
        self.assertEqual(rank["perc"], 27.3)
        self.assertEqual(rank["better_pct"], 72.7)
        self.assertEqual(rank["top_pct"], 75.0)
        self.assertNotIn("worse_pct", rank)

    def test_better_pct_with_nine_others(self):
        # FR70 en carrera (local): 7 de 9 con CCC mayor → 77,8 %.
        others = [0.9952, 0.9928, 0.9927, 0.9921, 0.9901, 0.9826, 0.9821, 0.6662, 0.5014]
        self.assertEqual(rank_against_others(0.9342, others)["better_pct"], 77.8)
        self.assertEqual(rank_against_others(0.9342, others)["top_pct"], 80.0)
        self.assertEqual(rank_against_others(0.999, others)["top_pct"], 10.0)
        self.assertEqual(rank_against_others(0.1, others)["top_pct"], 100.0)
        self.assertEqual(rank_against_others(0.999, others)["better_pct"], 0.0)
        self.assertEqual(rank_against_others(0.1, others)["better_pct"], 100.0)

    def test_ties_count_half_and_empty_is_none(self):
        rank = rank_against_others(0.9, [0.8, 0.9, 0.95, 0.9])
        self.assertEqual((rank["worse"], rank["ties"], rank["better"]), (1, 2, 1))
        self.assertEqual(rank["perc"], 50.0)
        self.assertEqual(rank["better_pct"], 25.0)
        self.assertEqual(rank["top_pct"], 80.0)  # 1 mayor + 2 empatados + él = 4 de 5
        self.assertIsNone(rank_against_others(0.9, [])["perc"])
        self.assertIsNone(rank_against_others(0.9, [])["top_pct"])
        self.assertIsNone(rank_against_others(None, [0.8])["better_pct"])
        self.assertEqual(rank_against_others(0.9, [None, float("nan")])["n_others"], 0)


class SummaryTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c, self.biceps = ObjectId(), ObjectId(), ObjectId(), ObjectId()
        self.devices = [{"_id": self.a, "name": "Garmin Cirqa"}, {"_id": self.b, "name": "Fitbit Air"},
                        {"_id": self.c, "name": "Realme Watch 5"}, {"_id": self.biceps, "name": "FitBit Air Biceps"}]
        self.sessions = [
            ccc_session(self.a, "running", 0.99),
            ccc_session(self.a, "running", 0.96),
            ccc_session(self.b, "running", 0.98),
            ccc_session(self.c, "running", 0.5),
            ccc_session(self.c, "running", None),
            {"_id": ObjectId(), "device_id": self.c, "sport_type": "running", "metrics": {}},
            ccc_session(self.c, "gym", 0.42),
            ccc_session(self.biceps, "running", 0.9921),
            ccc_session(self.b, "swimming", 0.99),
            ccc_session(ObjectId(), "running", 0.97),
            {"_id": ObjectId(), "device_id": self.b, "sport_type": "cycling"},
        ]

    def test_ccc_is_session_mean_like_overview(self):
        out = build_sport_correlation_summary(self.devices, self.sessions)
        running = {d["name"]: d for d in out["sports"]["running"]}
        self.assertEqual(running["Garmin Cirqa"]["ccc"], 0.975)
        self.assertEqual(running["Garmin Cirqa"]["sessions"], 2)
        self.assertEqual(running["Realme Watch 5"]["ccc"], 0.5)
        self.assertEqual(running["Realme Watch 5"]["sessions"], 1)
        self.assertEqual(out["metric"], "ccc")
        self.assertEqual(set(out["sports"]), {"running", "gym", "cycling"})

    def test_overview_aggregate_gives_same_number(self):
        from analyzer import generate_sport_aggregate
        values = [0.9123, 0.95, 0.9401]
        sessions = [ccc_session(self.a, "running", v) for v in values]
        mine = build_sport_correlation_summary(self.devices, sessions)["sports"]["running"][0]["ccc"]
        overview = generate_sport_aggregate([{"metrics": {"ccc": v}, "lag": 0} for v in values])["balanced_by_session"]["ccc"]
        self.assertEqual(mine, overview)

    def test_rank_on_ccc_includes_biceps_and_skips_missing_sports(self):
        out = build_sport_correlation_summary(self.devices, self.sessions)
        running = out["sports"]["running"]
        self.assertEqual([d["name"] for d in running], ["FitBit Air Biceps", "Fitbit Air", "Garmin Cirqa", "Realme Watch 5"])
        self.assertEqual(running[0]["rank"]["better_pct"], 0.0)
        self.assertEqual(running[2]["rank"]["n_others"], 3)
        self.assertEqual(running[2]["rank"]["better_pct"], 66.7)
        self.assertEqual(running[3]["rank"]["better_pct"], 100.0)
        gym = out["sports"]["gym"]
        self.assertEqual(len(gym), 1)
        self.assertEqual(gym[0]["rank"]["n_others"], 0)
        self.assertIsNone(gym[0]["rank"]["better_pct"])
        self.assertEqual(out["sports"]["cycling"], [])

    def test_payload_is_light(self):
        out = build_sport_correlation_summary(self.devices, self.sessions)
        item = out["sports"]["running"][0]
        self.assertEqual(set(item), {"device_id", "name", "sessions", "ccc", "rank"})
        self.assertLess(len(json.dumps(out)), 3000)


class SummaryEndpointTests(unittest.TestCase):
    def test_endpoint_reads_only_ccc(self):
        d = ObjectId()
        sessions = FakeCollection([ccc_session(d, "cycling", 0.97)])
        app = FastAPI()
        app.include_router(router)
        app.state.db = type("Db", (), {"devices": FakeCollection([{"_id": d, "name": "Garmin Cirqa"}]), "sessions": sessions})()

        async def call():
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                return await client.get("/api/sport-validation/correlation-summary")

        response = asyncio.run(call())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["version"], "sport-correlation-summary-2")
        self.assertEqual(body["sports"]["cycling"][0]["ccc"], 0.97)
        projection = sessions.calls[0][1]
        self.assertEqual(set(projection), {"device_id", "sport_type", "metrics.ccc"})


if __name__ == "__main__":
    unittest.main()
