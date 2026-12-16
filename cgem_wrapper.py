from __future__ import annotations

import math
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, asdict
from pathlib import Path
import sys
from typing import Dict, List, Optional, Tuple

from aerobatic_profiles import Sample, load_profile, to_ramps


BASE_GLOC_INP = Path(__file__).resolve().parent / "gloc_inp.dat"
# Saved in dataset sidecars so new summaries can be distinguished from frozen v1.
CUSTOM_OUTPUT_DECODER = "custom-v2"


def _positive_float_env(name: str, default: float) -> float:
    try:
        value = float(os.getenv(name, str(default)))
    except ValueError:
        return default
    return value if math.isfinite(value) and value > 0 else default


CGEM_SUBPROCESS_TIMEOUT_S = _positive_float_env("CGEM_SUBPROCESS_TIMEOUT_S", 30.0)


def _resolve_cgem_executable() -> Path:
    """Resolve the correct CGEM executable path for the current OS.

    On Windows, prefer `cgem.exe`. On POSIX, prefer the `cgem` binary.
    Falls back between variants if one is missing. Ensures the resolved
    path is a regular file (not a directory).
    """
    root = Path(__file__).resolve().parent
    candidates = []

    if sys.platform.startswith("win"):
        candidates.extend([
            root / "cgem.exe",
            root / "cgem",
        ])
    else:
        candidates.extend([
            root / "cgem",
            root / "cgem.exe",
        ])

    for candidate in candidates:
        if candidate.is_file():
            return candidate

    # Provide a helpful error with the checked locations
    checked = ", ".join(str(p) for p in candidates)
    raise FileNotFoundError(f"CGEM executable not found. Checked: {checked}")


@dataclass(frozen=True)
class CentrifugeRow:
    """One CGEM 10F8.3 record. Recovery excludes the programmed hold."""

    time_to_gloc_s: float
    recovery_after_hold_s: float
    time_to_greyout_s: float
    time_to_blackout_s: float
    return_rate_g_per_s: float
    g_at_recovery: float
    g_at_gloc: float
    g_at_blackout: float
    g_at_greyout: float
    min_life_s: float


@dataclass
class CGEMResult:
    time_to_greyout_s: Optional[float]
    time_to_blackout_s: Optional[float]
    time_to_gloc_s: Optional[float]

    # Snapshot of last known physiological values (optional, for display)
    last_time_s: Optional[float] = None
    last_g: Optional[float] = None
    last_geff: Optional[float] = None

    # Full time-series from CGEM output for plotting and analysis
    times_s: Optional[List[float]] = None
    g_values: Optional[List[float]] = None
    geff_values: Optional[List[float]] = None
    # Native transition counts are folded by parity: 0 baseline, 1 loss, 2 restored.
    flags_n2: Optional[List[int]] = None  # consciousness flag
    flags_ne2: Optional[List[int]] = None  # vision flag (greyout)
    flags_non2: Optional[List[int]] = None  # blackout flag

    # Additional time-series (if available from custom() output)
    c_bank_values: Optional[List[float]] = None  # consciousness bank (boc)
    f_con_values: Optional[List[float]] = None   # cerebral flow for consciousness (F)
    f_vis_values: Optional[List[float]] = None   # peripheral visual flow (FOG)
    f_bo_values: Optional[List[float]] = None    # central visual flow (FON)
    bo_bank_values: Optional[List[float]] = None # blackout bank (bonoc)
    hlap_values: Optional[List[float]] = None    # heart-level mean arterial pressure (HLAP)
    # Time integrated by custom(), including the catalog's 1 ms steps.
    # This can extend beyond the final emitted sample (last_time_s).
    duration_s: Optional[float] = None
    centrifuge_rows: tuple[CentrifugeRow, ...] = ()
    native_stderr: str = ""


