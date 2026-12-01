"""Puntuaciones de la comparativa general (HRV, FC en reposo y GPS) y su ranking.

Las funciones puras de este módulo son el único sitio donde se calculan:
``/api/overview/hrv-scores`` y ``/api/overview/gps-scores`` (``main.py``) las usan
tal cual, y ``/api/overview/device-rank-scores`` (ficha de dispositivo) también,
así que la ficha enseña exactamente la misma cifra que la comparativa general.

- HRV (RMSSD) y FC en reposo: media Fisher-Z de la r de Pearson por sesión
  (``summary.pearsonR`` / ``summary.pearsonRHR``) × 100; si ninguna sesión trae
  esa r, r de Pearson de los puntos crudos de las ventanas.
- GPS: el mejor modo presente en pista y en urbano
  (urbanScore × 0,55 + trackScore × 0,35 + consistencyScore × 0,10); si no hay
  ninguno en los dos, el mejor de solo pista o, si no, el mejor de solo urbano.
Solo lectura.
"""
import math

from fastapi import APIRouter, Request

from .sport_validation import rank_against_others

router = APIRouter(prefix="/api", tags=["overview scores"])

RANK_VERSION = "device-rank-scores-1"
RANK_COLUMNS = ("hrv", "hr", "gps")
RANK_LABELS = {"hrv": "HRV", "hr": "FC en reposo", "gps": "GPS"}


def fisher_z_mean(r_vals):
    """Media Fisher-Z de una lista de r de Pearson (4 decimales) o ``None``."""
    zs = []
    for r in r_vals:
        r_c = max(min(float(r), 0.9999), -0.9999)
        zs.append(0.5 * math.log((1 + r_c) / (1 - r_c)))
    if not zs:
        return None
    z_mean = sum(zs) / len(zs)
    return round((math.exp(2 * z_mean) - 1) / (math.exp(2 * z_mean) + 1), 4)


def pearson_from_pts(pts):
    """Alternativa: r de Pearson de pares (x, y) crudos."""
    n = len(pts)
    if n < 3:
        return None
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    mx, my = sum(xs) / n, sum(ys) / n
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    return round(cov / (sx * sy), 4) if sx * sy > 0 else None


def hrv_hr_scores(sessions):
    """Puntuaciones HRV y FC en reposo (0–100) de un dispositivo a partir de sus sesiones nocturnas.

    Devuelve ``None`` si no hay ninguna de las dos."""
    if not sessions:
        return None
    rmssd_rs, hr_rs = [], []
    rmssd_fallback, hr_fallback = [], []
    for s in sessions:
        summ = s.get("summary") or {}
        r_rmssd_sess = summ.get("pearsonR")
        r_hr_sess = summ.get("pearsonRHR")
        if r_rmssd_sess is not None and isinstance(r_rmssd_sess, (int, float)):
            rmssd_rs.append(float(r_rmssd_sess))
        if r_hr_sess is not None and isinstance(r_hr_sess, (int, float)):
            hr_rs.append(float(r_hr_sess))
        if r_rmssd_sess is None or r_hr_sess is None:
            for w in (s.get("windows") or []):
                rp, rf = w.get("rmssdPolar"), w.get("rmssdFitbit")
                hp, hf = w.get("hrPolar"), w.get("hrFitbit")
                if r_rmssd_sess is None and rp is not None and rf is not None:
                    rmssd_fallback.append((float(rp), float(rf)))
                if r_hr_sess is None and hp is not None and hf is not None:
                    hr_fallback.append((float(hp), float(hf)))
    r_rmssd_agg = fisher_z_mean(rmssd_rs) if rmssd_rs else pearson_from_pts(rmssd_fallback)
    r_hr_agg = fisher_z_mean(hr_rs) if hr_rs else pearson_from_pts(hr_fallback)
    if r_rmssd_agg is None and r_hr_agg is None:
        return None
    return {
        "hrv_score": round(r_rmssd_agg * 100, 1) if r_rmssd_agg is not None else None,
        "hr_score": round(r_hr_agg * 100, 1) if r_hr_agg is not None else None,
        "n_sessions": len(sessions),
        "_n_rmssd_sessions": len(rmssd_rs),
        "_n_hr_sessions": len(hr_rs),
    }


