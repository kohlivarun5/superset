import { accessSync, chmodSync, constants } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { TerminalSessionRecord } from "@superset/shared/web-port-protocol";
import {
	type OpenTerminalInput,
	type TerminalClientMessage,
	type TerminalServerMessage,
	terminalClientMessageSchema,
} from "@superset/shared/web-port-protocol";
import * as pty from "node-pty";

const TERMINAL_BUFFER_LIMIT = 262_144;
const require = createRequire(import.meta.url);

type Peer = {
	send(data: string): void;
	close(code?: number, reason?: string): void;
	readyState: number;
};

interface TerminalSession {
	record: TerminalSessionRecord;
	proc: pty.IPty;
	clients: Set<Peer>;
	buffer: string;
	cols: number;
	rows: number;
}

function send(peer: Peer, message: TerminalServerMessage): void {
	if (peer.readyState !== 1) return;
	peer.send(JSON.stringify(message));
}

function parseCommand(command: string | undefined): {
	command: string;
	shell: string;
	args: string[];
} {
	const fallbackShell = process.env.SHELL || os.userInfo().shell || "/bin/zsh";
	if (!command || command.trim() === "" || command === "shell") {
		return { command: fallbackShell, shell: fallbackShell, args: [] };
	}
	const trimmed = command.trim();
	if (/^[a-zA-Z0-9_./-]+$/.test(trimmed)) {
		return { command: trimmed, shell: trimmed, args: [] };
	}
	return { command: trimmed, shell: fallbackShell, args: ["-lc", trimmed] };
}

function ensureNodePtySpawnHelperExecutable(): void {
	if (process.platform !== "darwin") return;
	const nodePtyEntry = require.resolve("node-pty");
	const packageRoot = path.resolve(nodePtyEntry, "../..");
	const helperPath = path.join(
		packageRoot,
		"prebuilds",
		`${process.platform}-${process.arch}`,
		"spawn-helper",
	);
	try {
		accessSync(helperPath, constants.X_OK);
	} catch {
		chmodSync(helperPath, 0o755);
	}
}

export class TerminalManager {
	private readonly sessions = new Map<string, TerminalSession>();

	create(input: OpenTerminalInput): TerminalSessionRecord {
		const id = crypto.randomUUID();
		const now = new Date().toISOString();
		const cwd = path.resolve(input.cwd ?? process.cwd());
		const parsed = parseCommand(input.command);
		const env = {
			...process.env,
			TERM: "xterm-256color",
			COLORTERM: "truecolor",
		};
		ensureNodePtySpawnHelperExecutable();
		const proc = pty.spawn(parsed.shell, parsed.args, {
			name: "xterm-256color",
			cols: input.cols,
			rows: input.rows,
			cwd,
			env,
		});
		const record: TerminalSessionRecord = {
			id,
			workspaceId: input.workspaceId ?? null,
			command: parsed.command,
			cwd,
			status: "running",
			createdAt: now,
			lastSeenAt: now,
		};
		const session: TerminalSession = {
			record,
			proc,
			clients: new Set(),
			buffer: "",
			cols: input.cols,
			rows: input.rows,
		};
		proc.onData((data) => {
			session.buffer = `${session.buffer}${data}`.slice(-TERMINAL_BUFFER_LIMIT);
			for (const client of session.clients)
				send(client, { type: "data", data });
		});
		proc.onExit(({ exitCode, signal }) => {
			session.record = {
				...session.record,
				status: "exited",
				exitCode: exitCode ?? null,
				exitSignal: typeof signal === "number" ? signal : null,
			};
			for (const client of session.clients) {
				send(client, {
					type: "exit",
					code: exitCode ?? null,
					signal: typeof signal === "number" ? signal : null,
				});
			}
		});
		this.sessions.set(id, session);
		return session.record;
	}

	get(id: string): TerminalSessionRecord | null {
		return this.sessions.get(id)?.record ?? null;
	}

	list(): TerminalSessionRecord[] {
		return [...this.sessions.values()].map((session) => session.record);
	}

	attach(id: string, peer: Peer): boolean {
		const session = this.sessions.get(id);
		if (!session) return false;
		session.clients.add(peer);
		session.record = {
			...session.record,
			lastSeenAt: new Date().toISOString(),
		};
		send(peer, {
			type: "hello",
			sessionId: id,
			workspaceId: session.record.workspaceId,
			cols: session.cols,
			rows: session.rows,
			status: session.record.status,
		});
		if (session.buffer) send(peer, { type: "snapshot", data: session.buffer });
		if (session.record.status === "exited") {
			send(peer, {
				type: "exit",
				code: session.record.exitCode ?? null,
				signal: session.record.exitSignal ?? null,
			});
		}
		return true;
	}

	detach(id: string, peer: Peer): void {
		this.sessions.get(id)?.clients.delete(peer);
	}

	handleMessage(id: string, raw: unknown, peer: Peer): void {
		const session = this.sessions.get(id);
		if (!session) return;
		let parsed: TerminalClientMessage;
		try {
			parsed = terminalClientMessageSchema.parse(
				typeof raw === "string" ? JSON.parse(raw) : raw,
			);
		} catch (err) {
			send(peer, {
				type: "error",
				message: err instanceof Error ? err.message : String(err),
			});
			return;
		}
		if (parsed.type === "ping") {
			send(peer, { type: "pong" });
			return;
		}
		if (session.record.status !== "running") return;
		if (parsed.type === "input") {
			session.proc.write(parsed.data);
			return;
		}
		session.cols = parsed.cols;
		session.rows = parsed.rows;
		session.proc.resize(parsed.cols, parsed.rows);
	}
}
