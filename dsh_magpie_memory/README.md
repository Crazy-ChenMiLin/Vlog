# dsh-magpie-memory

Project-aware **Magpie Memory** tools and automatic conversation memory extraction for DeepSeek Harness (DSH).

It gives DSH four native memory tools (`memory_context`, `memory_search`, `memory_save`, `memory_forget`) and can automatically extract durable project memories when a turn ends.

## Why this plugin exists

Magpie Memory's gateway sessions only know the agent and session id, not the workspace path. Its "Learn from conversations" therefore saves learned facts as `global`.

This plugin reads the local DSH session files, which do contain `cwd`, maps that workspace to a Magpie project (git remote, or a stable `dir:` key), and sends the project headers with every memory call. Every conversation is attributed to the right project automatically.

## Requirements

- DSH with host-plugin bundle support (tested with DSH `0.2.2-rc.5`).
- Magpie `0.1.6928` or newer, with Memory enabled on the gateway key and remote project headers supported.
- Node.js 22.15+ (DSH's Electron runtime also works).
- A Magpie gateway key that has Memory permission.

## Install

From npm, add the plugin in DSH with the package target `dsh-magpie-memory` (the same target works with `plugin_manager` `action: install_bundle`). A local checkout works too: use this directory's absolute path as the install target.

## Configure

Defaults:

- Magpie Memory endpoint: `https://api.chenmilin.xyz/mcp/magpie/memory`
- Model for automatic extraction: `auto/deepseek-v4.1-flash`
- Credential: DSH credential ref `MAGPIE_API_KEY`, falling back to `CHENMILIN_API_KEY`, then `MAGPIE_GATEWAY_KEY`.

Put your gateway key in DSH credentials:

```yaml
# ~/.dsh/.credentials.yaml (refs)
refs:
  MAGPIE_API_KEY: sk-...
```

Environment overrides (set before starting DSH):

| Variable | Meaning |
| --- | --- |
| `MAGPIE_GATEWAY_KEY` | Gateway key directly; takes priority over credential refs. |
| `MAGPIE_MEMORY_CREDENTIAL_REF` | Use a different DSH credential ref name. |
| `MAGPIE_MEMORY_ENDPOINT` | Full Memory MCP endpoint. |
| `MAGPIE_MEMORY_API_BASE` | API base used for extraction (`/v1/chat/completions`). Defaults to the endpoint origin. |
| `MAGPIE_MEMORY_MODEL` | Extraction model, default `auto/deepseek-v4.1-flash`. |
| `MAGPIE_MEMORY_AUTO_EXTRACT` | Set `0` to disable automatic extraction; the four tools stay available. |
| `MAGPIE_MEMORY_STATE_DIR` | Local state/log directory; default `$DSH_HOME/magpie-memory`. |

If you run your own Magpie, set `MAGPIE_MEMORY_ENDPOINT` (and `MAGPIE_MEMORY_API_BASE` when the API is under a subpath).

### Plugin config row

The bundle patch is intentionally tiny. If you install this package into a custom bundle, you can also pass plugin config:

```yaml
- insert:
    - id: magpie-memory-dsh
      name: dsh-magpie-memory
      config:
        endpoint: https://api.chenmilin.xyz/mcp/magpie/memory
        apiBase: https://api.chenmilin.xyz
        credentialRef: MAGPIE_API_KEY
        model: auto/deepseek-v4.1-flash
        autoExtract: true
```

## What happens

### Memory tools

At the start of a task, agents call `memory_context` / `memory_search`. When the user states a lasting preference, rule, fact or decision, the agent can call `memory_save`. The plugin resolves the current workspace from DSH and sends:

- `X-Magpie-Memory-Project-Key`
- `X-Magpie-Memory-Project-Name`
- `X-Magpie-Memory-Project-Root`

Git workspaces use the remote (`github.com/owner/repo`); folders without a remote use `dir:<path>`. Magpie's remote gateway key rewrites `dir:` keys to its own stable form, so memories saved through this plugin stay consistent with the same gateway key.

### Automatic extraction

When DSH emits `turn/end`, the plugin waits 2 seconds and runs the packaged extractor once for newly completed turns:

- Reads local DSH session files; the session header has `cwd`.
- Sends only the user message and final assistant response to the configured Magpie model with a strict extraction prompt.
- Saves only durable, self-contained memories; skips task progress, secrets, generic user profiles, tool output, and short "continue" replies.
- Stores the memory directly as active under the project scope.
- Keeps a local cursor so each turn is processed once.

The first run creates a baseline for existing sessions, so old conversations are not replayed in bulk. Delete `$DSH_HOME/magpie-memory/extractor.json` to rebuild the baseline; `--reprocess` exists for manual backfill.

### Privacy

The extractor runs locally. It reads local session files and sends the selected turn text to the configured Magpie gateway model to extract memories. It does not upload full transcripts to Magpie Memory; only the extracted memories are stored there.

## Development

```bash
cd dsh_magpie_memory
npm run smoke
npm pack --dry-run
```

Tested with DSH desktop `0.2.2-rc.5` and Magpie `0.1.6928`.
