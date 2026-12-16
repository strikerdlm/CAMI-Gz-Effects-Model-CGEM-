"""Optional local host for the embedded flight lab. The default API stays headless."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from cgem_ext.api.main import create_app


def create_lab(directory: Path | None = None) -> FastAPI:
    """Run with uvicorn cgem_ext.api.lab:create_lab --factory after build:embedded."""
    assets = directory or Path(__file__).resolve().parents[2] / "frontend" / "dist-embedded"
    if not (assets / "index.html").is_file():
        raise RuntimeError("Run npm run build:embedded in frontend/ before starting the lab.")
    app = create_app()

    @app.get("/lab/info", include_in_schema=False)
    def lab_info() -> dict[str, str]:
        return {"interface": "cgem-lab-v1", "api": app.version, "cockpit": "n251ec-6dof-v1"}

    app.mount("/lab", StaticFiles(directory=assets, html=True), name="lab")
    return app
