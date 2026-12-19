"""ThrustCurve.org Open API Client and Motor Catalog Ingestion Engine.

Fetches certified motor thrust curves (.eng / RASP format), computes
standard NAR/TRA motor classification (A through O), and exports
calibrated thrust curves for the RK4 numerical flight simulator.
"""

from dataclasses import dataclass
from typing import Dict, List, Optional, Any, Tuple
import base64
import json
from pathlib import Path
import urllib.error
import urllib.request


@dataclass
class MotorSummary:
    motor_id: str
    manufacturer: str
    common_name: str
    impulse_class: str
    total_impulse_ns: float
    avg_thrust_n: float
    max_thrust_n: float
    burn_time_sec: float
    propellant_mass_g: float
    total_mass_g: float
    diameter_mm: float
    length_mm: float


class ThrustCurveAPIClient:
    """Client for querying and ingesting motor thrust curves."""

    BASE_URL = "https://www.thrustcurve.org/api/v1"

    IMPULSE_CLASSES = [
        ("1/4A", 0.0, 0.625),
        ("1/2A", 0.625, 1.25),
        ("A", 1.25, 2.5),
        ("B", 2.5, 5.0),
        ("C", 5.0, 10.0),
        ("D", 10.0, 20.0),
        ("E", 20.0, 40.0),
        ("F", 40.0, 80.0),
        ("G", 80.0, 160.0),
        ("H", 160.0, 320.0),
        ("I", 320.0, 640.0),
        ("J", 640.0, 1280.0),
    ]

    def __init__(self, cache_dir: Optional[Path] = None, enable_cache: bool = True):
        self.cache_dir = cache_dir or Path(".cache/thrustcurve")
        self.enable_cache = enable_cache
        if self.enable_cache:
            self.cache_dir.mkdir(parents=True, exist_ok=True)

    @classmethod
    def classify_impulse(cls, total_impulse_ns: float) -> str:
        """Determines NAR/TRA motor letter classification from total impulse."""
        for label, low, high in cls.IMPULSE_CLASSES:
            if low <= total_impulse_ns < high:
                return label
        return "Unknown"

    def parse_search_results(self, raw_json: Dict[str, Any]) -> List[MotorSummary]:
        """Parses API v1 search.json response into structured motor summaries."""
        results = raw_json.get("results", [])
        summaries: List[MotorSummary] = []

        for r in results:
            total_imp = float(r.get("totImpulseNs", 0.0))
            impulse_class = r.get("impulseClass") or self.classify_impulse(total_imp)

            summary = MotorSummary(
                motor_id=str(r.get("motorId", "")),
                manufacturer=r.get("manufacturer", "Unknown"),
                common_name=r.get("commonName", ""),
                impulse_class=impulse_class,
                total_impulse_ns=total_imp,
                avg_thrust_n=float(r.get("avgThrustN", 0.0)),
                max_thrust_n=float(r.get("maxThrustN", 0.0)),
                burn_time_sec=float(r.get("burnTimeS", 0.0)),
                propellant_mass_g=float(r.get("propWeightG", 0.0)),
                total_mass_g=float(r.get("totalWeightG", 0.0)),
                diameter_mm=float(r.get("diameter", 0.0)),
                length_mm=float(r.get("length", 0.0)),
            )
            summaries.append(summary)

        return summaries

    def parse_rasp_eng_text(self, eng_text: str) -> Dict[str, Any]:
        """Parses raw RASP .eng file format into motor metadata and time-thrust coordinate pairs."""
        lines = [line.strip() for line in eng_text.splitlines() if line.strip()]
        header_line = None
        data_points: List[Tuple[float, float]] = []

        for line in lines:
            if line.startswith(";"):
                continue
            if header_line is None:
                header_line = line
                continue

            parts = line.split()
            if len(parts) >= 2:
                try:
                    t = float(parts[0])
                    f = float(parts[1])
                    data_points.append((t, f))
                except ValueError:
                    continue

        if not header_line:
            raise ValueError("Invalid .eng file: missing header specification line.")

        header_tokens = header_line.split()
        if len(header_tokens) < 7:
            raise ValueError(f"Malformed .eng header token count: {len(header_tokens)}")

        name = header_tokens[0]
        dia = float(header_tokens[1])
        length = float(header_tokens[2])
        delays = header_tokens[3]
        prop_mass = float(header_tokens[4])
        tot_mass = float(header_tokens[5])
        mfg = header_tokens[6] if len(header_tokens) > 6 else "Unknown"

        # Trapezoidal impulse integration
        impulse = 0.0
        max_f = 0.0
        for i in range(len(data_points) - 1):
            dt = data_points[i + 1][0] - data_points[i][0]
            avg_f = (data_points[i][1] + data_points[i + 1][1]) / 2.0
            impulse += avg_f * dt
            max_f = max(max_f, data_points[i][1], data_points[i + 1][1])

        burn_time = data_points[-1][0] if data_points else 0.0
        avg_thrust = impulse / burn_time if burn_time > 0 else 0.0

        return {
            "name": name,
            "manufacturer": mfg,
            "diameter_mm": dia,
            "length_mm": length,
            "delays": delays,
            "propellant_mass_kg": prop_mass,
            "total_mass_kg": tot_mass,
            "total_impulse_ns": round(impulse, 3),
            "max_thrust_n": round(max_f, 2),
            "avg_thrust_n": round(avg_thrust, 2),
            "burn_time_sec": round(burn_time, 3),
            "impulse_class": self.classify_impulse(impulse),
            "curve_points": data_points,
        }

    def _post_json(self, endpoint: str, payload: Dict[str, Any], timeout: float = 10.0) -> Dict[str, Any]:
        url = f"{self.BASE_URL}/{endpoint.lstrip('/')}"
        body = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=body,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "RockyRocketry/1.0",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def search_motors(
        self,
        common_name: Optional[str] = None,
        impulse_class: Optional[str] = None,
        diameter_mm: Optional[float] = None,
        max_results: int = 20,
    ) -> List[MotorSummary]:
        """Queries ThrustCurve.org /search.json with local disk caching."""
        query: Dict[str, Any] = {"maxResults": max_results}
        if common_name:
            query["commonName"] = common_name
        if impulse_class:
            query["impulseClass"] = impulse_class
        if diameter_mm is not None:
            query["diameter"] = diameter_mm

        cache_key = f"search_{common_name or 'any'}_{impulse_class or 'any'}_{diameter_mm or 'any'}_{max_results}.json"
        cache_path = self.cache_dir / cache_key
        if self.enable_cache and cache_path.is_file():
            return self.parse_search_results(json.loads(cache_path.read_text(encoding="utf-8")))

        raw = self._post_json("search.json", query)
        if self.enable_cache:
            cache_path.write_text(json.dumps(raw), encoding="utf-8")
        return self.parse_search_results(raw)

    def download_motor_curve(self, motor_id: str, data_format: str = "RASP") -> Dict[str, Any]:
        """Downloads and parses a certified .eng curve from ThrustCurve.org /download.json."""
        cache_path = self.cache_dir / f"motor_{motor_id}_{data_format}.json"
        if self.enable_cache and cache_path.is_file():
            return json.loads(cache_path.read_text(encoding="utf-8"))

        raw = self._post_json("download.json", {"motorIds": [motor_id], "format": data_format})
        results = raw.get("results", [])
        if not results:
            raise ValueError(f"No thrust curve data returned for motor_id={motor_id}")

        encoded = results[0].get("data", "")
        if not encoded:
            raise ValueError(f"Empty curve payload for motor_id={motor_id}")

        eng_text = base64.b64decode(encoded).decode("utf-8", errors="replace")
        parsed = self.parse_rasp_eng_text(eng_text)
        parsed["motor_id"] = str(motor_id)
        if self.enable_cache:
            cache_path.write_text(json.dumps(parsed), encoding="utf-8")
        return parsed

    @staticmethod
    def to_rk4_thrust_table(parsed_curve: Dict[str, Any]) -> List[Tuple[float, float]]:
        """Extracts monotonic (time_s, thrust_n) samples with t=0 anchor for RK4 integration."""
        points = [(float(t), max(0.0, float(f))) for t, f in parsed_curve.get("curve_points", [])]
        if not points:
            return []
        points.sort(key=lambda p: p[0])
        if points[0][0] > 0.0:
            points.insert(0, (0.0, 0.0))
        return points
