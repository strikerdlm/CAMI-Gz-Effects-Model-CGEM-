"""Score the full TypeScript audit, recompute independent comparisons and draw figures.

Usage from frontend: python scripts/cgem/validation.py path/to/audit.json [outdir]
"""
import argparse
import json
from pathlib import Path

import matplotlib as mpl
import matplotlib.pyplot as plt

from dynamic_reference import report

DOCS = Path(__file__).resolve().parents[3] / "docs/cgem-dynamic"
COLORS = {"FAA": "#a14919", "A": "#67628e", "B": "#006e83", "effort": "#a02961"}
OBS = [-11, -13]
SE = [4, 3]
MILD = [-.3, -1.3, .7, 2.5]


def figures(data, offline, dest):
    """All participant summaries shown here are directly tabulated aggregate values."""
    mpl.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10,
                         "svg.fonttype": "none", "svg.hashsalt": "cgem-v1",
                         "axes.spines.top": False, "axes.spines.right": False,
                         "axes.spines.left": False, "axes.axisbelow": True,
                         "axes.labelcolor": "#183349", "text.color": "#183349"})

    def style(ax):
        ax.grid(axis="y", color="#dce4ea", linewidth=.65)
        ax.axhline(0, color="#668091", lw=.9)
        ax.set_ylabel("Δ heart pressure (mmHg)")
        ax.tick_params(length=0, pad=6, colors="#344b5d")

    def save(fig, name):
        path = dest / name
        fig.savefig(path, metadata={"Date": None}, bbox_inches="tight", pad_inches=.18)
        plt.close(fig)
        # Matplotlib leaves spaces before line breaks inside SVG paths.
        lines = path.read_text(encoding="utf8").splitlines()
        path.write_text("\n".join(s.rstrip() for s in lines) + "\n", encoding="utf8")

    def curve(ax, name, label, ls="-"):
        values = data["curves"][name]
        time = [(i+1)*.05-31.85 for i in range(len(values))]
        ax.plot(time, values, ls, lw=1.9, color=COLORS[name], label=label)

    fig, (ax, bx) = plt.subplots(1, 2, figsize=(12, 4.2), layout="constrained",
                                 gridspec_kw={"width_ratios": [1.32, 1]})
    style(ax)
    ax.set_title("A   Early response to +3 Gz", weight="bold", loc="left", pad=13)
    ax.axvspan(-1.85, .15, color="#e8edf3")
    ax.axvline(0, color="#8299a9", lw=1, ls=":")
    curve(ax, "FAA", "FAA proxy")
    curve(ax, "A", "A · pooled", "--")
    curve(ax, "B", "B · regional")
    ax.errorbar([2.5, 7.5], OBS, xerr=2.5, yerr=SE, fmt="o", color="#142937",
                capsize=4, lw=1.5, label="Stevenson · mean ± SE")
    ax.set(ylim=(-20, 31), xlim=(-3, 20), xlabel="Time from 95% peak (s)")
    ax.legend(loc="upper left", frameon=False, ncols=2, bbox_to_anchor=(-.02, -.18))
    style(bx)
    bx.set_title("B   Sustained +1.5 Gz", weight="bold", loc="left", pad=13)
    for key, label, off, marker in [("FAA", "FAA equation", -.22, "^"), ("B", "B · regional", 0, "s")]:
        values = offline["konishi"]["FAA_equation" if key == "FAA" else key]["delta"]
        bx.scatter([x+off for x in range(4)], values, color=COLORS[key], marker=marker, s=46, label=label)
    bx.scatter([x+.22 for x in range(4)], MILD, color="#142937", s=35, label="Konishi · mean")
    bx.set_xticks(range(4), ["0–5", "5–10", "10–15", "15–20"])
    bx.set(ylim=(-5, 31), xlabel="Time on plateau (min)", xlim=(-.55, 3.55))
    bx.legend(loc="upper left", frameon=False, ncols=2, bbox_to_anchor=(-.02, -.18))
    save(fig, "pressure-comparison.svg")

    fig, ax = plt.subplots(figsize=(9.2, 3.6), layout="constrained")
    style(ax)
    ax.set_title("Imposed effort and release at +3 Gz", loc="left", weight="bold", pad=12)
    curve(ax, "B", "Relaxed")
    curve(ax, "effort", "Combined effort 0.5")
    ax.axvline(0, color="#8299a9", ls=":", lw=.9)
    ax.set(xlim=(-3, 20), xlabel="Time from 95% peak (s)")
    ax.legend(frameon=False, loc="lower left", ncols=2, bbox_to_anchor=(0, -.37))
    save(fig, "effort-comparison.svg")


