# @internal/plugin-kruzer-backend

The **platform MCP** of Kruzer (kruzer-platform plan §8): intent tools registered as Backstage actions and exposed by `@backstage/plugin-mcp-actions-backend` at `/api/mcp-actions/v1` (Streamable HTTP).

| Tool                | What it does                                                | Built on                                                  |
| ------------------- | ----------------------------------------------------------- | --------------------------------------------------------- |
| `find_service`      | Search services: repo, owner, system, stack, links          | Catalog (full-text query)                                 |
| `get_service_docs`  | Docs (TechDocs URL, built or not) and dependencies          | Catalog relations, TechDocs                               |
| `get_deploy_status` | Sync, health, revision, images per environment              | Argo CD API (read-only token)                             |
| `list_templates`    | Templates and their parameters                              | Catalog, scaffolder parameter schema                      |
| `create_service`    | Create a service from a template; **dry run by default**    | Scaffolder `dryRun` / `scaffold`, the same task as the UI |
| `search_knowledge`  | Search ADRs, lessons and docs ("has this happened before?") | The platform repos' `docs/`, read every 10 min (phase 2)  |

Only these tools are exposed (`backend.actions.pluginSources: [kruzer]`), with their plain names (`mcpActions.namespacedToolNames: false`). MCP clients authenticate with one of three static tokens (`backend.auth.externalAccess`, kruzer-platform ADR 0011), each revocable alone:

| Token (subject)                     | Who uses it                                            | Tools           |
| ----------------------------------- | ------------------------------------------------------ | --------------- |
| `mcp-static` (`MCP_TOKEN`)          | Juank's local Claude Code (`make mcp-setup`)           | all             |
| `mcp-agents` (`MCP_AGENTS_TOKEN`)   | the agents' sandboxes                                  | all (see below) |
| `mcp-runtime` (`MCP_RUNTIME_TOKEN`) | the agent runtime, after an approved creation in Slack | all             |

There are two MCP servers (`mcpActions` in `app-config.yaml`):

| Server  | Path                         | Tools                                                                                            |
| ------- | ---------------------------- | ------------------------------------------------------------------------------------------------ |
| default | `/api/mcp-actions/v1`        | all                                                                                              |
| agents  | `/api/mcp-actions/v1/agents` | `find_service`, `get_service_docs`, `get_deploy_status`, `list_templates` and `search_knowledge` |

`agents` is an allowlist, applied to calls as well as to the listing: a new tool is not there until it is added (`src/mcpServers.test.ts` checks both servers with the real config).

The tokens do not limit which tools a caller can use, nor which server. Over MCP every static token reaches the `kruzer` actions as `plugin:mcp-actions`, and `create_service` calls the scaffolder as `kruzer`, so a token without `scaffolder` access can still create a service through the default server, or through the plugin's own actions API (`/api/kruzer/.backstage/actions/`), which no MCP filter covers. What keeps the sandboxes on `agents` is their network policy, in kruzer-platform (phase 2 plan D18, task T10a); until it allows only that path, `create_service` is not closed for them. Different tools for each agent come with the MCP gateway.

`create_service` refuses, for every caller and dry run included, the template's hidden parameters (`org`, `approver`: the template's constants) and any value with a line break or control character (values are written into the new repo's YAML files).

Per-user OAuth comes with Keycloak (phase 4).
