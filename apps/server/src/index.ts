import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import {
	adoptWorkspaceSchema,
	createWorkspaceSchema,
	openTerminalSchema,
	type WorkspaceRecord,
} from "@superset/shared/web-port-protocol";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { z } from "zod";
import {
	changedFiles,
	createWorktree,
	currentBranch,
	defaultBranch,
	fileTree,
	git,
	gitDiff,
	gitStatus,
	readWorkspaceFile,
	removeWorktree,
	resolveGitRoot,
	safeBranchName,
	worktreePathFor,
	writeWorkspaceFile,
} from "./git";
import { WorkspaceStore } from "./store";
import { TerminalManager } from "./terminals";

const sourceDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(sourceDir, "../../..");
const dataDir =
	process.env.SUPERSET_WEB_DATA_DIR ?? resolve(repoRoot, ".superset/web-port");
const bindHost = process.env.BIND_HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? process.env.SERVER_PORT ?? 3001);
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:3000";

const store = new WorkspaceStore(resolve(dataDir, "workspaces.json"));
const terminals = new TerminalManager();

type AppContext = {
	Variables: {
		requestId: string;
	};
};

const app = new Hono<AppContext>();
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

app.use("*", logger());
app.use(
	"*",
	cors({
		origin: (origin) => origin || webOrigin,
		credentials: false,
	}),
);

app.use("*", async (c, next) => {
	c.set("requestId", crypto.randomUUID());
	await next();
});

app.onError((err, c) => {
	console.error("[server]", c.get("requestId"), err);
	return c.json(
		{ error: err instanceof Error ? err.message : String(err) },
		500,
	);
});

function notFound(message: string) {
	return { error: message };
}

async function requireWorkspace(id: string): Promise<WorkspaceRecord> {
	const workspace = await store.get(id);
	if (!workspace || workspace.status === "deleted") {
		throw new Error(`Workspace not found: ${id}`);
	}
	return workspace;
}

app.get("/health", (c) =>
	c.json({
		ok: true,
		authMode: process.env.AUTH_MODE ?? "none",
		bindHost,
		dataDir,
	}),
);

app.get("/api/workspaces", async (c) => c.json(await store.list()));

app.post("/api/workspaces", async (c) => {
	const input = createWorkspaceSchema.parse(await c.req.json());
	const repoPath = await resolveGitRoot(input.repoPath);
	const branch = safeBranchName(
		input.branch ?? input.name ?? `web-${new Date().toISOString()}`,
	);
	const baseBranch = input.baseBranch ?? (await defaultBranch(repoPath));
	const worktreePath = worktreePathFor(repoPath, branch);
	await createWorktree({ repoPath, worktreePath, branch, baseBranch });
	const record: WorkspaceRecord = {
		id: crypto.randomUUID(),
		name: input.name ?? branch,
		repoPath,
		worktreePath,
		branch,
		baseBranch,
		agentCommand: input.agentCommand,
		createdAt: new Date().toISOString(),
		status: "active",
	};
	await store.upsert(record);
	return c.json(record, 201);
});

app.post("/api/workspaces/adopt", async (c) => {
	const input = adoptWorkspaceSchema.parse(await c.req.json());
	const worktreePath = await resolveGitRoot(input.repoPath);
	const branch = await currentBranch(worktreePath);
	const baseBranch = await defaultBranch(worktreePath);
	const record: WorkspaceRecord = {
		id: crypto.randomUUID(),
		name: input.name ?? `${worktreePath.split("/").at(-1) ?? "repo"}:${branch}`,
		repoPath: worktreePath,
		worktreePath,
		branch,
		baseBranch,
		agentCommand: input.agentCommand,
		createdAt: new Date().toISOString(),
		status: "active",
	};
	await store.upsert(record);
	return c.json(record, 201);
});

