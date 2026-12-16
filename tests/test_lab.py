"""Static lab hosting must leave the ordinary API contract alone."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cgem_ext.api.lab import create_lab
from cgem_ext.api.main import create_app


def test_lab_is_optional(tmp_path: Path) -> None:
    with pytest.raises(RuntimeError, match="build:embedded"):
        create_lab(tmp_path)
    (tmp_path / "index.html").write_text("<title>CGEM</title>", encoding="utf-8")
    app = create_lab(tmp_path)
    # No lifespan needed for static files. Avoid fitting the ML models here.
    client = TestClient(app)
    assert client.get("/lab/info").json()["interface"] == "cgem-lab-v1"
    assert client.get("/lab/info").json()["cockpit"] == "n251ec-6dof-v1"
    assert client.get("/lab/").text == "<title>CGEM</title>"
    assert client.get("/lab/missing.glb").status_code == 404
    assert app.openapi() == create_app().openapi()
