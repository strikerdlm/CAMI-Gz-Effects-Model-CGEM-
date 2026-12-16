"""Independent, offline mean-flow challenge reconstruction (no subject fitting).

Uses fixed published constants, a deque for conduction and Euler or Heun
volume integration. Supports relaxed upright standard 2 only. Time in seconds,
pressures in mmHg and volumes in mL. No dependence on browser results.
"""
import json
import math
from collections import deque
from dataclasses import dataclass
from statistics import fmean


@dataclass(frozen=True)
class Challenge:
    peak: float
    rise: float
    tilt: float
    epoch: float
    threshold: float
    baseline: float


STEVENSON = Challenge(3, 2, 23, 5, 0.95, 30)
KONISHI = Challenge(1.5, 60, 0, 300, 1, 300)


class Lag:
    def __init__(self, start, peak, stop, dt):
        self.queue = deque([0.] * round(start / dt))
        self.on = 1 - math.exp(-dt / ((peak + stop - 2 * start) / 3))
        self.off = 1 - math.exp(-dt / ((stop - peak) / 2))
        self.state = 0.

    def update(self, x):
        self.queue.append(x)
        target = self.queue.popleft()
        alpha = self.on if abs(target) > abs(self.state) else self.off
        self.state = self.state * (1 - alpha) + alpha * target
        return self.state


def volume(p, compliance, limit):
    scale = 2 * limit / math.pi
    return scale * math.atan(max(p, 0) * compliance / scale)


def simulate(case, model="B", dt=.001, method="Euler"):
    if dt <= 0 or model not in ("A", "B") or method not in ("Euler", "Heun"):
        raise ValueError("Invalid simulation configuration")
    vagal, beta, alpha, tone = (Lag(*path, dt) for path in (
        (.59, .7, 1), (2.5, 3.5, 15), (2.5, 3.5, 30), (5, 10, 42)))
    k = 1060 * 9.80665 / 133.322387415 / 100 * 179 / 176 * math.cos(math.radians(case.tilt))
    leg0, gut0 = volume(5 + 42.5*k, 20, 1000), volume(5 + 5*k, 50, 1500)
    tau_l, tau_s = (2, 3.5) if model == "B" else (3.5 * 50 / 70 + 2 * 20 / 70,) * 2
    first = round((case.threshold * case.peak - 1) / (case.peak - 1) * case.rise / dt)
    count = round(case.epoch / dt)
    blocks = [0.] * 4
    # Use stressed arterial pressure instead of arterial volume and infer
    # central volume from conservation. Skip the exactly stationary baseline.
    state = (100., 0., 0.)
    flow = 5900 / 60
    r0 = 95 / flow
    for tick in range(1, first + 4 * count):
        g = 1 + (case.peak - 1) * min(1, tick * dt / case.rise)
        p, leg, gut = state
        central = 1025 - (p - 100)*1.6 - leg - gut
        pressure = max(0., 5 + (central - 1025)/100)
        drive = 18 * math.atan((100 - p + k * 22.1 * (g - 1) / 2) / 18)
        drive_v = drive + 5 * math.atan((5 - pressure)/5)
        sympathetic = beta.update(drive)
        rr = max(20/67, 60/67 - .009 * (vagal.update(drive) + sympathetic))
        strength = math.exp(.0175 * sympathetic)
        svr = r0 * math.exp(.0125 * alpha.update(drive_v) / r0)
        v = tone.update(drive_v) * 20 / 3

        def derivative(point):
            a, left, right = point
            fill = 1025 - (a - 100)*1.6 - left - right
            pv = max(0., 5 + (fill - 1025)/100)
            q = max(0, a - pv)/svr
            sv = min(270, (5900/67) * max(0, fill)/1025 * 360/(260+max(0, a)) * strength)
            dl = (volume(pv + k * 42.5 * g, 20, 1000) - leg0 - v - left)/tau_l
            ds = (volume(pv + k * 5 * g, 50, 1500) - gut0 - 2*v - right)/tau_s
            demand = max(0, dl) + max(0, ds)
            if demand > q:
                dl = min(dl, dl*q/demand)
                ds = min(ds, ds*q/demand)
            return (sv/rr - q)/1.6, dl, ds

        rate = derivative(state)
        guess = tuple(x + dt*y for x, y in zip(state, rate))
        if method == "Heun":
            rate2 = derivative(guess)
            guess = tuple(x + dt*(u+w)/2 for x, u, w in zip(state, rate, rate2))
        state = guess
        if tick >= first:
            blocks[(tick - first)//count] += (state[0] - 100)/count
    return blocks


def score(predicted, observed):
    error = [x-y for x, y in zip(predicted, observed, strict=True)]
    return dict(delta=predicted, mae=fmean(map(abs, error)), bias=fmean(error),
                rmse=math.sqrt(fmean(x*x for x in error)))


def report():
    # Konishi Table I, mmHg relative to 75.4. For FAA the long plateau
    # uses Eq. 3 in double precision and the external -1.5*G term.
    observed = [75.1-75.4, 74.1-75.4, 76.1-75.4, 77.9-75.4]
    faa = [(28.5 - 1.5*1.5) * (1 - 2.5/300 * math.exp(-(12 + i*300)/2.5)
                                * (1-math.exp(-300/2.5))) for i in range(4)]
    return {
        "stevenson": {key: simulate(STEVENSON, key) for key in ("A", "B")},
        "heun": simulate(STEVENSON, method="Heun"),
        "konishi": {"FAA_equation": score(faa, observed),
                    **{m: score(simulate(KONISHI, m, .005), observed) for m in ("A", "B")}},
    }


if __name__ == "__main__":
    print(json.dumps(report(), indent=2, allow_nan=False))