@dataclass(frozen=True)
class PilotConfig:
    """Pilot/subject configuration for CGEM.

    If who_profile is provided (1..6), the Fortran model will override
    subject physiology (flows, BP, sex, height) to that standard profile.
    In that case, only countermeasures and other non-subject parameters
    (e.g., suit, AGSM, PBG, seat tilt, drug delay) will be applied.

    If who_profile is None, a custom subject is used (who=0) and all
    provided fields will be written into gloc_inp.dat.
    """
    # Standard subject selection (1..6) or None for custom
    who_profile: Optional[int] = 2

    # Subject physiology (used when who_profile is None)
    male: Optional[int] = 1  # 1 male, 0 female
    height_cm: Optional[float] = 179.0
    baseline_systolic_bp: Optional[float] = 120.0
    baseline_diastolic_bp: Optional[float] = 80.0
    max_systolic_bp: Optional[float] = 177.0
    max_diastolic_bp: Optional[float] = 80.0
    g_tolerance_multiplier: Optional[float] = 1.0  # gtm
    heart_response_tau_s: Optional[float] = 2.5  # beta
    # Consciousness and life reserves (seconds)
    conbank_s: Optional[float] = 7.1
    lifebank_s: Optional[float] = 180.0

    # Countermeasures and state
    gsuit_max_psi: float = 0.0
    gsuit_coverage_fraction: float = 0.0  # 0.0 - 0.7
    agsm_effectiveness: float = 0.0  # 0..1
    pbg_max_mmhg: float = 0.0  # 0..60
    pretest_other_strain_mmhg: float = 0.0  # 0..60
    non_agsm_tensing_limit_mmhg: float = 0.0  # 0..60
    seat_tilt_deg: float = 10.0  # from vertical
    drug_delay_s: float = 0.0

    # Dehydration level as fraction 0.0 (none) .. 1.0 (severe)
    dehydration_level: float = 0.0

    def to_cache_key(self) -> str:
        # Simple stable string for streamlit cache keys
        d: Dict[str, object] = asdict(self)
        # Convert None to a JSON-friendly null via repr
        return str(sorted(d.items()))

def _profile_to_egp_lines(samples: List[Sample], g0: float = 1.0) -> List[Tuple[float, int]]:
    return to_ramps(samples, g0)


def _write_egp_file(egp_lines: List[Tuple[float, int]], path: Path) -> None:
    # First line: number of subsequent lines
    with path.open("w", encoding="utf-8") as f:
        f.write(f"{len(egp_lines)}\n")
        for dgdt, ms in egp_lines:
            # Fortran free-form read tolerant to spaces/commas
            f.write(f"{dgdt:.6g}, {int(ms)}\n")


