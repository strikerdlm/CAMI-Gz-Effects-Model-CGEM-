"""FastAPI service exposing the CGEM ML extension layer.

Endpoints
---------

GET  /              — landing payload pointing at /docs
GET  /healthz       — liveness probe
GET  /version       — package version, binary SHA, dataset metadata
GET  /sensitivity/{target}
                    — precomputed Sobol indices loaded from
                      data/results/sensitivity/sobol_first_total.csv
POST /predict       — one-row prediction with conformal interval + OOD flag
POST /sweep         — batched predictions (same surrogate path)
POST /run-cgem      — authoritative path: invokes the Fortran binary
                      and returns the v2.2.0 CGEMRun JSON shape

The CORS layer is wide-open by default for local frontend
development; production deployments should narrow ``allow_origins``.
"""

from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import cast

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from cgem_ext.api.inference import build_inference_row
from cgem_ext.api.physiology import PythonRequest, PythonResponse, run_python
from cgem_ext.api.schemas import (
    CGEMRunData,
    CGEMRunResponse,
    HealthResponse,
    IntervalCalibration,
    PredictionRequest,
    PredictionResponse,
    RunCGEMRequest,
    SensitivityResponse,
    SobolFeatureIndex,
    SweepRequest,
    SweepResponse,
    TargetPrediction,
    VersionResponse,
)
from cgem_ext.api.state import AppState
from cgem_ext.flight.schemas import FlightRequest, FlightResponse
from cgem_ext.surrogate import TARGETS, MondrianSplitConformal, TwoStageXGBSurrogate

# ── Lifespan: build app state once on startup ────────────────────────


def _lifespan(state_factory: Callable[[], AppState]):
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.cgem = state_factory()
        yield

    return lifespan


