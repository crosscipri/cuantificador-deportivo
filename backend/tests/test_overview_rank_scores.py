import asyncio
import math
import unittest

from bson import ObjectId
from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport

from comparisons.overview_scores import (build_device_rank_scores, collect_gps_rows, collect_hrv_rows, fisher_z_mean,
                                         gps_global_score, hrv_hr_scores, router)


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

    async def to_list(self, _):
        return list(self.docs)


class FakeCollection:
    def __init__(self, docs, key="device_id"):
        self.docs, self.key = docs, key

    def find(self, query=None, *args, **kwargs):
        query = query or {}
        if self.key in query:
            return FakeCursor([d for d in self.docs if d.get(self.key) == query[self.key]])
        return FakeCursor(self.docs)

    async def find_one(self, query, *args, **kwargs):
        return next((d for d in self.docs if d["_id"] == query["_id"]), None)


def night(device_id, r=None, rhr=None, windows=None):
    summary = {}
    if r is not None:
        summary["pearsonR"] = r
    if rhr is not None:
        summary["pearsonRHR"] = rhr
    return {"_id": ObjectId(), "device_id": device_id, "summary": summary, "windows": windows or []}


def mode(name, **scores):
    return {"name": name, **scores}


class HelperTests(unittest.TestCase):
    def test_fisher_z_mean(self):
        self.assertEqual(fisher_z_mean([0.9, 0.9]), 0.9)
        self.assertIsNone(fisher_z_mean([]))
        self.assertEqual(fisher_z_mean([0.8, 0.95]), round(math.tanh((math.atanh(0.8) + math.atanh(0.95)) / 2), 4))

    def test_hrv_hr_scores_and_fallback(self):
        scores = hrv_hr_scores([night(1, 0.9, 0.95), night(1, 0.8, None)])
        self.assertEqual(scores["hrv_score"], round(fisher_z_mean([0.9, 0.8]) * 100, 1))
        self.assertEqual(scores["hr_score"], 95.0)
        self.assertEqual(scores["n_sessions"], 2)
        windows = [{"rmssdPolar": x, "rmssdFitbit": x + 1, "hrPolar": None, "hrFitbit": None} for x in (30, 40, 50, 60)]
        self.assertEqual(hrv_hr_scores([night(1, None, None, windows)])["hrv_score"], 100.0)
        self.assertIsNone(hrv_hr_scores([night(1)]))
        self.assertIsNone(hrv_hr_scores([]))

    def test_gps_global_score(self):
        doc = {"track": {"modes": [mode("GPS", trackScore=90), mode("All", trackScore=99)]},
               "urban": {"modes": [mode("GPS", urbanScore=80, consistencyScore=70), mode("Dual", urbanScore=99, consistencyScore=99)]}}
        self.assertEqual(gps_global_score(doc), (round(80 * 0.55 + 90 * 0.35 + 70 * 0.10, 1), "GPS"))
        self.assertEqual(gps_global_score({"track": {"modes": [mode("A", trackScore=70), mode("B", trackScore=75)]}}), (75, "B"))
        self.assertEqual(gps_global_score({"urban": {"modes": [mode("U", urbanScore=66, consistencyScore=1)]}}), (66, "U"))
        self.assertEqual(gps_global_score({}), (None, None))


class RankTests(unittest.TestCase):
    def test_columns_rank_top_pct_and_skip_missing(self):
        hrv_rows = [
            {"device_id": "a", "name": "A", "hrv_score": 95.9, "hr_score": 96.2, "n_sessions": 5},
            {"device_id": "b", "name": "B", "hrv_score": 85.0, "hr_score": None, "n_sessions": 3},
            {"device_id": "c", "name": "C", "hrv_score": 84.8, "hr_score": 90.0, "n_sessions": 4},
        ]
        gps_rows = [{"device_id": "b", "name": "B", "global_score": 98.4, "best_mode": "GPS"},
                    {"device_id": "d", "name": "D", "global_score": 72.0, "best_mode": "P1"}]
        out = build_device_rank_scores(hrv_rows, gps_rows)
        self.assertEqual(out["labels"], {"hrv": "HRV", "hr": "FC en reposo", "gps": "GPS"})
        hrv = out["columns"]["hrv"]
        self.assertEqual([d["device_id"] for d in hrv], ["a", "b", "c"])
        self.assertEqual([d["rank"]["top_pct"] for d in hrv], [33.3, 66.7, 100.0])
        self.assertEqual([d["device_id"] for d in out["columns"]["hr"]], ["a", "c"])
        self.assertEqual(out["columns"]["gps"][0]["best_mode"], "GPS")
        self.assertEqual(out["columns"]["gps"][1]["rank"]["top_pct"], 100.0)


class EndpointTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c, self.gone = ObjectId(), ObjectId(), ObjectId(), ObjectId()
        devices = [{"_id": self.a, "name": "Fitbit Air"}, {"_id": self.b, "name": "Garmin Forerunner 70"},
                   {"_id": self.c, "name": "Realme Watch 5"}]
        nights = [night(self.a, 0.95, 0.96), night(self.a, 0.96, 0.97), night(self.b, 0.85, 0.88), night(self.gone, 0.5, 0.5)]
        gps = [{"device_id": self.b, "track": {"modes": [mode("GPS", trackScore=98)]},
                "urban": {"modes": [mode("GPS", urbanScore=99, consistencyScore=97)]}},
               {"device_id": self.c, "urban": {"modes": [mode("P1", urbanScore=72.0, consistencyScore=50)]}},
               {"device_id": self.gone, "track": {"modes": [mode("GPS", trackScore=50)]}}]
        self.db = type("Db", (), {"devices": FakeCollection(devices, key="_id"),
                                  "nocturnal_hrv_sessions": FakeCollection(nights),
                                  "gps_scores": FakeCollection(gps)})()

    def test_endpoint_matches_overview_rows(self):
        app = FastAPI()
        app.include_router(router)
        app.state.db = self.db

        async def run():
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                body = (await client.get("/api/overview/device-rank-scores")).json()
            return body, await collect_hrv_rows(self.db), await collect_gps_rows(self.db)

        body, hrv_rows, gps_rows = asyncio.run(run())
        self.assertEqual({d["device_id"]: d["score"] for d in body["columns"]["hrv"]},
                         {r["device_id"]: r["hrv_score"] for r in hrv_rows})
        self.assertEqual({d["device_id"]: d["score"] for d in body["columns"]["hr"]},
                         {r["device_id"]: r["hr_score"] for r in hrv_rows})
        self.assertEqual({d["device_id"]: d["score"] for d in body["columns"]["gps"]},
                         {r["device_id"]: r["global_score"] for r in gps_rows})
        self.assertEqual(len(body["columns"]["gps"]), 2)  # el dispositivo borrado no entra
        self.assertEqual(body["columns"]["gps"][0]["name"], "Garmin Forerunner 70")
        self.assertEqual(body["columns"]["gps"][0]["rank"]["top_pct"], 50.0)


if __name__ == "__main__":
    unittest.main()