def _prepare_gloc_inp(
    temp_dir: Path,
    egp_name: str = "input.egp",
    out_name: str = "output.out",
    config: Optional[PilotConfig] = None,
) -> None:
    """Copy base gloc_inp.dat into temp_dir and set custom profile I/O names.

    We assume base file has the standard structure (lines 30-32 control gfile and names).
    """
    assert len(egp_name) <= 12 and len(out_name) <= 12, "EGP and OUT names must be <= 12 chars per CGEM"

    src = BASE_GLOC_INP
    dst = temp_dir / "gloc_inp.dat"
    lines = src.read_text(encoding="utf-8").splitlines()

    # Defensive: ensure there are enough lines
    if len(lines) < 33:
        raise RuntimeError("gloc_inp.dat has unexpected format (too few lines)")

    # Indices based on provided template (1-based in file):
    # 30: gfile (0 or 1)
    # 31: egpname (12 char max)
    # 32: egpoutname (12 char max)
    def _set_line(idx0: int, value_str: str) -> None:
        # idx0 is 0-based line index
        if idx0 < 0 or idx0 >= len(lines):
            return
        # Preserve any comment after the first comma
        if "," in lines[idx0]:
            _, comment = lines[idx0].split(",", 1)
            lines[idx0] = f"{value_str},{comment}"
        else:
            lines[idx0] = value_str

    # Set gfile to 1 (use custom experimental profile), then set names
    _set_line(29, "1")
    _set_line(30, egp_name)
    _set_line(31, out_name)

    # Apply subject and countermeasure overrides
    if config is not None:
        # who_profile: if provided (1..6), use standard subject. else custom.
        who = config.who_profile if config.who_profile in (1, 2, 3, 4, 5, 6) else 0
        _set_line(28, str(who))  # who at 1-based line 29 -> 0-based index 28

        # Countermeasures and other non-subject parameters (always applicable)
        _set_line(19, f"{float(config.gsuit_max_psi):.1f}")  # line 20 smpsi
        _set_line(20, f"{float(config.gsuit_coverage_fraction):.2f}")  # 21 sbc
        _set_line(21, f"{float(config.agsm_effectiveness):.2f}")  # 22 agsm
        _set_line(22, f"{float(config.pbg_max_mmhg):.1f}")  # 23 pbg
        _set_line(23, f"{float(config.pretest_other_strain_mmhg):.1f}")  # 24 otherstrain
        _set_line(24, f"{float(config.non_agsm_tensing_limit_mmhg):.1f}")  # 25 tenlim
        _set_line(25, f"{float(config.seat_tilt_deg):.1f}")  # 26 seattilt
        _set_line(26, f"{float(config.drug_delay_s):.1f}")  # 27 Drugdelay

        if who == 0:
            # Custom subject: write all subject physiology fields
            male_val = 1 if (config.male is None or int(config.male) == 1) else 0
            _set_line(17, str(int(male_val)))  # 18 male
            _set_line(18, f"{float(config.height_cm if config.height_cm is not None else 179.0):.1f}")  # 19 height

            # Baseline and max BPs
            bsp = float(config.baseline_systolic_bp or 120.0)
            bdp = float(config.baseline_diastolic_bp or 80.0)
            msp = float(config.max_systolic_bp or 177.0)
            mdp = float(config.max_diastolic_bp or 80.0)

            # Adjust for dehydration fractionally: reduce BPs modestly and normal flow
            dehydr = max(0.0, min(1.0, float(config.dehydration_level)))
            if dehydr > 0:
                # empirical simple adjustments
                bsp -= 10.0 * dehydr
                bdp -= 5.0 * dehydr
                msp -= 10.0 * dehydr
                mdp -= 5.0 * dehydr

            _set_line(8, f"{bsp:.1f}")  # 9 BSP
            _set_line(9, f"{bdp:.1f}")  # 10 BDP
            _set_line(10, f"{msp:.1f}")  # 11 MSP
            _set_line(11, f"{mdp:.1f}")  # 12 MDP

            # Flow parameters and reserves
            fnorm = float(_extract_numeric(lines[2], default=49.5))
            fmax = float(_extract_numeric(lines[3], default=110.0))
            fcon = float(_extract_numeric(lines[4], default=19.0))
            flife = float(_extract_numeric(lines[5], default=9.0))
            # Apply dehydration to flows (reduce normal and max flows)
            if dehydr > 0:
                fnorm *= (1.0 - 0.10 * dehydr)  # up to 10% reduction
                fmax *= (1.0 - 0.10 * dehydr)

            _set_line(2, f"{fnorm:.1f}")  # 3 fnorm
            _set_line(3, f"{fmax:.1f}")  # 4 fmax
            _set_line(4, f"{fcon:.1f}")  # 5 fcon
            _set_line(5, f"{flife:.1f}")  # 6 flife

            gtm = float(config.g_tolerance_multiplier or 1.0)
            beta = float(config.heart_response_tau_s or 2.5)
            _set_line(6, f"{gtm:.2f}")  # 7 gtm
            _set_line(7, f"{beta:.2f}")  # 8 beta

            conbank = float(config.conbank_s or 7.1)
            lifebank = float(config.lifebank_s or 180.0)
            _set_line(12, f"{conbank:.1f}")  # 13 conbank
            _set_line(13, f"{lifebank:.1f}")  # 14 lifebank


    dst.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _prepare_gloc_inp_internal(
    temp_dir: Path,
    out_name: str = "output.out",
    g0: float = 1.0,
    gmax: float = 9.0,
    gmaxtime: float = 1.0,
    rampup: float = 0.5,
    rampdown: float = 0.5,
    config: Optional[PilotConfig] = None,
) -> None:
    """Prepare gloc_inp.dat to run the internal centrifuge experiment modes.

    Sets gfile=0 and writes outname (line 28), g0/gmax (1-2), gmaxtime (15), rampup (16), rampdown (17).
    Applies subject/countermeasure overrides similar to the custom path.
    """
    assert len(out_name) <= 12, "OUT name must be <= 12 chars per CGEM"

    src = BASE_GLOC_INP
    dst = temp_dir / "gloc_inp.dat"
    lines = src.read_text(encoding="utf-8").splitlines()

    if len(lines) < 33:
        raise RuntimeError("gloc_inp.dat has unexpected format (too few lines)")

    def _set_line(idx0: int, value_str: str) -> None:
        if idx0 < 0 or idx0 >= len(lines):
            return
        if "," in lines[idx0]:
            _, comment = lines[idx0].split(",", 1)
            lines[idx0] = f"{value_str},{comment}"
        else:
            lines[idx0] = value_str

    # Core experiment settings
    _set_line(0, f"{float(g0):.3f}")         # 1 G0
    _set_line(1, f"{float(gmax):.3f}")       # 2 Gmax
    _set_line(14, f"{float(gmaxtime):.3f}")  # 15 gmaxtime
    _set_line(15, f"{float(rampup):.3f}")    # 16 rampup
    _set_line(16, f"{float(rampdown):.3f}")  # 17 rampdown
    _set_line(27, out_name)                   # 28 outname
    _set_line(29, "0")                       # 30 gfile = 0 (internal)

    # Subject and countermeasure overrides
    if config is not None:
        who = config.who_profile if config.who_profile in (1, 2, 3, 4, 5, 6) else 0
        _set_line(28, str(who))  # who at line 29

        # Countermeasures
        _set_line(19, f"{float(config.gsuit_max_psi):.1f}")
        _set_line(20, f"{float(config.gsuit_coverage_fraction):.2f}")
        _set_line(21, f"{float(config.agsm_effectiveness):.2f}")
        _set_line(22, f"{float(config.pbg_max_mmhg):.1f}")
        _set_line(23, f"{float(config.pretest_other_strain_mmhg):.1f}")
        _set_line(24, f"{float(config.non_agsm_tensing_limit_mmhg):.1f}")
        _set_line(25, f"{float(config.seat_tilt_deg):.1f}")
        _set_line(26, f"{float(config.drug_delay_s):.1f}")

        if who == 0:
            male_val = 1 if (config.male is None or int(config.male) == 1) else 0
            _set_line(17, str(int(male_val)))
            _set_line(18, f"{float(config.height_cm if config.height_cm is not None else 179.0):.1f}")

            bsp = float(config.baseline_systolic_bp or 120.0)
            bdp = float(config.baseline_diastolic_bp or 80.0)
            msp = float(config.max_systolic_bp or 177.0)
            mdp = float(config.max_diastolic_bp or 80.0)

            dehydr = max(0.0, min(1.0, float(config.dehydration_level)))
            if dehydr > 0:
                bsp -= 10.0 * dehydr
                bdp -= 5.0 * dehydr
                msp -= 10.0 * dehydr
                mdp -= 5.0 * dehydr

            _set_line(8, f"{bsp:.1f}")
            _set_line(9, f"{bdp:.1f}")
            _set_line(10, f"{msp:.1f}")
            _set_line(11, f"{mdp:.1f}")

            fnorm = float(_extract_numeric(lines[2], default=49.5))
            fmax = float(_extract_numeric(lines[3], default=110.0))
            fcon = float(_extract_numeric(lines[4], default=19.0))
            flife = float(_extract_numeric(lines[5], default=9.0))
            if dehydr > 0:
                fnorm *= (1.0 - 0.10 * dehydr)
                fmax *= (1.0 - 0.10 * dehydr)
            _set_line(2, f"{fnorm:.1f}")
            _set_line(3, f"{fmax:.1f}")
            _set_line(4, f"{fcon:.1f}")
            _set_line(5, f"{flife:.1f}")

            gtm = float(config.g_tolerance_multiplier or 1.0)
            beta = float(config.heart_response_tau_s or 2.5)
            _set_line(6, f"{gtm:.2f}")
            _set_line(7, f"{beta:.2f}")

            conbank = float(config.conbank_s or 7.1)
            lifebank = float(config.lifebank_s or 180.0)
            _set_line(12, f"{conbank:.1f}")
            _set_line(13, f"{lifebank:.1f}")

    dst.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _extract_numeric(line: str, default: float = 0.0) -> float:
    try:
        token = line.split(",", 1)[0].strip()
        return float(token)
    except Exception:
        return default