def row(values):
    return " | ".join(f"{v:+.2f}" for v in values)


def validation(data, dest):
    dest.mkdir(parents=True, exist_ok=True)
    offline = report()
    figures(data, offline, dest)
    runs = data["report"]
    matrix = data["matrix"]
    diff = max(abs(runs[key]["windows"][i] - offline["stevenson"][key][i])
               for i in range(2) for key in ("A", "B"))
    heun = max(abs(a-b) for a, b in zip(offline["heun"], offline["stevenson"]["B"], strict=True))
    step = max(abs(runs["B"]["windows"][i]-runs[key]["windows"][i])
               for i in range(2) for key in ("half_step", "quarter_step"))
    if [m["total"] for m in matrix] != [1422, 1422, 2844] or any(m["exceptions"] for m in matrix):
        raise ValueError("Unexpected matrix coverage or reference result")
    if max(m["balance"] for m in matrix) > 1e-6 or diff >= .01 or step >= .1:
        raise ValueError("Numerical criteria failed. Inspect raw JSON.")
    snapshot = {"model_version": "cgem-dynamic-v1", "decision_eligible": False,
                "report": runs, "matrix": matrix, "independent": offline}
    (dest / "benchmark.json").write_text(json.dumps(snapshot, indent=2, allow_nan=False) + "\n", encoding="utf8")
    lines = [
        "# Validation results · CGEM-Dynamic v1",
        "",
        "Generated with [validation.py](../../frontend/scripts/cgem/validation.py). "
        "[Protocol](validation-protocol.md) · [Machine-readable results](benchmark.json) · "
        "[Reproduction](reproducibility.md) · [Limitations](limitations.md)",
        "",
        "## Known challenge",
        "",
        "Stevenson Ch 9 Fig 9-4A, 11 men, uninflated trousers, +3 Gz at 1 G/s, seat 23°. "
        "Group ΔMAP was −11 ± 4 and −13 ± 3 mmHg (SE). Threshold time 31.850 s. "
        "The model uses standard 2 and the pre-ramp mean over 1–29,999 ms. "
        "Reported mean recovery toward baseline by about 15 s is qualitative.",
        "",
        "![Early and sustained heart pressure comparisons](pressure-comparison.svg)",
        "",
        "A shows simulations every 50 ms and measured five-second means with horizontal window spans. "
        "Shading indicates the ramp. B offsets markers horizontally for visibility. "
        "Change SD was unavailable. A and B models nearly coincide at +1.5 Gz, so only B is drawn there.",
        "",
        "| Model | 0–5 | 5–10 | 10–15 | 15–20 | MAE | RMSE | Bias | Signs | Within 1 SE | Joint criterion |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|",
    ]
    for key in ("FAA", "A", "B"):
        r = runs[key]
        within = sum(abs(x) <= s for x, s in zip(r["error"], SE, strict=True))
        status = "baseline" if key == "FAA" else (
            "pass" if r["direction"] == 2 and r["mae"] < runs["FAA"]["mae"] else "**fail**")
        lines.append(f'| {key} | {row(r["windows"])} | {r["mae"]:.2f} | {r["rmse"]:.2f} | '
                     f'{r["bias"]:+.2f} | {r["direction"]}/2 | {within}/2 | {status} |')
    lines.extend([
        "",
        "Only the first two windows enter scoring. Errors are prediction minus observation in mmHg. "
        "Relative error divides by absolute observed change. Each pair describes one study.",
        "",
        "| Model | Error 1 | Error 2 | Relative 1 (%) | Relative 2 (%) | End-ramp anchor 1 | End-ramp anchor 2 |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ])
    for key in ("FAA", "A", "B"):
        r = runs[key]
        lines.append(f'| {key} | {row(r["error"])} | {row(r["relativePercent"])} | {row(r["endRamp"][:2])} |')
    lines.extend([
        "",
        "### Simulated landmarks",
        "",
        "Over [0,20) s from 95% peak. Minima and changes are relative to the simulated pre-ramp mean. "
        "A dash indicates no below-baseline return. The recovery check asks whether the absolute "
        "deviation at 15 s is smaller than that at 10 s.",
        "",
        "| Scenario | Min (mmHg) | Time (s) | Deficit (mmHg·s) | Return (s) | At 10 s | At 15 s | Smaller |",
        "|---|---:|---:|---:|---:|---:|---:|---|",
    ])
    for key in ("FAA", "A", "B", "effort", "muscle", "respiratory"):
        r = runs[key]
        back = r["recovery_s"] if r["recovery_s"] is not None else "—"
        lines.append(f'| {key} | {r["nadir"]:+.2f} | {r["nadir_s"]:.3f} | {r["deficit"]:.2f} | {back} | '
                     f'{r["at10"]:+.2f} | {r["at15"]:+.2f} | {abs(r["at15"]) < abs(r["at10"])} |')
    lines.extend([
        "",
        "The weak recovery check can pass during an overshoot. It does not establish correct timing. "
        "The last three rows impose half effort and have no matching human arm. "
        "Release troughs warrant caution. Only the relaxed arms are eligible for the pressure comparison.",
        "",
        "![Synthetic, timed half effort versus relaxed](effort-comparison.svg)",
        "",
        "## Separate study",
        "",
        "Konishi 2018 Table I, n=13, +1.5 G, four successive 5 min epochs relative to 75.4 mmHg. "
        "Changes were −0.30, −1.30, +0.70 and +2.50 mmHg. These are repeated summaries. "
        "Offline standard 2 assumes a uniform axial field and 60 s ramp, with no radial correction. "
        "The long exposure exceeds the browser trace limit. FAA uses continuous Eq. 3 and the external slope "
        "after 12 s above 1.4 G at plateau onset. It is an analytic extension. A and B use 5 ms Python steps.",
        "",
        "| Model | 0–5 | 5–10 | 10–15 | 15–20 min | MAE | RMSE | Bias | Signs |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ])
    for key, r in offline["konishi"].items():
        signs = sum(x*y > 0 for x, y in zip(r["delta"], MILD, strict=True))
        lines.append(f'| {key} | {row(r["delta"])} | {r["mae"]:.3f} | {r["rmse"]:.3f} | '
                     f'{r["bias"]:+.3f} | {signs}/4 |')
    lines.extend([
        "",
        "The dynamic models produce nearly constant changes after the initial transition and miss both early signs. "
        "Absolute pressure, individual trajectories, adaptation and MCA velocity were outside this transfer check. "
        "The lower descriptive error is insufficient to claim external predictive superiority.",
        "",
        "## Numerical checks and throughput",
        "",
        f"Maximum A/B TypeScript vs independent Python Euler discrepancy over the two early means {diff:.3g} mmHg. "
        f"B vs 0.5 and 0.25 ms refinements {step:.5f} mmHg. "
        f"Python Euler vs Heun volume update across four windows {heun:.5f} mmHg, same delayed drive. "
        "All numerical window and volume checks passed. Separate regression tests cover equilibrium.",
        "",
        "Counts are runs with any 1 ms pressure below their own starting proxy by more than 1e−8 mmHg, "
        "out of 474 per condition. Blank cells indicate unrun arms. Each row uses 72 catalog and seven solo guided "
        "traces across six standard subjects. Partial and full mean 0.5 and 1.0. Suit is 5 psi at 60% coverage, "
        "breathing 30 mmHg and combined includes both plus 0.5 effort.",
        "",
        "| Engine | Runs | Steps | Relaxed | Partial | Full | Suit | Breathing | Combined | Max imbalance (mL) | Wall (s) | ms/run | Peak KiB |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ])
    for m in matrix:
        counts = " | ".join(str(m["below"].get(c, "")) for c in
                            ("relaxed", "partial", "full", "suit", "breath", "combined"))
        error = "—" if m["engine"] == "FAA" else f'{m["balance"]:.3g}'
        lines.append(f'| {m["engine"]} | {m["total"]} | {m["steps"]} | {counts} | {error} | '
                     f'{m["elapsed_s"]:.2f} | {1000*m["elapsed_s"]/m["total"]:.2f} | {m["processPeakKiB"]} |')
    lines.extend([
        "",
        "5,688 of 5,688 matrix runs completed, 0 numerical failures. Process high-water RSS includes preceding "
        "dense 1 kHz analyses and shared allocations. Timings use sparse output in one Node process. "
        "These counts combine onset, release, unloading and other phases. No incidence inference is possible.",
        "",
        "The [source audit](scientific-review.md) and [replication notes](reproducibility.md) distinguish "
        "native Fortran, Python and browser TypeScript. No predictive interval, "
        "event-level validation, individual agreement, nadir timing error or calibration slope is estimable from these summaries.",
    ])
    (dest / "validation-results.md").write_text("\n".join(lines) + "\n", encoding="utf8")
    return snapshot


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audit", type=Path)
    parser.add_argument("destination", type=Path, nargs="?", default=DOCS)
    args = parser.parse_args()
    validation(json.loads(args.audit.read_text(encoding="utf8")), args.destination)
