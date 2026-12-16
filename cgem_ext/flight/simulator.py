"""Deterministic guided maneuvers integrated from forces, not G-trace animation."""

import hashlib
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import numpy as np

from . import physics as p
from . import rigid
from .schemas import (
    AircraftInfo,
    Controls,
    FlightEvent,
    FlightForces,
    FlightFrame,
    FlightRequest,
    FlightResponse,
    Phase,
    Physiology,
    Provenance,
)

DEFAULT_IAS = dict(
    coordinated_turn=140.0,
    loop=180.0,
    aileron_roll=120.0,
    immelmann=180.0,
    split_s=120.0,
    cuban_eight=180.0,
    push_over=130.0,
)
SOURCES = [
    "https://britishaerobaticacademy.com/wp-content/uploads/2024/10/POH_EXTRA300L.pdf",
    "https://www.aopa.org/news-and-media/all-news/2021/january/flight-training-magazine/ramp-appeal-extra-300l",
    "https://www.easa.europa.eu/en/downloads/7174/en",
    "https://www.manualslib.com/manual/1848391/Extra-300l.html",
    "https://data.ntsb.gov/Docket/Document/docBLOB?ID=16480049&FileExtension=pdf&FileName=Airplane+Information+Manual+Excerpts+Final+1-Rel.pdf",
]
ASSUMPTIONS = [
    "EASA A.362 Issue 09 (2026-08-05), Section C; source document SHA256 8c192c746413f4595f46339859a2243368b40c2b9810cf1b689b351126a66e18.",
    "NTSB-hosted manufacturer Information Manual excerpt; SHA256 7305f42a99460f29f452abb6e3bf5d549b12b7e6e79d7cdf4a59a752c5e8fad5. This manual is not kept current and is not an aircraft-specific approved POH.",
    "Above VA=158 KIAS the manual cautions against large or abrupt control inputs; the guided model uses bounded partial controls. VA is distinct from VNE=220 KIAS.",
    "Guided rigid body, six degrees of freedom; no flight-test calibration, post-stall dynamics or aircraft certification.",
    "NED world; forward/right/down body; xyzw quaternion maps body to NED; still-air ISA troposphere.",
    "IAS approximated by equivalent airspeed; instrument/position-error correction and compressibility are omitted.",
    "Mass is fixed at solo 820 kg or dual 870 kg; fixed CG, no fuel burn or propeller precession. Shaft torque uses estimated RPM.",
    "Estimated: CL_alpha=5.2/rad, CD0=0.028, induced k=0.065, propeller efficiency=0.80; power density lapse exponent=0.85.",
    "CLmax derived separately from reported 55/57 KIAS idle, forward-CG stall anchors; symmetric negative lift assumed.",
    "Estimated inertia at 820 kg: 780/1110/1680 kg m² diagonal, xz entry -46. Scaled linearly with mass.",
    "Span 8 m, MAC 1.404 m, aileron/elevator/rudder travel ±30/25/30 deg. Estimated stability and control derivatives.",
    "Rate feedback, actuator lag 35 ms, estimated slew 160/120/160 deg/s. Guided roll demand capped at 160 deg/s.",
    "The 180-degree guidance target is ground track in still air. The heading card follows body heading, which may differ at incidence in a bank.",
    "Initial 1 G body-normal trim, power limited. All subsequent loads arise from force and attitude integration.",
    "Powered vertical maneuvers use full power climbing and reduce power descending; trajectories are not forced to close.",
    "CGEM uses signed body-normal Gz only; longitudinal/lateral specific force and vestibular effects are not modelled.",
    "CGEM native periodic rows are at integer seconds minus 0.001 s (written before integration); event rows are milliseconds after integration. No synthetic physiology at t=0.",
    "CGEM counters map to 0 baseline, 1 loss, 2 restored function. These are model states. Surrogate intervals apply separately.",
    "Only custom subjects use the wrapper's dehydration adjustment. CGEM external profiles leave the G-tolerance multiplier inactive.",
    "CGEM axial onset validation ceiling is approximately 10 G/s; this aircraft model is a separate estimated envelope.",
]


@dataclass
class Segment:
    name: str
    mode: str
    target: float
    description: str


