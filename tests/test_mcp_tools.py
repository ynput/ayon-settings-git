"""The MCP tool manifest served to the ayon-mcp addon."""

from __future__ import annotations

import sys

import httpx
import pytest
from conftest import REPO_ROOT
from mcp_tools import NAMESPACE, TOOLS, mcp_tools_manifest

from worker.api import create_app

PREFIX = "/api/addons/settings_git/{version}"


def test_manifest_shape() -> None:
    manifest = mcp_tools_manifest()
    assert manifest["namespace"] == NAMESPACE
    names = [tool["name"] for tool in manifest["tools"]]
    assert len(names) == len(set(names))
    for tool in TOOLS:
        assert tool["endpoint"]["method"] == "GET"
        assert tool["endpoint"]["path"].startswith(f"{PREFIX}/")
        assert tool["sideEffect"] == "read_only"
        required = tool["parameters"]["required"]
        assert set(required) <= set(tool["parameters"]["properties"])


def test_endpoints_exist_in_service() -> None:
    routes = {route.path for route in create_app("unused").routes}
    for tool in TOOLS:
        path = tool["endpoint"]["path"].removeprefix(PREFIX)
        assert path in routes, tool["name"]


@pytest.mark.asyncio
async def test_tools_answer_with_their_parameters(bundle_repo) -> None:
    """Call each endpoint the way ayon-mcp does: arguments as query."""
    app = create_app(bundle_repo.path)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://service"
    ) as http:
        tools = {tool["name"]: tool for tool in TOOLS}

        def path(name: str) -> str:
            return tools[name]["endpoint"]["path"].removeprefix(PREFIX)

        query = {"addon_name": "core", "addon_version": "1.0.0"}
        history = (
            await http.get(path("get_settings_history"), params=query)
        ).json()
        assert history

        revision = history[0]["revision"]
        content = await http.get(
            path("get_settings_at_revision"),
            params={**query, "revision": revision},
        )
        assert content.status_code == 200
        assert "yaml" in content.json()


def test_manifest_accepted_by_ayon_mcp() -> None:
    mcp_service = REPO_ROOT.parent / "ayon-mcp" / "services" / "mcp"
    if not mcp_service.exists():
        pytest.skip("ayon-mcp is not checked out next to this repo")
    sys.path.insert(0, str(mcp_service))
    try:
        discovery = pytest.importorskip("ayon_mcp.addon_discovery")
    finally:
        sys.path.remove(str(mcp_service))
    parsed = discovery.parse_addon_tools(
        mcp_tools_manifest(), "settings_git", "1.2.3"
    )
    assert [tool.name for tool in parsed] == [tool["name"] for tool in TOOLS]
    for tool in parsed:
        assert tool.side_effect.value == "read_only"
        assert tool.endpoint.path.startswith(
            "/api/addons/settings_git/1.2.3/"
        )
