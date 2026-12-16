"""Independent checks on the guided flight output, including two RK4 step sizes.

Run with python frontend/scripts/cgem/verify_flight.py. All cases are synthetic. These
diagnostics do not measure flight-test error or individual tolerance.
"""

import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path.cwd()))
from cgem_ext.flight import physics, rigid
from cgem_ext.flight.schemas import FlightRequest
from cgem_ext.flight.simulator import DEFAULT_IAS, simulate


def check(result, loading):
    frames = result.frames
    if result.status != "complete":
        raise ValueError((result.scenario, result.events))
    times = np.array([f.t_s for f in frames])
    positions = np.array([f.position_m for f in frames])
    v = np.array([f.velocity_mps for f in frames])
    q = np.array([f.quaternion for f in frames])
    gz = np.array([f.gz for f in frames])
    altitude = np.array([f.altitude_ft for f in frames])
    true_speed = np.linalg.norm(v, axis=1)
    np.testing.assert_allclose(np.linalg.norm(q, axis=1), 1, atol=1e-10, rtol=0)
    body = Rotation.from_quat(q).as_matrix()
    direction = v / true_speed[:, None]
    mass = 820 if loading == "solo" else 870
    limit = 10 if loading == "solo" else 8
    if (result.aircraft.mass_kg, result.aircraft.g_limit) != (mass, limit):
        raise ValueError("Unexpected mass or load category")
    if (
        np.max(abs(gz)) > limit + 1e-6
        or np.max(altitude) > 16000
        or np.min(altitude) <= 0
    ):
        raise ValueError("Default case left modeled envelope")
    np.testing.assert_allclose(
        [f.vertical_speed_fpm for f in frames], -60 * v[:, 2] / 0.3048, atol=1e-8
    )
    np.testing.assert_allclose(altitude, -positions[:, 2] / 0.3048, atol=1e-8)
    np.testing.assert_allclose(
        [f.tas_kts for f in frames], true_speed * 3600 / 1852, atol=1e-8
    )
    equivalent = (
        true_speed
        * 3600
        / 1852
        * (1 - 0.0065 * altitude * 0.3048 / 288.15) ** (4.25588 / 2)
    )
    np.testing.assert_allclose([f.ias_kts for f in frames], equivalent, atol=1e-7)
    # Reconstruct specific force from velocity differences, without using the
    # solver's lift coefficients, body accelerometer, or guidance commands.
    gravity = np.array([0, 0, 9.80665])
    accel = np.gradient(v, times, axis=0, edge_order=2)
    projection = -np.einsum("ij,ij->i", accel - gravity, body[:, :, 2]) / gravity[2]
    gz_error = float(np.max(abs(gz - projection)))
    # Compare specific mechanical energy change with integrated thrust and drag work.
    # Lift must remain normal to velocity, gravity is accounted for by altitude.
    thrust = np.array([f.forces_n.thrust for f in frames])
    drag = np.array([f.forces_n.drag for f in frames])
    lift = np.array([f.forces_n.lift for f in frames])
    # Resolve force axes independently from velocity and body right.
    right = body[:, :, 1]
    lateral = right - np.sum(right * direction, axis=1)[:, None] * direction
    lateral /= np.linalg.norm(lateral, axis=1)[:, None]
    side = np.array([f.forces_n.side for f in frames])
    lift_direction = np.cross(lateral, direction)
    projected = (
        thrust[:, None] * body[:, :, 0]
        - drag[:, None] * direction
        + lift[:, None] * lift_direction
        + side[:, None] * lateral
    )
    acceleration_error = float(
        np.max(np.linalg.norm(accel - gravity - projected / mass, axis=1))
    )
    power = (
        (thrust * np.einsum("ij,ij->i", body[:, :, 0], direction) - drag)
        * true_speed
        / mass
    )
    work = np.cumsum((power[:-1] + power[1:]) * 0.5 * np.diff(times))
    energy = true_speed**2 / 2 - gravity[2] * positions[:, 2]
    energy_error = float(np.max(np.abs(energy[1:] - energy[0] - work)))
    # Check angular momentum in body axes, including x-z coupling.
    rates = np.array([f.body_rates_rad_s for f in frames])
    inertia = np.array(
        [[780.0, 0.0, -46.0], [0.0, 1110.0, 0.0], [-46.0, 0.0, 1680.0]]
    ) * (mass / 820.0)
    momentum = rates @ inertia
    torque = np.array([f.moments_nm for f in frames])
    angular_error = float(
        np.linalg.norm(
            np.gradient(momentum, times, axis=0, edge_order=2)
            + np.cross(rates, momentum)
            - torque,
            axis=1,
        ).max()
    )
    rotation = Rotation.from_quat(q)
    delta = (rotation[:-1].inv() * rotation[1:]).as_rotvec() / np.diff(times)[:, None]
    kinematics_error = float(np.max(np.abs(delta - (rates[:-1] + rates[1:]) * 0.5)))
    surfaces = np.array(
        [
            [f.controls.aileron_deg, f.controls.elevator_deg, f.controls.rudder_deg]
            for f in frames
        ]
    )
    if np.any(np.abs(surfaces) > [30.0001, 25.0001, 30.0001]) or np.any(
        abs(np.diff(surfaces, axis=0) / np.diff(times)[:, None])
        > [160.001, 120.001, 160.001]
    ):
        raise ValueError("Actuator exceeded travel or slew")
    if not np.isfinite(
        [gz_error, acceleration_error, energy_error, angular_error, kinematics_error]
    ).all():
        raise ValueError("Non-finite residual")
    if angular_error > 400 or kinematics_error > 0.002:
        raise ValueError((result.scenario, angular_error, kinematics_error))
    if gz_error > 0.002 or acceleration_error > 0.08 or energy_error > 0.02:
        raise ValueError((result.scenario, gz_error, acceleration_error, energy_error))
    if abs(frames[-1].vertical_speed_fpm) >= 60 or abs(frames[-1].roll_deg) >= 1:
        raise ValueError("Unsettled recovery")
    for phase in result.phases:
        if "roll" in phase.name.lower():
            frame = frames[int(np.searchsorted(times, phase.end_s))]
            spin = np.dot(
                frame.body_rates_rad_s,
                Rotation.from_quat(frame.quaternion).inv().apply(frame.velocity_mps),
            ) / np.linalg.norm(frame.velocity_mps)
            if abs(math.degrees(spin)) > 2.01:
                raise ValueError("Roll still in progress at phase transition")
    scenario = result.scenario
    if scenario in ("split_s", "immelmann") and (
        abs(frames[-1].heading_deg - 180) > 5
        or (altitude[-1] > altitude[0]) != (scenario == "immelmann")
    ):
        raise ValueError("Reversal or height exchange missed")
    if (
        scenario in ("loop", "aileron_roll", "cuban_eight")
        and np.min(body[:, 2, 2]) > -0.8
    ):
        raise ValueError("Aircraft never inverted")
    if (
        scenario == "cuban_eight"
        and np.count_nonzero(np.diff(np.signbit(body[:, 2, 2]))) != 4
    ):
        raise ValueError("Expected two inversions")
    if scenario == "push_over" and np.min(gz) > -2:
        raise ValueError("No negative load excursion")
    if result.scenario == "coordinated_turn":
        course = math.degrees(math.atan2(v[-1, 1], v[-1, 0])) % 360
        if abs(course - 180) > 1 or np.max(gz) < 3.85:
            raise ValueError(("Turn missed", course, np.max(gz)))
    return {
        "lesson": result.scenario,
        "loading": loading,
        "samples": len(frames),
        "duration_s": result.duration_s,
        "final_heading_deg": frames[-1].heading_deg,
        "max_abs_gz_error": gz_error,
        "max_acceleration_residual_mps2": acceleration_error,
        "max_energy_residual_j_kg": energy_error,
        "max_angular_momentum_residual_nm": angular_error,
        "max_rate_residual_rad_s": kinematics_error,
        "peak_roll_rate_deg_s": float(np.max(abs(np.degrees(rates[:, 0])))),
        "minimum_gz": float(gz.min()),
        "maximum_gz": float(gz.max()),
        "trace_sha256": result.provenance.trace_sha256,
    }


