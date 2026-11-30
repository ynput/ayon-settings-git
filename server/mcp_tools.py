"""MCP tool manifest for the `ayon-mcp` addon.

`ayon-mcp` discovers addon tools by calling
`GET /api/addons/<name>/<version>/mcp/tools` and registers each entry as
`<namespace>_<name>` in its tool catalog. Calls go to the endpoint given
in each tool with the caller's credentials, so the endpoints' own
manager-only check applies. `{version}` in a path is replaced by
`ayon-mcp` with this addon's version.

Kept free of `ayon_server` imports so tests can load it directly.
"""

from typing import Any

NAMESPACE = "settings_git"

_SETTINGS_FILE_PROPERTIES: dict[str, Any] = {
    "addon_name": {
        "type": "string",
        "description": 'Addon name, e.g. "core" or "maya".',
    },
    "addon_version": {
        "type": "string",
        "description": 'Addon version, e.g. "1.2.3".',
    },
    "variant": {
        "type": "string",
        "description": (
            'Settings variant: "production", "staging", or a dev '
            "bundle's name. Defaults to production."
        ),
    },
    "project_name": {
        "type": "string",
        "description": (
            "Project name for project overrides. Omit for studio settings."
        ),
    },
}

_REPO_NOTE = (
    "Reads the git mirror of AYON settings kept by the Settings Git addon "
    "(every settings change and bundle change is a commit). Manager only."
)

TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_settings_history",
        "description": (
            "List the git commits that changed one addon's settings file, "
            "newest first. Each entry has revision (commit sha), "
            "authored_at, author (the AYON user who made the change) and "
            "message. Use a revision with get_settings_at_revision to see "
            "the settings as they were. Studio settings unless "
            f"project_name is given. {_REPO_NOTE}"
        ),
        "parameters": {
            "type": "object",
            "properties": _SETTINGS_FILE_PROPERTIES,
            "required": ["addon_name", "addon_version"],
        },
        "endpoint": {
            "method": "GET",
            "path": "/api/addons/settings_git/{version}/history",
        },
        "sideEffect": "read_only",
    },
    {
        "name": "get_settings_at_revision",
        "description": (
            "Return one mirrored file as YAML at a given revision: either "
            "an addon's settings (addon_name + addon_version, optional "
            "variant and project_name) or a bundle definition "
            "(bundle_name). Settings files hold overrides as stored, not "
            "resolved settings. To see what a commit changed, also fetch "
            "the previous revision from the history and compare. "
            f"{_REPO_NOTE}"
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "revision": {
                    "type": "string",
                    "description": (
                        "Full or abbreviated commit sha from "
                        "get_settings_history or get_bundle_history."
                    ),
                },
                "bundle_name": {
                    "type": "string",
                    "description": (
                        "Bundle name, to read the bundle definition "
                        "instead of addon settings."
                    ),
                },
                **_SETTINGS_FILE_PROPERTIES,
            },
            "required": ["revision"],
        },
        "endpoint": {
            "method": "GET",
            "path": "/api/addons/settings_git/{version}/diff",
        },
        "sideEffect": "read_only",
    },
    {
        "name": "get_bundle_history",
        "description": (
            "List the merged git history of a bundle: changes to the "
            "bundle definition (addon pins) and to the settings of every "
            "addon version the bundle currently pins, for the bundle's "
            "variant. Returns the variant, the pinned addons and entries "
            "(revision, authored_at, author, message, changed: which "
            'addons the commit touched; addon_name "__bundle__" means '
            "the bundle definition). Studio settings unless project_name "
            f"is given. {_REPO_NOTE}"
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "bundle_name": {
                    "type": "string",
                    "description": "Bundle name.",
                },
                "project_name": _SETTINGS_FILE_PROPERTIES["project_name"],
            },
            "required": ["bundle_name"],
        },
        "endpoint": {
            "method": "GET",
            "path": "/api/addons/settings_git/{version}/bundle_history",
        },
        "sideEffect": "read_only",
    },
]


def mcp_tools_manifest() -> dict[str, Any]:
    """Return the manifest served at `/mcp/tools`.

    Returns:
        The `ayon-mcp` addon tool manifest.

    """
    return {"namespace": NAMESPACE, "tools": TOOLS}
