"""Generated flight traces share native output decoding with catalog profiles."""

import hashlib
import math
import subprocess
import tempfile
import threading
from itertools import pairwise
from pathlib import Path

from cgem_ext.api.schemas import CGEMRunData, CGEMRunResponse, PilotConfigRequest

from .schemas import Physiology

_PROCESS_SLOTS = threading.BoundedSemaphore(2)


def trace_to_ramps(times_s: list[float], gz: list[float]) -> list[tuple[float, int]]:
    if len(times_s) != len(gz) or len(times_s) < 2:
        raise ValueError("A trace needs matching time and G arrays with at least two samples.")
    if not all(math.isfinite(v) for v in [*times_s, *gz]):
        raise ValueError("Trace values must be finite.")
    if times_s[0] != 0 or abs(gz[0] - 1.0) > 1e-8:
        raise ValueError("CGEM generated traces must start at t=0 with Gnorm=1 G.")
    if times_s[-1] > 120 or max(abs(g) for g in gz) > 15:
        raise ValueError("Generated trace exceeds the 120 s / ±15 G adapter resource envelope.")
    ms = [round(t * 1000) for t in times_s]
    if any(abs(t * 1000 - m) > 1e-7 for t, m in zip(times_s, ms, strict=True)):
        raise ValueError("CGEM trace times must be exact integer milliseconds.")
    if any(b <= a for a, b in pairwise(ms)):
        raise ValueError("Trace times must be strictly increasing.")
    return [
        ((gz[i + 1] - gz[i]) * 1000 / (ms[i + 1] - ms[i]), ms[i + 1] - ms[i])
        for i in range(len(ms) - 1)
    ]


def parse_output(path: Path, scenario: str, pilot_label: str, duration_s: float) -> CGEMRunResponse:
    from cgem_wrapper import _parse_cgem_output

    result = _parse_cgem_output(path, duration_s=duration_s)
    if not result.times_s:
        raise ValueError(
            "CGEM produced no usable native physiology samples; short traces may end before its first 1 s output."
        )
    data = CGEMRunData.model_validate(
        dict(
            Time_s=result.times_s,
            G=result.g_values,
            G_eff=result.geff_values,
            c_bank_s=result.c_bank_values,
            F_con_dl_per_min=result.f_con_values,
            F_vis_dl_per_min=result.f_vis_values,
            F_bo_dl_per_min=result.f_bo_values,
            bo_bank_s=result.bo_bank_values,
            HLAP_mmHg=result.hlap_values,
            Conscious=result.flags_n2,
            Greyout=result.flags_ne2,
            Blackout=result.flags_non2,
        )
    )
    return CGEMRunResponse(
        maneuver=scenario,
        pilot_profile=pilot_label,
        duration_s=duration_s,
        time_to_gloc_s=result.time_to_gloc_s,
        time_to_greyout_s=result.time_to_greyout_s,
        time_to_blackout_s=result.time_to_blackout_s,
        data=data,
    )


def run_trace(
    times_s: list[float], gz: list[float], pilot: PilotConfigRequest, scenario: str
) -> Physiology:
    binary_sha = None
    try:
        from cgem_wrapper import PilotConfig, _prepare_gloc_inp, _resolve_cgem_executable

        ramps = trace_to_ramps(times_s, gz)
        exe = _resolve_cgem_executable()
        binary_sha = hashlib.sha256(exe.read_bytes()).hexdigest()
        kwargs = pilot.model_dump(exclude={"countermeasures_label"})
        cfg = PilotConfig(**kwargs)
        # Concurrency is bounded and the generated experiment is <=120000 iterations.
        # Wrapper resolution/preparation reused; this generated-trace path applies
        # its own 15-second timeout, process capacity and output-size controls.
        if not _PROCESS_SLOTS.acquire(timeout=20):
            raise TimeoutError("CGEM process capacity is busy; retry the simulation.")
        try:
            with tempfile.TemporaryDirectory(prefix="cgem_flight_") as directory:
                root = Path(directory)
                _prepare_gloc_inp(root, egp_name="flight.egp", out_name="flight.out", config=cfg)
                # Wrapper template Gnorm must match the exact initial Gz contract.
                lines = (root / "gloc_inp.dat").read_text().splitlines()
                if abs(float(lines[0].split(",")[0]) - 1.0) > 1e-8:
                    raise ValueError(
                        "CGEM template Gnorm is not 1 G; generated-trace initialization would disagree."
                    )
                (root / "flight.egp").write_text(
                    str(len(ramps)) + "\n" + "".join(f"{rate:.12g}, {ms}\n" for rate, ms in ramps)
                )
                subprocess.run(
                    [str(exe)],
                    cwd=root,
                    check=True,
                    timeout=15,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                result = parse_output(
                    root / "flight.out",
                    scenario,
                    f"who_profile={pilot.who_profile}"
                    if pilot.who_profile is not None
                    else "custom",
                    times_s[-1],
                )
        finally:
            _PROCESS_SLOTS.release()
        return Physiology(status="available", binary_sha256=binary_sha, result=result)
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as exc:
        return Physiology(
            status="unavailable",
            binary_sha256=binary_sha,
            reason=f"Native CGEM physiology unavailable: {type(exc).__name__}: {exc}",
        )