app.delete("/api/workspaces/:id", async (c) => {
	const workspace = await store.markDeleted(c.req.param("id"));
	if (!workspace) return c.json(notFound("Workspace not found"), 404);
	await removeWorktree(workspace.worktreePath).catch((err) => {
		console.warn(
			"[server] failed to remove worktree",
			workspace.worktreePath,
			err,
		);
	});
	return c.json({ ok: true });
});

app.get("/api/workspaces/:id/git/status", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	return c.json(await gitStatus(workspace.id, workspace.worktreePath));
});

app.get("/api/workspaces/:id/git/diff", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	return c.text(await gitDiff(workspace.worktreePath));
});

app.get("/api/workspaces/:id/git/changed-files", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	return c.json({ files: await changedFiles(workspace.worktreePath) });
});

app.post("/api/workspaces/:id/git/checkout", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	const input = z
		.object({ branch: z.string().min(1) })
		.parse(await c.req.json());
	await git(workspace.worktreePath, ["checkout", input.branch]);
	return c.json({ ok: true });
});

app.post("/api/workspaces/:id/git/commit", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	const input = z
		.object({ message: z.string().min(1) })
		.parse(await c.req.json());
	await git(workspace.worktreePath, ["add", "-A"]);
	await git(workspace.worktreePath, ["commit", "-m", input.message]);
	return c.json({ ok: true });
});

app.get("/api/workspaces/:id/files/tree", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	return c.json(
		await fileTree(workspace.worktreePath, c.req.query("path") ?? "."),
	);
});

app.get("/api/workspaces/:id/files/read", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	const filePath = c.req.query("path");
	if (!filePath) return c.json({ error: "Missing path" }, 400);
	return c.text(await readWorkspaceFile(workspace.worktreePath, filePath));
});

app.put("/api/workspaces/:id/files/write", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	const input = z
		.object({ path: z.string().min(1), content: z.string() })
		.parse(await c.req.json());
	await writeWorkspaceFile(workspace.worktreePath, input.path, input.content);
	return c.json({ ok: true });
});

app.get("/api/terminals", (c) => c.json(terminals.list()));

app.post("/api/terminals", async (c) => {
	const input = openTerminalSchema.parse(await c.req.json());
	const workspace = input.workspaceId
		? await requireWorkspace(input.workspaceId)
		: null;
	const record = terminals.create({
		...input,
		cwd: input.cwd ?? workspace?.worktreePath ?? repoRoot,
	});
	return c.json({
		sessionId: record.id,
		wsUrl: `ws://${bindHost}:${port}/ws/terminals/${record.id}`,
		record,
	});
});

app.post("/api/workspaces/:id/open-terminal", async (c) => {
	const workspace = await requireWorkspace(c.req.param("id"));
	const body = await c.req.json().catch(() => ({}));
	const input = openTerminalSchema.parse({
		...body,
		workspaceId: workspace.id,
		cwd: workspace.worktreePath,
	});
	const record = terminals.create(input);
	return c.json({
		sessionId: record.id,
		wsUrl: `ws://${bindHost}:${port}/ws/terminals/${record.id}`,
		record,
	});
});

app.get(
	"/ws/terminals/:sessionId",
	upgradeWebSocket((c) => {
		const sessionId = c.req.param("sessionId") ?? "";
		return {
			onOpen: (_event, ws) => {
				const attached = terminals.attach(sessionId, ws.raw as never);
				if (!attached) ws.close(1008, "Terminal session not found");
			},
			onMessage: (event, ws) => {
				terminals.handleMessage(sessionId, event.data, ws.raw as never);
			},
			onClose: (_event, ws) => {
				terminals.detach(sessionId, ws.raw as never);
			},
		};
	}),
);

const server = serve({
	fetch: app.fetch,
	hostname: bindHost,
	port,
});

injectWebSocket(server);

console.log(`[server] listening on http://${bindHost}:${port}`);
console.log(`[server] data dir ${dataDir}`);