def _run_cgem(temp_dir: Path) -> str:
    exe_path = _resolve_cgem_executable()
    process = subprocess.run(
        [str(exe_path)],
        cwd=str(temp_dir),
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=CGEM_SUBPROCESS_TIMEOUT_S,
    )
    return process.stderr.decode("utf-8", errors="replace").strip()


def _parse_cgem_output(out_path: Path, *, duration_s: Optional[float] = None) -> CGEMResult:
    """Decode the FAA external-profile table (User Guide, Appendix C).

    src/cgem.f custom() writes format 700 twice. Periodic rows use whole
    seconds before that millisecond's G and bank updates. Transition rows
    use elapsed milliseconds after integration. bankbal/eyebbal increment
    a counter on *every* change, so odd means impaired and positive even
    means restored. Keep the first observed loss time for each counter.
    """
    next_second = 1
    previous = (0, 0, 0)
    last_ms = -1
    samples: dict[int, tuple[list[float], tuple[int, ...]]] = {}
    onsets: list[float | None] = [None, None, None]
    if out_path.stat().st_size > 8_000_000:
        raise ValueError("CGEM output exceeds the bounded adapter output size.")

    in_table = False
    for line in out_path.read_text().splitlines():
        parts = line.split()
        if not parts:
            continue
        if not in_table:
            if parts[:3] == ["Time", "G", "Geff"]:
                in_table = True
                continue
            # The native subject preamble and the internal centrifuge-mode
            # summary are separate formats. Headerless test rows are valid.
            if len(parts) != 12 or not parts[0].isnumeric():
                continue
            in_table = True
        if len(parts) != 12 and len(line) == 86:
            # FORMAT(1i12,2f7.3,6f8.3,3i4) can join adjacent full fields.
            edges = (0, 12, 19, 26, 34, 42, 50, 58, 66, 74, 78, 82, 86)
            parts = [line[a:b] for a, b in zip(edges[:-1], edges[1:], strict=True)]
        if len(parts) != 12:
            raise ValueError("CGEM produced an incomplete physiology row.")
        try:
            values = [float(v) for v in parts]
        except ValueError:
            raise ValueError("CGEM produced a non-numeric/overflow physiology row.") from None
        if not all(math.isfinite(v) for v in values):
            raise ValueError("CGEM produced non-finite physiology.")
        if not values[0].is_integer() or values[0] <= 0:
            raise ValueError("CGEM timestamp must be a positive integer.")
        raw = int(values[0])
        counters = (int(values[9]), int(values[10]), int(values[11]))
        if any(v != int(v) for v in values[9:]) or any(
            new - old not in (0, 1) for old, new in zip(previous, counters, strict=True)
        ):
            raise ValueError("CGEM produced a missing or invalid state transition.")
        changed = counters != previous
        if changed:
            ms = raw
            if ms >= next_second * 1000:
                raise ValueError("CGEM output skipped a required periodic sample.")
        elif raw == next_second:
            ms = raw * 1000 - 1
            next_second += 1
        else:
            raise ValueError("CGEM output has an unexpected periodic timestamp.")
        if ms < last_ms or (duration_s is not None and ms / 1000 > duration_s):
            raise ValueError("CGEM output has an out-of-order or out-of-range timestamp.")
        for i, count in enumerate(counters):
            if count % 2 and onsets[i] is None:
                onsets[i] = ms / 1000
        # At .999 s the periodic row can repeat a just-recorded transition.
        # Preserve that exact transition, with one sample per timestamp.
        if changed or ms not in samples:
            flags = tuple(0 if c == 0 else 1 if c % 2 else 2 for c in counters)
            samples[ms] = (values, flags)
        previous = counters
        last_ms = ms

    if duration_s is not None and next_second != math.floor(duration_s) + 1:
        raise ValueError("CGEM output is missing the final expected periodic sample.")
    rows = list(samples.values())

    def col(index: int) -> list[float]:
        return [values[index] for values, _ in rows]

    return CGEMResult(
        time_to_gloc_s=onsets[0],
        time_to_greyout_s=onsets[1],
        time_to_blackout_s=onsets[2],
        last_time_s=last_ms / 1000 if rows else None,
        last_g=rows[-1][0][1] if rows else None,
        last_geff=rows[-1][0][2] if rows else None,
        times_s=[ms / 1000 for ms in samples],
        g_values=col(1),
        geff_values=col(2),
        c_bank_values=col(3),
        f_con_values=col(4),
        f_vis_values=col(5),  # FOG, greyout
        f_bo_values=col(6),   # FON, blackout
        bo_bank_values=col(7),
        hlap_values=col(8),
        flags_n2=[flags[0] for _, flags in rows],
        flags_ne2=[flags[1] for _, flags in rows],
        flags_non2=[flags[2] for _, flags in rows],
        duration_s=duration_s,
    )