def segments(scenario: str) -> list[Segment]:
    def pull(name: str, deg: float) -> Segment:
        return Segment(
            name,
            "pull",
            math.radians(deg),
            "Positive normal lift curves the flight path; gravity and power exchange speed and altitude.",
        )

    def roll(name: str, deg: float) -> Segment:
        return Segment(
            name,
            "roll",
            math.radians(deg),
            "Bounded aileron guidance rolls about the velocity axis while the flight path responds to gravity and lift.",
        )

    entry = Segment(
        "Entry", "level", 2.0, "Establish the initial trimmed condition and observe IAS versus TAS."
    )
    recovery = Segment(
        "Recovery",
        "recover",
        5.0,
        "Roll wings level and recover the flight path with bounded normal load.",
    )
    plans = {
        "coordinated_turn": [
            Segment(
                "Coordinated turn",
                "turn",
                math.pi,
                "Bank tilts lift sideways; normal load must increase to support weight. Complete a half-circle.",
            )
        ],
        "loop": [pull("Loop", 360)],
        "aileron_roll": [
            Segment(
                "Pitch up",
                "pitch_up",
                math.radians(15),
                "A modest climb entry provides room for the altitude lost during the roll.",
            ),
            roll("Full roll", 360),
        ],
        "immelmann": [pull("Half loop", 180), roll("Half roll", 180)],
        "split_s": [roll("Inverting roll", 180), pull("Descending half loop", 180)],
        "push_over": [
            Segment(
                "Push-over",
                "push",
                2.8,
                "A brief negative normal-load command illustrates headward blood displacement before recovery.",
            )
        ],
        "cuban_eight": [
            pull("First five-eighths loop", 225),
            roll("First downline half roll", 180),
            pull("Second three-quarter loop", 270),
            roll("Second downline half roll", 180),
            pull("Final pullout", 45),
        ],
    }
    return [entry, *plans[scenario], recovery]


def frame(y: p.Vector, a: p.Aircraft, time: float, phase: str) -> FlightFrame:
    s = rigid.evaluate(y, a)
    quat = y[6:10]
    # Euler readouts only; never used for integration (including vertical flight).
    pitch = math.asin(float(np.clip(-s.body[2, 0], -1, 1)))
    heading = math.atan2(float(s.body[1, 0]), float(s.body[0, 0]))
    roll = math.atan2(float(s.body[2, 1]), float(s.body[2, 2]))
    tas = float(np.linalg.norm(y[3:6]))
    alpha_deg = math.degrees(s.alpha_rad)
    return FlightFrame(
        t_s=round(time, 6),
        position_m=y[:3].tolist(),
        velocity_mps=y[3:6].tolist(),
        quaternion=quat.tolist(),
        ias_kts=tas * math.sqrt(s.rho / p.RHO0) / p.KNOT,
        tas_kts=tas / p.KNOT,
        altitude_ft=-float(y[2]) / p.FT,
        vertical_speed_fpm=-float(y[5]) / p.FT * 60,
        heading_deg=math.degrees(heading) % 360,
        pitch_deg=math.degrees(pitch),
        roll_deg=math.degrees(roll),
        alpha_deg=alpha_deg,
        beta_deg=math.degrees(s.beta_rad),
        body_rates_rad_s=tuple(y[10:13]),
        moments_nm=tuple(s.moment),
        specific_force_body_mps2=tuple(s.body.T @ (s.acceleration - p.GRAVITY)),
        gz=s.gz,
        phase=phase,
        controls=Controls(
            aileron_deg=math.degrees(y[13]),
            elevator_deg=math.degrees(y[14]),
            rudder_deg=math.degrees(y[15]),
            throttle=float(y[16]),
            rpm=s.rpm,
        ),
        forces_n=FlightForces(
            side=s.side, lift=s.lift, drag=s.drag, thrust=s.thrust, weight=a.mass_kg * p.G
        ),
    )


def validate(req: FlightRequest) -> tuple[p.Aircraft, float]:
    a = p.Aircraft(req.loading)
    ias = req.entry_ias_kts or DEFAULT_IAS[req.scenario]
    if req.intensity_g > a.g_limit:
        raise ValueError(f"{req.loading} loading has a ±{a.g_limit:g} G structural limit.")
    lo, hi = (80.0, 158.0) if req.scenario in ("aileron_roll", "split_s") else (100.0, 190.0)
    if req.scenario in ("coordinated_turn", "push_over"):
        lo, hi = 80.0, 158.0
    if not lo <= ias <= hi:
        raise ValueError(
            f"Entry IAS for {req.scenario} must be {lo:g}–{hi:g} KIAS; this is an educational entry envelope."
        )
    return a, ias


def roll_command(remaining: float, rate: float) -> float:
    """Account for the residual roll during rate-limited deceleration and lag."""
    acceleration = math.radians(260)
    tau = 0.13
    knee = acceleration * tau
    speed = max(0.0, rate)
    coast = min(speed, knee) * tau + max(0.0, speed**2 - knee**2) / (2 * acceleration)
    return min(math.radians(160), max(0.0, remaining - coast) * 9)


