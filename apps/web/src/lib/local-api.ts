"use client";

import {
	type AdoptWorkspaceInput,
	type CreateWorkspaceInput,
	DEFAULT_WEB_PORT_SERVER_URL,
	type GitStatusResponse,
	type OpenTerminalResponse,
	type TerminalSessionRecord,
	type WorkspaceRecord,
} from "@superset/shared/web-port-protocol";

export function getLocalServerUrl(): string {
	const configured = process.env.NEXT_PUBLIC_SUPERSET_SERVER_URL;
	return (configured || DEFAULT_WEB_PORT_SERVER_URL).replace(/\/$/, "");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
	const response = await fetch(`${getLocalServerUrl()}${path}`, {
		...init,
		headers: {
			"Content-Type": "application/json",
			...init?.headers,
		},
	});
	if (!response.ok) {
		const text = await response.text();
		throw new Error(text || `${response.status} ${response.statusText}`);
	}
	return response.json() as Promise<T>;
}

export const localApi = {
	workspaces: {
		list: () => request<WorkspaceRecord[]>("/api/workspaces"),
		create: (body: CreateWorkspaceInput) =>
			request<WorkspaceRecord>("/api/workspaces", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		adopt: (body: AdoptWorkspaceInput) =>
			request<WorkspaceRecord>("/api/workspaces/adopt", {
				method: "POST",
				body: JSON.stringify(body),
			}),
		status: (workspaceId: string) =>
			request<GitStatusResponse>(`/api/workspaces/${workspaceId}/git/status`),
		openTerminal: (
			workspaceId: string,
			body: { command?: string; cols?: number; rows?: number } = {},
		) =>
			request<OpenTerminalResponse>(
				`/api/workspaces/${workspaceId}/open-terminal`,
				{
					method: "POST",
					body: JSON.stringify(body),
				},
			),
	},
	terminals: {
		list: () => request<TerminalSessionRecord[]>("/api/terminals"),
		open: (body: {
			command?: string;
			cwd?: string;
			cols?: number;
			rows?: number;
		}) =>
			request<OpenTerminalResponse>("/api/terminals", {
				method: "POST",
				body: JSON.stringify(body),
			}),
	},
};
