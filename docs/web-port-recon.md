# Superset Web Port Recon

This branch introduces the first localhost-only browser port boundary. It keeps
the existing Electron app untouched and adds a parallel web/server path that can
grow toward parity.

| Current module | Purpose | Web replacement |
| --- | --- | --- |
| `apps/desktop/src/main` | Electron main process and native OS access | `apps/server` localhost backend |
| `apps/desktop/src/preload` and `trpc-electron` bridge | Renderer to native communication | REST routes under `/api/*` and WebSocket routes under `/ws/*` |
| `apps/desktop/src/renderer` | Desktop UI | `apps/web/src/app/local` browser UI shell, with reusable xterm/browser patterns from existing web remote-control code |
| `apps/desktop/src/main/terminal-host` | Desktop PTY host | `apps/server/src/terminals.ts` using `node-pty` behind WebSocket |
| `packages/pty-daemon` | Persistent PTY daemon foundation | Reuse target for the next pass; MVP keeps PTYs in server memory |
| `packages/host-service/src/trpc/router/workspace*` | Workspace/worktree orchestration | `apps/server/src/git.ts` REST-backed worktree create/adopt/list/status |
| `packages/host-service/src/trpc/router/filesystem` | File access guarded by workspace roots | `apps/server/src/git.ts` file tree/read/write with root path guards |
| `packages/shared` | Cross-process protocol constants/types | `@superset/shared/web-port-protocol` |

## MVP Boundary

- Browser UI: `http://localhost:3000/local`
- Server: `http://127.0.0.1:3001`
- Terminal WebSocket: `ws://127.0.0.1:3001/ws/terminals/:sessionId`
- Auth: `AUTH_MODE=none`
- Bind host: defaults to `127.0.0.1`

## Implemented API Surface

- `GET /api/workspaces`
- `POST /api/workspaces`
- `POST /api/workspaces/adopt`
- `DELETE /api/workspaces/:id`
- `POST /api/workspaces/:id/open-terminal`
- `GET /api/workspaces/:id/git/status`
- `GET /api/workspaces/:id/git/diff`
- `GET /api/workspaces/:id/git/changed-files`
- `POST /api/workspaces/:id/git/commit`
- `POST /api/workspaces/:id/git/checkout`
- `GET /api/workspaces/:id/files/tree?path=`
- `GET /api/workspaces/:id/files/read?path=`
- `PUT /api/workspaces/:id/files/write`
- `POST /api/terminals`
- `GET /api/terminals`

## Next Parity Work

The next pass should route this server through the existing host-service and
pty-daemon machinery instead of duplicating logic. The useful existing anchors
are:

- terminal lifecycle: `packages/host-service/src/terminal/*`
- daemon protocol: `packages/pty-daemon/src/protocol/*`
- workspace creation: `packages/host-service/src/trpc/router/workspace-creation/*`
- git status and diff surfaces: `packages/host-service/src/trpc/router/git/*`