def reference_checks():
    """§5.4 idle forward-CG banked stall table, two 1 G inputs and four held-out points."""
    comparisons = []
    for loading, table in [("solo", [55.0, 59.0, 65.0]), ("dual", [57.0, 61.0, 68.0])]:
        a = physics.Aircraft(loading)
        for bank, published in zip((0, 30, 45), table, strict=True):
            predicted = physics.stall_ias(a, 1 / math.cos(math.radians(bank)))
            comparisons.append([loading, bank, published, predicted])
            if abs(predicted - published) > 1.0:
                raise ValueError(("Published stall table mismatch", comparisons[-1]))
        # Neutral stability of trim and independent impulse tests. Releasing
        # controls must affect motion through moments even without guidance.
        y = rigid.initial_state(a, 140.0, 6000.0)
        s = rigid.evaluate(y, a)
        np.testing.assert_allclose(s.moment, 0, atol=1e-7)
        for axis, sign in enumerate((1, -1, 1)):
            cmd = y[13:18].copy()
            cmd[axis] += math.radians(5.0)
            z = y
            for _ in range(10):
                z = rigid.step(z, a, cmd, 0.01)
            if z[10 + axis] * sign < 0.01:
                raise ValueError(("Incorrect free-control response", axis))
    # Separate unguided, fixed-control transient. The published approximate
    # roll rate has no matching initial conditions, so record, don't fit it.
    solo = physics.Aircraft("solo")
    y = rigid.initial_state(solo, 158.0, 0.0)
    cmd = y[13:18].copy()
    cmd[0] = math.radians(30.0)
    peak = 0.0
    for _ in range(100):
        y = rigid.step(y, solo, cmd, 0.01)
        peak = max(peak, math.degrees(y[10]))
        if abs(rigid.evaluate(y, solo).beta_rad) > math.radians(15):
            raise ValueError("Free roll left sideslip bounds")
    return comparisons, peak


