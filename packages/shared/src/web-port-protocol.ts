import { z } from "zod";

export const DEFAULT_WEB_PORT_SERVER_URL = "http://127.0.0.1:3001";
export const DEFAULT_WEB_PORT_WEB_URL = "http://localhost:3000";

export const terminalClientMessageSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("input"),
		data: z.string(),
	}),
	z.object({
		type: z.literal("resize"),
		cols: z.number().int().min(2).max(500),
		rows: z.number().int().min(2).max(200),
	}),
	z.object({
		type: z.literal("ping"),
	}),
]);

export type TerminalClientMessage = z.infer<typeof terminalClientMessageSchema>;

export type TerminalServerMessage =
	| {
			type: "hello";
			sessionId: string;
			workspaceId: string | null;
			cols: number;
			rows: number;
			status: TerminalSessionStatus;
	  }
	| {
			type: "snapshot";
			data: string;
	  }
	| {
			type: "data";
			data: string;
	  }
	| {
			type: "exit";
			code: number | null;
			signal: number | null;
	  }
	| {
			type: "error";
			message: string;
	  }
	| {
			type: "pong";
	  };

export const terminalSessionStatuses = ["running", "exited", "error"] as const;
export type TerminalSessionStatus = (typeof terminalSessionStatuses)[number];

export interface TerminalSessionRecord {
	id: string;
	workspaceId: string | null;
	command: string;
	cwd: string;
	status: TerminalSessionStatus;
	createdAt: string;
	lastSeenAt: string;
	exitCode?: number | null;
	exitSignal?: number | null;
}

export interface WorkspaceRecord {
	id: string;
	name: string;
	repoPath: string;
	worktreePath: string;
	branch: string;
	baseBranch: string;
	agentCommand?: string;
	createdAt: string;
	status: "active" | "deleted";
}

export interface GitStatusFile {
	path: string;
	index: string;
	workingTree: string;
	raw: string;
}

export interface GitStatusResponse {
	workspaceId: string;
	branch: string | null;
	upstream: string | null;
	ahead: number;
	behind: number;
	isClean: boolean;
	files: GitStatusFile[];
	raw: string;
}

export const createWorkspaceSchema = z.object({
	name: z.string().min(1).optional(),
	repoPath: z.string().min(1),
	branch: z.string().min(1).optional(),
	baseBranch: z.string().min(1).optional(),
	agentCommand: z.string().min(1).optional(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const adoptWorkspaceSchema = z.object({
	name: z.string().min(1).optional(),
	repoPath: z.string().min(1),
	agentCommand: z.string().min(1).optional(),
});

export type AdoptWorkspaceInput = z.infer<typeof adoptWorkspaceSchema>;

export const openTerminalSchema = z.object({
	workspaceId: z.string().min(1).optional(),
	cwd: z.string().min(1).optional(),
	command: z.string().min(1).optional(),
	cols: z.number().int().min(2).max(500).default(120),
	rows: z.number().int().min(2).max(200).default(32),
});

export type OpenTerminalInput = z.infer<typeof openTerminalSchema>;

export interface OpenTerminalResponse {
	sessionId: string;
	wsUrl: string;
	record: TerminalSessionRecord;
}

export interface FileTreeEntry {
	name: string;
	path: string;
	type: "file" | "directory";
	size?: number;
	updatedAt?: string;
}

export interface ApiErrorBody {
	error: string;
}
