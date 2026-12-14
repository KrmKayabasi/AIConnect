"""The reference must follow the implemented API even when the catalogue runs ahead."""

import json

from scripts import export_openapi


def test_reference_matches_method_and_path_and_escapes_markdown(tmp_path, monkeypatch):
    source = tmp_path / "openapi.json"
    monkeypatch.setattr(export_openapi, "_default_output_path", lambda: source)
    (tmp_path / "endpoints.md").write_text(
        "| DELETE | `/posts/{id}` | Author | example |\n"
        "| PUT | `/planned` | Administrator | example |\n",
        encoding="utf-8",
    )
    operations = {
        "get": {"tags": ["post"], "summary": "Read | preview", "security": [{"Bearer": []}]},
        "delete": {"tags": ["post"], "summary": "Delete a post"},
    }
    source.write_text(json.dumps({"paths": {"/api/v1/posts/{id}": operations}}), encoding="utf-8")
    target = tmp_path / "reference.md"
    export_openapi.export_markdown(source, target)
    result = target.read_text(encoding="utf-8")
    assert result.count("| Method |") == 1
    assert r"| GET | `/api/v1/posts/{id}` | Read \| preview | Member |" in result
    assert "| DELETE | `/api/v1/posts/{id}` | Delete a post | Author |" in result
    assert "/planned" not in result
