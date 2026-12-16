"""EA 300/L six-degree-of-freedom demonstrator, SI, flat still-air NED.

State: position and velocity in NED, body-to-NED quaternion (xyzw), body
angular rates p,q,r in rad/s, three surface positions in radians, throttle,
and a filtered pilot load demand. Only forces and moments move the airframe.
See Docs/extra-300l-6dof.md for sources, unmeasured parameters and checks.
"""

import math
from dataclasses import dataclass

import numpy as np

from .physics import (
    CD0,
    CL_ALPHA,
    FT,
    GRAVITY,
    INDUCED_K,
    KNOT,
    PROP_EFFICIENCY,
    RHO0,
    Aircraft,
    G,
    Vector,
    density,
)

SPAN = 8.0
CHORD = 1.404
# Inertia about CG, kg m². Estimated principal magnitudes and product of
# inertia, scaled with mass. These are not measurements of N251EC.
INERTIA = np.array([[780.0, 0.0, -46.0], [0.0, 1110.0, 0.0], [-46.0, 0.0, 1680.0]])
INVERSE = np.linalg.inv(INERTIA)
LIMITS = np.radians([30.0, 25.0, 30.0])
SLEW = np.radians([160.0, 120.0, 160.0])
# Rows Cl, Cm, Cn and columns aileron, elevator, rudder. Per radian.
# Positive aileron rolls right, positive elevator pitches down, positive
# rudder yaws right. Cross derivatives include adverse yaw.
EFFECTIVENESS = np.array([[0.255, 0.0, 0.020], [0.0, -1.18, 0.0], [-0.015, 0.0, 0.129]])
MIXER = np.linalg.inv(EFFECTIVENESS)
LENGTHS = np.array([SPAN, CHORD, SPAN])
VERSION = "extra300l-6dof-1.0"


def cross(a: Vector, b: Vector) -> Vector:
    x, y, z = a
    i, j, k = b
    return np.array((y * k - z * j, z * i - x * k, x * j - y * i))


def body_matrix(quat: Vector) -> Vector:
    x, y, z, w = quat / math.sqrt(float(quat @ quat))
    return np.array(
        (
            (1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)),
            (2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)),
            (2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)),
        )
    )


@dataclass
class Loads:
    acceleration: Vector
    body: Vector
    wind: Vector  # columns wind basis in body coordinates
    forward: Vector
    right: Vector
    down: Vector
    alpha_rad: float
    beta_rad: float
    cl: float
    lift: float
    drag: float
    side: float
    thrust: float
    gz: float
    rho: float
    speed: float
    qs: float
    passive: Vector
    moment: Vector
    gyro: Vector
    angular_accel: Vector
    rpm: float


def evaluate(y: Vector, a: Aircraft) -> Loads:
    body = body_matrix(y[6:10])
    v = y[3:6]
    speed = math.sqrt(float(v @ v))
    u, lateral, w = body.T @ v
    alpha = math.atan2(w, u)
    beta = math.atan2(lateral, math.hypot(u, w))
    ca, sa = math.cos(alpha), math.sin(alpha)
    cb, sb = math.cos(beta), math.sin(beta)
    wind = np.array(((ca * cb, -ca * sb, -sa), (sb, cb, 0.0), (sa * cb, -sa * sb, ca)))
    basis = body @ wind
    rho = density(-y[2])
    qs = 0.5 * rho * speed**2 * a.area_m2
    rates = y[10:13]
    p, q, r = rates * LENGTHS / (2 * speed)
    cl = CL_ALPHA * alpha
    cd = CD0 + INDUCED_K * cl**2 + 0.33 * beta**2 + 0.025 * float(y[13:16] @ y[13:16])
    cy = -0.84 * beta - 0.14 * y[15] - 0.08 * p + 0.22 * r
    lift, drag, side = qs * cl, qs * cd, qs * cy
    power = a.power_w * (rho / RHO0) ** 0.85 * y[16]
    thrust = PROP_EFFICIENCY * power / max(25.0, speed)
    force = wind @ np.array((-drag, side, -lift))
    force[0] += thrust
    accel = GRAVITY + (body @ force) / a.mass_kg
    # Estimated longitudinal static stability, dihedral, weathercock and
    # rate derivatives. Include shaft reaction and rigid-body coupling.
    rpm = 1000 + 1700 * y[16]
    passive = (
        qs
        * LENGTHS
        * np.array(
            (
                -0.075 * beta - 0.42 * p + 0.10 * r,
                -0.64 * alpha - 8.2 * q,
                0.145 * beta - 0.052 * p - 0.23 * r,
            )
        )
    )
    passive[0] -= power / (rpm * math.pi / 30)
    moment = passive + qs * LENGTHS * (EFFECTIVENESS @ y[13:16])
    scale = a.mass_kg / 820.0
    gyro = cross(rates, (INERTIA @ rates) * scale)
    angular = (INVERSE @ (moment - gyro)) / scale
    return Loads(
        accel,
        body,
        wind,
        basis[:, 0],
        basis[:, 1],
        basis[:, 2],
        alpha,
        beta,
        cl,
        lift,
        drag,
        side,
        thrust,
        -force[2] / (a.mass_kg * G),
        rho,
        speed,
        qs,
        passive,
        moment,
        gyro,
        angular,
        rpm,
    )