def simulate(req: FlightRequest, dt: float = 0.01) -> FlightResponse:
    if dt not in (0.01, 0.005):
        raise ValueError(
            "Integration step must be 0.01 s (or 0.005 s for convergence verification)."
        )
    a, ias = validate(req)
    y = rigid.initial_state(a, ias, req.altitude_ft)
    plan = segments(req.scenario)
    frames: list[FlightFrame] = []
    phases: list[Phase] = []
    events: list[FlightEvent] = []
    index = 0
    started = 0.0
    progress = 0.0
    status: Literal["complete", "stopped"] = "stopped"
    heading_prev = 0.0
    previous_q = None
    for tick in range(round(120 / dt) + 1):
        t = tick * dt
        seg = plan[index]
        s = rigid.evaluate(y, a)
        spin = float(s.wind[:, 0] @ y[10:13])
        f = frame(y, a, t, seg.name)
        # Choose a continuous quaternion hemisphere for smooth interpolation.
        if previous_q is not None and np.dot(previous_q, f.quaternion) < 0:
            f.quaternion = [-v for v in f.quaternion]
        previous_q = f.quaternion
        frames.append(f)
        event = None
        if (
            not np.isfinite(y).all()
            or abs(s.alpha_rad) > math.radians(25)
            or abs(s.beta_rad) > math.radians(15)
        ):
            event = (
                "model_envelope",
                "Attitude/angle-of-attack exceeded the supported attached-flow model.",
            )
        elif abs(s.cl) > a.cl_max * 1.001:
            event = ("stall", "Required lift exceeded the POH-anchored attached-flow lift limit.")
        elif abs(s.gz) > a.g_limit + 0.001:
            event = ("structural_g", "Aircraft structural normal-load limit exceeded.")
        elif f.ias_kts >= 220:
            event = ("overspeed", "IAS reached the 220 KIAS never-exceed limit.")
        elif f.altitude_ft <= 0:
            event = ("terrain", "Flight reached the zero-elevation terrain plane.")
        elif f.altitude_ft > 16000:
            event = ("altitude", "Altitude exceeded the 16000 ft aircraft/model limit.")
        if event:
            events.append(FlightEvent(time_s=t, kind=event[0], message=event[1]))
            break
        elapsed = t - started
        done = (
            elapsed >= seg.target
            if seg.mode in ("level", "recover", "push")
            else progress >= seg.target
        )
        if seg.mode == "roll":
            done = seg.target - progress < math.radians(0.3) and abs(spin) < math.radians(2)
        if seg.mode == "turn":
            done = seg.target - progress < math.radians(0.5)
        # Recovery is only complete when wings and flight path actually settle.
        if seg.mode == "recover":
            done = (
                elapsed >= seg.target
                and abs(f.vertical_speed_fpm) < 60
                and abs(f.roll_deg) < 1
                and abs(spin) < math.radians(1)
            )
        if done:
            phases.append(
                Phase(name=seg.name, start_s=started, end_s=t, description=seg.description)
            )
            index += 1
            if index == len(plan):
                status = "complete"
                break
            seg = plan[index]
            started = t
            progress = 0.0
            if seg.mode == "pull":
                # Subtract the path angle already acquired under gravity while
                # rolling. Do not assume a perfectly horizontal or 45° entry.
                start = {
                    "Descending half loop": math.pi,
                    "Second three-quarter loop": -math.pi / 4,
                    "Final pullout": -math.pi / 4,
                }.get(seg.name, 0.0)
                actual = math.atan2(-s.forward[2], s.down[2])
                progress = math.remainder(actual - start, 2 * math.pi)
        speed = float(np.linalg.norm(y[3:6]))
        # Relative bank computed without Euler pitch singularities.
        bank = math.atan2(float(s.right[2]), float(s.down[2]))
        gamma = math.asin(float(np.clip(-s.forward[2], -1, 1)))
        max_n = 0.86 * (f.ias_kts / p.stall_ias(a, 1)) ** 2
        throttle = 0.95 if s.forward[2] < 0.05 else 0.12
        roll_rate = 0.0
        if seg.mode in ("pull", "pitch_up"):
            n = 1 + (req.intensity_g - 1) * (0.5 + 0.5 * float(s.down[2]))
            if req.scenario == "split_s":
                n = req.intensity_g
            if seg.mode == "pitch_up":
                n = 2.0
            if seg.mode == "pull" and plan[index + 1].mode == "recover":
                # Allow time to unload the aeroplane as the path nears level.
                n = min(n, 1.0 + math.sqrt(max(0.0, 3.2 * (seg.target - progress) * speed / p.G)))
            n = min(n, max_n)
        elif seg.mode == "push":
            n = -min(3.0, req.intensity_g, max_n)
            throttle = 0.15
        elif seg.mode == "roll":
            remaining = seg.target - progress
            roll_rate = roll_command(remaining, spin)
            n = 0.15
            throttle = 0.5
        else:
            # Track the remaining course, leaving room to roll out before 180°.
            # Target the attainable load at this speed rather than overbanking
            # when the requested load exceeds the available lift.
            limit = min(req.intensity_g, max_n)
            desired_bank = 0.0
            if seg.mode == "turn":
                desired_bank = min(
                    math.acos(1 / max(1, limit)),
                    math.atan((seg.target - progress) * speed / (p.G * 1.55)),
                )
            roll_rate = float(
                np.clip((desired_bank - bank) * 3, -math.radians(70), math.radians(70))
            )
            # Resolve wind-normal lift and the component of thrust at alpha.
            # Anticipate the 0.30 s normal-load response during bank changes.
            future = bank + 0.30 * spin
            required = (math.cos(gamma) - speed * gamma / (p.G * 1.5)) / max(0.1, math.cos(future))
            axial = (s.thrust * math.cos(s.alpha_rad) - s.drag) / (a.mass_kg * p.G)
            n = required * math.cos(s.alpha_rad) - axial * math.sin(s.alpha_rad)
            n = float(np.clip(n, -min(1.5, max_n), limit))
            available = p.PROP_EFFICIENCY * a.power_w * (s.rho / p.RHO0) ** 0.85 / max(speed, 25)
            trim = s.drag / (available * math.cos(s.alpha_rad))
            throttle = float(np.clip(trim + (ias - f.ias_kts) * 0.045, 0.1, 1.0))
        command = np.array([n, roll_rate, throttle])
        z = rigid.step(y, a, rigid.pilot(y, a, s, command), dt)
        if seg.mode in ("pull", "pitch_up"):
            # Signed path curvature about transported right; gravity is included.
            sn = rigid.evaluate(z, a)
            angle = math.atan2(
                float(np.dot(np.cross(s.forward, sn.forward), s.right)),
                float(np.dot(s.forward, sn.forward)),
            )
            progress += angle
        elif seg.mode == "roll":
            next_spin = float(rigid.evaluate(z, a).wind[:, 0] @ z[10:13])
            progress += (spin + next_spin) * 0.5 * dt
        elif seg.mode == "turn":
            heading_now = math.atan2(float(z[4]), float(z[3]))
            progress += (heading_now - heading_prev + math.pi) % (2 * math.pi) - math.pi
        heading_prev = math.atan2(float(z[4]), float(z[3]))
        y = z
    duration = frames[-1].t_s
    if status != "complete":
        phases.append(
            Phase(
                name=plan[index].name,
                start_s=started,
                end_s=duration,
                description=plan[index].description,
            )
        )
        if not events:
            events.append(
                FlightEvent(
                    time_s=duration,
                    kind="incomplete",
                    message="Guidance could not complete within the 120 s model duration limit.",
                )
            )
    implementation_sha = hashlib.sha256(
        Path(__file__).read_bytes()
        + Path(p.__file__).read_bytes()
        + Path(rigid.__file__).read_bytes()
    ).hexdigest()
    params = dict(
        implementation_sha256=implementation_sha,
        model=rigid.VERSION,
        dt=dt,
        loading=req.loading,
        cl_max=a.cl_max,
        cl_alpha=p.CL_ALPHA,
        cd0=p.CD0,
        induced_k=p.INDUCED_K,
        prop_efficiency=p.PROP_EFFICIENCY,
        mass_kg=a.mass_kg,
        area_m2=a.area_m2,
        power_w=a.power_w,
        request=req.model_dump(),
    )
    parameter_sha = hashlib.sha256(json.dumps(params, sort_keys=True).encode()).hexdigest()
    trace = [[round(f.t_s * 1000), f.gz] for f in frames]
    trace_sha = hashlib.sha256(json.dumps(trace, separators=(",", ":")).encode()).hexdigest()
    return FlightResponse(
        scenario=req.scenario,
        duration_s=duration,
        status=status,
        frames=frames,
        phases=phases,
        events=events,
        aircraft=AircraftInfo(mass_kg=a.mass_kg, g_limit=a.g_limit),
        provenance=Provenance(
            model_version=rigid.VERSION,
            flight_model="6-DOF rigid body · estimated aerodynamic derivatives and inertia",
            source_urls=SOURCES,
            assumptions=ASSUMPTIONS,
            parameter_sha256=parameter_sha,
            trace_sha256=trace_sha,
        ),
        physiology=Physiology(status="unavailable", reason="CGEM has not been invoked."),
    )