def verify():
    stalls, free_roll = reference_checks()
    rows = []
    for lesson in DEFAULT_IAS:
        for loading in ("solo", "dual"):
            request = FlightRequest(scenario=lesson, loading=loading)
            result = simulate(request)
            row = check(result, loading)
            if loading == "solo":
                fine = simulate(request, dt=0.005)
                check(fine, loading)
                position_error = math.dist(
                    result.frames[-1].position_m, fine.frames[-1].position_m
                )
                duration_error = abs(result.duration_s - fine.duration_s)
                row.update(
                    step_position_delta_m=position_error,
                    step_duration_delta_s=duration_error,
                )
                if position_error > 5 or duration_error > 0.05:
                    raise ValueError(("Step refinement failed", row))
            rows.append(row)
            print(lesson, loading, "OK", file=sys.stderr, flush=True)
    # A 4 G request is deliberately out of reach at this entry speed. The
    # controller must reduce the bank target instead of imposing the trace.
    slow = simulate(FlightRequest(scenario="coordinated_turn", entry_ias_kts=100))
    peak = max(frame.gz for frame in slow.frames)
    if (
        slow.status != "complete"
        or not 2.5 < peak < 3.0
        or abs(slow.frames[-1].heading_deg - 180) > 1
    ):
        raise ValueError(("Low-speed turn failed", slow.status, peak))
    stopped = simulate(FlightRequest(scenario="split_s", altitude_ft=100))
    if stopped.status != "stopped" or stopped.events[-1].kind != "terrain":
        raise ValueError("Terrain stop was lost")
    print(
        json.dumps(
            {
                "decision_eligible": False,
                "runs": rows,
                "stall_table": stalls,
                "one_second_free_roll_peak_deg_s": free_roll,
                "slow_turn_peak_gz": peak,
                "low_entry_stop": stopped.events[-1].kind,
            },
            indent=2,
            allow_nan=False,
        )
    )


if __name__ == "__main__":
    verify()