def create_app(state_factory: Callable[[], AppState] = AppState.build) -> FastAPI:
    app = FastAPI(
        title="CGEM ML Extension API",
        version="0.2.0",
        description=(
            "ML-augmented framework for CAMI G-Effects Model: surrogate "
            "emulator, OOD detection, conformal prediction intervals, "
            "archived sensitivity analysis, native reference simulation and "
            "experimental Python physiology for research."
        ),
        lifespan=_lifespan(state_factory),
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    try:
        max_runs = int(os.getenv("CGEM_MAX_CONCURRENT_RUNS", "2"))
    except ValueError:
        max_runs = 2
    app.state.cgem_run_semaphore = asyncio.Semaphore(max(1, max_runs))
    _register_routes(app)
    return app


# ── Helpers ──────────────────────────────────────────────────────────


def _state(request: Request) -> AppState:
    state: AppState = request.app.state.cgem
    return state


def _interval(
    cp: MondrianSplitConformal | None, point: float, category: str, censored: bool,
) -> tuple[float | None, float | None, IntervalCalibration]:
    evidence = IntervalCalibration(
        scope="unavailable",
        eligibility="event_positive_finite_scores" if censored else "finite_scores",
    )
    if cp is None:
        return None, None, evidence
    provenance = cp.interval_provenance(category)
    evidence.n_calibration = provenance.n_calibration
    evidence.category_n_calibration = provenance.category_n_calibration
    evidence.nominal_coverage = 1 - cp.fit_info.alpha
    if provenance.scope == "unavailable":
        return None, None, evidence
    lower, upper = cp.predict_interval(
        test_predictions=np.array([point]), test_strata=np.array([category]),
    )
    lo, hi = float(lower[0]), float(upper[0])
    if not (np.isfinite(lo) and np.isfinite(hi)):
        return None, None, evidence
    evidence.scope = provenance.scope
    return lo, hi, evidence


def _predict_one(state: AppState, req: PredictionRequest) -> PredictionResponse:
    df, resolved = build_inference_row(req)
    if resolved.waveform is None and state.inline is not None:
        state = state.inline
    target_outputs: list[TargetPrediction] = []

    category = str(df["maneuver_category"].iloc[0])
    for spec in TARGETS:
        model = state.surrogates[spec.name]
        cp = state.conformals.get(spec.name)
        point = float(model.predict(df)[0])
        lo, hi, evidence = _interval(cp, point, category, spec.censored)
        # build_surrogate chooses the two-stage model for censored targets.
        event_p = (
            float(cast(TwoStageXGBSurrogate, model).predict_event_probability(df)[0])
            if spec.censored else None
        )
        target_outputs.append(
            TargetPrediction(
                target=spec.name,
                censored=spec.censored,
                point=point,
                lo=lo,
                hi=hi,
                interval_calibration=evidence,
                event_probability=event_p,
                expected_time_s=event_p * point if event_p is not None else None,
            )
        )

    ood_score = float(state.ood_detector.score(df)[0]) if state.ood_detector is not None else 0.0
    in_envelope = (
        bool(state.ood_abstainer.is_in_envelope(np.array([ood_score]))[0])
        if state.ood_abstainer is not None
        else True
    )

    return PredictionResponse(
        targets=target_outputs,
        ood=not in_envelope,
        ood_score=ood_score,
        in_envelope=in_envelope,
        model_version=state.package_version,
        cgem_binary_sha256=state.cgem_binary_sha256,
        resolved_maneuver=resolved.maneuver_id,
        maneuver_category=resolved.category,
        calibration_scope=resolved.calibration_scope,
        source="surrogate",
    )


# ── Route registration ──────────────────────────────────────────────


def _register_routes(app: FastAPI) -> None:

    @app.get("/", include_in_schema=False)
    async def root() -> JSONResponse:
        return JSONResponse(
            {
                "service": "CGEM ML Extension API",
                "docs": "/docs",
                "openapi": "/openapi.json",
                "health": "/healthz",
            }
        )

    @app.get("/healthz", response_model=HealthResponse, tags=["meta"])
    async def healthz(request: Request) -> HealthResponse:
        try:
            _ = _state(request)
            return HealthResponse(status="ok")
        except Exception as exc:
            return HealthResponse(status="degraded", detail=str(exc))

    @app.get("/version", response_model=VersionResponse, tags=["meta"])
    async def version(request: Request) -> VersionResponse:
        state = _state(request)
        return VersionResponse(
            package_version=state.package_version,
            cgem_binary_sha256=state.cgem_binary_sha256,
            dataset_name=state.dataset_path.name,
            dataset_master_seed=state.master_seed,
            targets=[t.name for t in TARGETS],
        )

    @app.get(
        "/sensitivity/{target}",
        response_model=SensitivityResponse,
        tags=["analysis"],
    )
    async def sensitivity(target: str, request: Request) -> SensitivityResponse:
        state = _state(request)
        if state.sensitivity_df is None:
            raise HTTPException(
                status_code=404,
                detail="sensitivity CSV not present; run scripts/run_sensitivity.py",
            )
        spec = next((t for t in TARGETS if t.name == target), None)
        if spec is None:
            raise HTTPException(status_code=404, detail=f"unknown target {target!r}")
        sub = state.sensitivity_df[state.sensitivity_df["target"] == target]
        if sub.empty:
            raise HTTPException(status_code=404, detail=f"no rows for {target!r}")
        manifest = state.sensitivity_manifest or {}
        return SensitivityResponse(
            target=target,
            censored=spec.censored,
            fixed_who_profile=str(manifest.get("fixed_who_profile", "custom")),
            sobol_n_base=int(manifest.get("sobol_n_base", 0)),
            indices=[
                SobolFeatureIndex(
                    feature=str(r.feature),
                    S1=float(r.S1),
                    S1_conf=float(r.S1_conf),
                    ST=float(r.ST),
                    ST_conf=float(r.ST_conf),
                )
                for r in sub.itertuples(index=False)
            ],
        )

    @app.post("/predict", response_model=PredictionResponse, tags=["inference"])
    async def predict(req: PredictionRequest, request: Request) -> PredictionResponse:
        state = _state(request)
        return _predict_one(state, req)

    @app.post("/sweep", response_model=SweepResponse, tags=["inference"])
    async def sweep(req: SweepRequest, request: Request) -> SweepResponse:
        state = _state(request)
        results = [_predict_one(state, r) for r in req.inputs]
        return SweepResponse(results=results)

    @app.post("/simulate-flight", response_model=FlightResponse, tags=["flight"])
    def simulate_flight(req: FlightRequest) -> FlightResponse:
        """Guided Extra 300L flight plus native axial CGEM physiology.

        Sync route runs in FastAPI's thread pool, keeping the event loop responsive.
        Invalid initial conditions reject; native CGEM failure remains inspectable.
        """
        from cgem_ext.flight.adapter import run_trace
        from cgem_ext.flight.simulator import simulate

        try:
            result = simulate(req)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        result.physiology = run_trace(
            [frame.t_s for frame in result.frames],
            [frame.gz for frame in result.frames], req.pilot, req.scenario,
        )
        return result

    @app.post("/simulate-python", response_model=PythonResponse, tags=["inference"])
    async def simulate_python(req: PythonRequest, request: Request) -> PythonResponse:
        """External-profile Python replay or an unvalidated research hypothesis."""
        async with request.app.state.cgem_run_semaphore:
            return await run_in_threadpool(run_python, req)

    @app.post("/run-cgem", response_model=CGEMRunResponse, tags=["inference"])
    async def run_cgem(req: RunCGEMRequest, request: Request) -> CGEMRunResponse:
        # Defer the import so the endpoint module loads cleanly even
        # without a Fortran binary present (e.g. in CI).
        from cgem_wrapper import PilotConfig, run_cgem_for_profile

        cfg_kwargs: dict = {
            "who_profile": req.pilot.who_profile,
            "dehydration_level": req.pilot.dehydration_level,
            "gsuit_max_psi": req.pilot.gsuit_max_psi,
            "gsuit_coverage_fraction": req.pilot.gsuit_coverage_fraction,
            "agsm_effectiveness": req.pilot.agsm_effectiveness,
            "pbg_max_mmhg": req.pilot.pbg_max_mmhg,
        }
        if req.pilot.who_profile is None:
            cfg_kwargs["g_tolerance_multiplier"] = req.pilot.g_tolerance_multiplier
        run_dir = None
        try:
            cfg = PilotConfig(**cfg_kwargs)
            async with request.app.state.cgem_run_semaphore:
                result, run_dir = await run_in_threadpool(
                    run_cgem_for_profile, req.maneuver, cfg
                )
        except subprocess.TimeoutExpired as exc:
            raise HTTPException(status_code=504, detail="cgem execution timed out") from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail="cgem execution failed") from exc

        try:
            # Build the protected v2.2.0 CGEMRun JSON shape.
            n = len(result.times_s) if result.times_s else 0

            def _ts(values: list[float] | None) -> list[float]:
                return [float(v) for v in (values or [0.0] * n)][:n] if n else []

            def _flag(values: list[int] | None) -> list[int]:
                return [int(v) for v in (values or [0] * n)][:n] if n else []

            data = CGEMRunData(
                **{  # type: ignore[arg-type]
                    "Time(s)": _ts(result.times_s),
                    "G": _ts(result.g_values),
                    "G_eff": _ts(result.geff_values),
                    "HLAP(mmHg)": _ts(result.hlap_values),
                    "F_con(dl/min)": _ts(result.f_con_values),
                    "F_vis(dl/min)": _ts(result.f_vis_values),
                    "F_bo(dl/min)": _ts(result.f_bo_values),
                    "c_bank(s)": _ts(result.c_bank_values),
                    "bo_bank(s)": _ts(result.bo_bank_values),
                    "Conscious": _flag(result.flags_n2),
                    "Greyout": _flag(result.flags_ne2),
                    "Blackout": _flag(result.flags_non2),
                }
            )
            # The simulator may stop between periodic rows. Report its actual
            # integration time, leaving the last observation at its native time.
            duration = result.duration_s
            if duration is None:
                duration = float(max(result.times_s)) if result.times_s else 0.0
            return CGEMRunResponse(
                maneuver=req.maneuver,
                pilot_profile=(
                    f"who_profile={req.pilot.who_profile}"
                    if req.pilot.who_profile is not None
                    else "custom"
                ),
                duration_s=duration,
                time_to_greyout_s=result.time_to_greyout_s,
                time_to_blackout_s=result.time_to_blackout_s,
                time_to_gloc_s=result.time_to_gloc_s,
                data=data,
            )
        finally:
            if run_dir is not None:
                shutil.rmtree(run_dir, ignore_errors=True)


# Module-level app for `uvicorn cgem_ext.api.main:app`
app = create_app()


__all__ = ["app", "create_app"]