def gps_global_score(doc):
    """(puntuación GPS global, modo) de un documento de ``gps_scores``, o ``(None, None)``."""
    track_modes = {m["name"].lower(): m for m in (doc.get("track") or {}).get("modes", [])}
    urban_modes = {m["name"].lower(): m for m in (doc.get("urban") or {}).get("modes", [])}
    best_global = None
    best_mode = None
    for key, urban in urban_modes.items():
        track = track_modes.get(key)
        if track:
            g = round(urban["urbanScore"] * 0.55 + track["trackScore"] * 0.35 + urban["consistencyScore"] * 0.10, 1)
            if best_global is None or g > best_global:
                best_global = g
                best_mode = urban["name"]
    if best_global is None and track_modes:
        bm = max(track_modes.values(), key=lambda m: m["trackScore"])
        best_global = bm["trackScore"]
        best_mode = bm["name"]
    elif best_global is None and urban_modes:
        bm = max(urban_modes.values(), key=lambda m: m["urbanScore"])
        best_global = bm["urbanScore"]
        best_mode = bm["name"]
    return best_global, best_mode


def build_device_rank_scores(hrv_rows, gps_rows):
    """Ranking por columna (HRV, FC en reposo, GPS) a partir de las filas de la comparativa general.

    ``hrv_rows``: filas de ``/api/overview/hrv-scores``; ``gps_rows``: de
    ``/api/overview/gps-scores``. Sin puntuación en una columna → el dispositivo
    no entra en esa columna (no se pinta a 0)."""
    columns = {key: [] for key in RANK_COLUMNS}
    for row in hrv_rows:
        for key, field in (("hrv", "hrv_score"), ("hr", "hr_score")):
            if row.get(field) is not None:
                columns[key].append({"device_id": row["device_id"], "name": row["name"], "score": row[field],
                                     "n_sessions": row.get("n_sessions")})
    for row in gps_rows:
        if row.get("global_score") is not None:
            columns["gps"].append({"device_id": row["device_id"], "name": row["name"], "score": row["global_score"],
                                   "best_mode": row.get("best_mode")})
    for items in columns.values():
        for item in items:
            item["rank"] = rank_against_others(item["score"], [o["score"] for o in items if o is not item])
        items.sort(key=lambda x: (-x["score"], x["name"].lower()))
    return {"version": RANK_VERSION, "scale": [0, 100], "labels": dict(RANK_LABELS), "columns": columns}


async def collect_hrv_rows(db):
    """Filas de ``/api/overview/hrv-scores`` (sin ordenar)."""
    result = []
    async for dev in db.devices.find({}, {"name": 1}):
        sessions = await db.nocturnal_hrv_sessions.find(
            {"device_id": dev["_id"]}, {"summary": 1, "windows": 1}
        ).to_list(None)
        scores = hrv_hr_scores(sessions)
        if scores is None:
            continue
        result.append({"device_id": str(dev["_id"]), "name": dev["name"], **scores})
    return result


async def collect_gps_rows(db):
    """Filas de ``/api/overview/gps-scores`` (sin ordenar)."""
    result = []
    async for doc in db.gps_scores.find():
        dev = await db.devices.find_one({"_id": doc["device_id"]}, {"name": 1})
        if not dev:
            continue
        best_global, best_mode = gps_global_score(doc)
        if best_global is None:
            continue
        result.append({
            "device_id": str(doc["device_id"]),
            "name": dev["name"],
            "global_score": best_global,
            "best_mode": best_mode,
            "has_track": bool(doc.get("track")),
            "has_urban": bool(doc.get("urban")),
        })
    return result


@router.get("/overview/device-rank-scores")
async def get_device_rank_scores(request: Request):
    db = request.app.state.db
    return build_device_rank_scores(await collect_hrv_rows(db), await collect_gps_rows(db))