def run_cgem_for_profile(profile_id: str, config: Optional[PilotConfig] = None) -> Tuple[CGEMResult, Path]:
    """Run CGEM on a given aerobatic profile identifier.

    Returns: (CGEMResult, temp_dir_path) for inspection. Caller may clean up.
    """
    samples = load_profile(profile_id)
    egp_lines = _profile_to_egp_lines(samples)

    # Use a persistent temp directory so that callers can inspect outputs
    temp_dir_path = tempfile.mkdtemp(prefix="cgem_run_")
    temp_dir = Path(temp_dir_path)

    try:
        # Prepare files
        egp_path = temp_dir / "input.egp"
        _write_egp_file(egp_lines, egp_path)
        _prepare_gloc_inp(temp_dir, egp_name="input.egp", out_name="output.out", config=config)

        # Run CGEM
        diagnostics = _run_cgem(temp_dir)

        # Parse output
        out_path = temp_dir / "output.out"
        duration_s = sum(ms for _, ms in egp_lines) / 1000
        result = _parse_cgem_output(out_path, duration_s=duration_s)
        result.native_stderr = diagnostics
        return result, temp_dir
    except Exception:
        # On failure, clean the temp dir and re-raise
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise


def _parse_centrifuge_output(path: Path) -> CGEMResult:
    """Read the native internal-mode summary, including adjacent full fields."""
    if path.stat().st_size > 8_000_000:
        raise ValueError("CGEM centrifuge output too large")
    rows = []
    header = "T-GLOC T-RECON T-GREY T-BLACK dGz/dt Gz@C Gz@U Gz@B Gz@G minLife".split()
    in_table = False
    wrapped = False
    for line in path.read_text().splitlines():
        if not in_table:
            # The shipped Windows runtime wraps the last label across two lines.
            words = line.split()
            in_table = words == header or (wrapped and words == ["Life"])
            wrapped = words == [*header[:-1], "min"]
            continue
        if not line.strip():
            continue
        if len(line.rstrip()) != 80:
            raise ValueError("Malformed CGEM centrifuge record width")
        values = [float(line[i:i + 8]) for i in range(0, 80, 8)]
        if not all(map(math.isfinite, values)):
            raise ValueError("Non-finite CGEM centrifuge measurement")
        rows.append(CentrifugeRow(*values))
    if not rows:
        raise ValueError("Missing CGEM centrifuge summary")
    row = rows[0] if len(rows) == 1 else None
    return CGEMResult(
        time_to_greyout_s=row.time_to_greyout_s if row else None,
        time_to_blackout_s=row.time_to_blackout_s if row else None,
        time_to_gloc_s=row.time_to_gloc_s if row else None,
        centrifuge_rows=tuple(rows),
    )