def surfaces(s: Loads, a: Aircraft, angular: Vector) -> Vector:
    moment = INERTIA @ angular * (a.mass_kg / 820.0) + s.gyro
    return np.clip(MIXER @ ((moment - s.passive) / (s.qs * LENGTHS)), -LIMITS, LIMITS)


def initial_state(a: Aircraft, ias: float, altitude: float) -> Vector:
    y = np.zeros(18)
    y[2] = -altitude * FT
    sigma = density(-y[2]) / RHO0
    y[3] = ias * KNOT / math.sqrt(sigma)
    y[9] = y[17] = 1.0
    y[16] = 0.5
    alpha = 0.0
    # Solve the initial accelerometer condition, axial trim (power permitting)
    # and zero moments jointly. Never rewrite the first output G sample.
    for _ in range(18):
        s = evaluate(y, a)
        alpha += (1.0 - s.gz) * a.mass_kg * G / (s.qs * CL_ALPHA)
        y[7], y[9] = math.sin(alpha / 2), math.cos(alpha / 2)
        y[16] = min(
            1.0,
            s.drag
            * y[3]
            / (PROP_EFFICIENCY * a.power_w * sigma**0.85 * math.cos(alpha)),
        )
        y[13:16] = surfaces(s, a, np.zeros(3))
    if abs(evaluate(y, a).gz - 1.0) > 1e-8:
        raise ValueError("Cannot initialize the requested 1 G exposure")
    return y


def pilot(y: Vector, a: Aircraft, s: Loads, demand: Vector) -> Vector:
    """Rate feedback with dynamic inversion, held through each RK4 step.

    Derive wind-axis rotation from actual acceleration. Incidence and slip
    feedback modify the desired pitch/yaw rates, never the attitude itself.
    """
    load, roll, power = demand
    target_alpha = (y[17] * a.mass_kg * G - s.drag * math.sin(s.alpha_rad)) / (
        s.qs * CL_ALPHA * math.cos(s.alpha_rad)
    )
    target_alpha = float(
        np.clip(target_alpha, -0.96 * a.cl_max / CL_ALPHA, 0.96 * a.cl_max / CL_ALPHA)
    )
    pitch = (
        10.0 * (target_alpha - s.alpha_rad) * math.cos(s.beta_rad)
        - float(s.down @ s.acceleration) / s.speed
    )
    yaw = float(s.right @ s.acceleration) / s.speed + 7.0 * s.beta_rad
    wanted = s.wind @ np.array([roll, pitch, yaw])
    angular = (wanted - y[10:13]) * np.array([12.0, 17.0, 14.0])
    angular[0] = np.clip(angular[0], -math.radians(300), math.radians(300))
    cmd = surfaces(s, a, angular)
    return np.array([*cmd, power, load])


def derivative(y: Vector, a: Aircraft, command: Vector) -> Vector:
    s = evaluate(y, a)
    dy = np.empty_like(y)
    dy[:3] = y[3:6]
    dy[3:6] = s.acceleration
    x, b, z, w = y[6:10]
    p, q, r = y[10:13] * 0.5
    dy[6:10] = (
        w * p + b * r - z * q,
        w * q + z * p - x * r,
        w * r + x * q - b * p,
        -x * p - b * q - z * r,
    )
    dy[10:13] = s.angular_accel
    dy[13:16] = np.clip((command[:3] - y[13:16]) / 0.035, -SLEW, SLEW)
    dy[16] = max(-1.0, min(1.0, (command[3] - y[16]) / 0.4))
    dy[17] = max(-2.5, min(2.5, (command[4] - y[17]) / 0.19))
    return dy


def step(y: Vector, a: Aircraft, command: Vector, dt: float) -> Vector:
    k1 = derivative(y, a, command)
    k2 = derivative(y + 0.5 * dt * k1, a, command)
    k3 = derivative(y + 0.5 * dt * k2, a, command)
    k4 = derivative(y + dt * k3, a, command)
    out = y + dt / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
    q = out[6:10]
    q /= math.sqrt(float(q @ q))
    return out
