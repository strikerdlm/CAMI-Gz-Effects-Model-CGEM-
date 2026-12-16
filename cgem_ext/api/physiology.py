"""Bounded catalog simulations. Experimental mechanisms are always explicit."""

from __future__ import annotations

from typing import Literal

import numpy as np
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

from cgem_ext.physiology import Research, simulate_profile
from cgem_wrapper import PilotConfig

from .schemas import CGEMRunData, CGEMRunResponse, PilotConfigRequest


class PythonRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    maneuver: str
    pilot: PilotConfigRequest = Field(default_factory=PilotConfigRequest)
    mode: Literal["reference", "cumulative", "capped", "recovering"] = "reference"
    recovery_tau_s: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    resistance_tau_s: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    signed_hydrostatics: bool = False

    @model_validator(mode="after")
    def check_hypothesis(self) -> PythonRequest:
        if (self.mode == "recovering") != (self.recovery_tau_s is not None):
            raise ValueError("Only recovering mode requires a recovery time constant")
        if self.mode == "reference" and (
            self.resistance_tau_s is not None or self.signed_hydrostatics
        ):
            raise ValueError("Research options cannot change the reference engine")
        return self


class PythonResponse(CGEMRunResponse):
    engine: str
    inputs: PythonRequest
    research_only: Literal[True] = True
    min_reserve_1ms_s: float


def run_python(req: PythonRequest) -> PythonResponse:
    cfg = PilotConfig(**req.pilot.model_dump(exclude={"countermeasures_label"}))
    options = None
    if req.mode != "reference":
        options = Research(
            delay=req.mode,
            recovery_tau_s=req.recovery_tau_s,
            resistance_tau_s=req.resistance_tau_s,
            signed_hydrostatics=req.signed_hydrostatics,
        )
    try:
        result = simulate_profile(req.maneuver, cfg, research=options)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Unknown maneuver") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    # Integration is at 1 kHz. Keep the first and last steps and every
    # transition in addition to the regular 50 Hz display series.
    n = len(result.g)
    idx = np.unique([0, n - 1, *range(19, n, 20), *(t.time_ms - 1 for t in result.transitions)])
    counters = result.counters[idx]
    flags = np.where(counters == 0, 0, 2 - counters % 2)
    return PythonResponse(
        maneuver=req.maneuver,
        pilot_profile=f"who_profile={cfg.who_profile}",
        duration_s=n / 1000,
        engine=result.version,
        inputs=req,
        min_reserve_1ms_s=float(result.reserve[:, 0].min()),
        time_to_greyout_s=result.first_loss_s("greyout"),
        time_to_blackout_s=result.first_loss_s("blackout"),
        time_to_gloc_s=result.first_loss_s("gloc"),
        data=CGEMRunData.model_validate(
            {
                "Time_s": ((idx + 1) / 1000).tolist(),
                "G": result.g[idx].tolist(),
                "G_eff": np.abs(result.g[idx]).tolist(),
                "HLAP_mmHg": result.hlap[idx].tolist(),
                "F_con_dl_per_min": result.flow[idx, 0].tolist(),
                "F_vis_dl_per_min": result.flow[idx, 1].tolist(),
                "F_bo_dl_per_min": result.flow[idx, 2].tolist(),
                "c_bank_s": result.reserve[idx, 0].tolist(),
                "bo_bank_s": result.reserve[idx, 2].tolist(),
                "Conscious": flags[:, 0].tolist(),
                "Greyout": flags[:, 1].tolist(),
                "Blackout": flags[:, 2].tolist(),
            }
        ),
    )