def run_cgem_centrifuge(
    g0: float = 1.0,
    gmax: float = 9.0,
    gmaxtime: float = 1.0,
    rampup: float = 0.5,
    rampdown: float = 0.5,
    config: Optional[PilotConfig] = None
) -> Tuple[CGEMResult, Path]:
    """Run CGEM using the internal centrifuge experiment mode (gfile=0).

    Returns: (CGEMResult, temp_dir_path)
    """
    values = [g0, gmax, gmaxtime, rampup, rampdown]
    if not all(map(math.isfinite, values)) or round(gmax, 3) <= round(g0, 3) or gmaxtime < 0:
        raise ValueError("Invalid centrifuge settings")
    if any(r < 0 or (r > 0 and round(r, 3) == 0) for r in (rampup, rampdown)):
        raise ValueError("Rates must be nonnegative and representable at three decimals")
    # The native sweep ignores the requested onset if only return is zero.
    if rampup > 0 and rampdown == 0:
        raise ValueError("A fixed onset requires a positive return rate")
    temp_dir_path = tempfile.mkdtemp(prefix="cgem_run_")
    temp_dir = Path(temp_dir_path)
    try:
        _prepare_gloc_inp_internal(
            temp_dir,
            out_name="output.out",
            g0=g0,
            gmax=gmax,
            gmaxtime=gmaxtime,
            rampup=rampup,
            rampdown=rampdown,
            config=config,
        )
        diagnostics = _run_cgem(temp_dir)
        out_path = temp_dir / "output.out"
        result = _parse_centrifuge_output(out_path)
        if len(result.centrifuge_rows) != (1 if rampup else 1000):
            raise ValueError("Incomplete CGEM centrifuge summary")
        result.native_stderr = diagnostics
        return result, temp_dir
    except Exception:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise

if __name__ == "__main__":
    import argparse, json

    parser = argparse.ArgumentParser(description="Run CGEM on an aerobatic profile and print event times")
    parser.add_argument("profile_id", help="Profile identifier (see aerobatic_profiles.PROFILES)")
    args = parser.parse_args()

    res, tmp = run_cgem_for_profile(args.profile_id)
    print(json.dumps({
        "time_to_greyout_s": res.time_to_greyout_s,
        "time_to_blackout_s": res.time_to_blackout_s,
        "time_to_gloc_s": res.time_to_gloc_s,
        "last_g": res.last_g,
        "last_geff": res.last_geff,
        "num_points": len(res.times_s or []),
    }, indent=2))
    print(f"Temporary files in: {tmp}")
