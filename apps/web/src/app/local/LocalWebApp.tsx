"use client";

import type {
	GitStatusResponse,
	OpenTerminalResponse,
	WorkspaceRecord,
} from "@superset/shared/web-port-protocol";
import { GitBranch, Play, RefreshCcw, TerminalSquare } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getLocalServerUrl, localApi } from "../../lib/local-api";
import { LocalTerminal } from "./components/LocalTerminal";

function statusLabel(status: GitStatusResponse | null): string {
	if (!status) return "No status loaded";
	if (status.isClean) return "Clean";
	return `${status.files.length} changed file${status.files.length === 1 ? "" : "s"}`;
}

export function LocalWebApp() {
	const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [status, setStatus] = useState<GitStatusResponse | null>(null);
	const [terminal, setTerminal] = useState<OpenTerminalResponse | null>(null);
	const [repoPath, setRepoPath] = useState("");
	const [branch, setBranch] = useState("");
	const [name, setName] = useState("");
	const [message, setMessage] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const selectedWorkspace = useMemo(
		() => workspaces.find((workspace) => workspace.id === selectedId) ?? null,
		[workspaces, selectedId],
	);

	const refreshWorkspaces = useCallback(async () => {
		const next = await localApi.workspaces.list();
		setWorkspaces(next);
		setSelectedId((current) => current ?? next[0]?.id ?? null);
	}, []);

	const refreshStatus = useCallback(
		async (workspaceId = selectedId) => {
			if (!workspaceId) return;
			setStatus(await localApi.workspaces.status(workspaceId));
		},
		[selectedId],
	);

	useEffect(() => {
		refreshWorkspaces().catch((err) =>
			setMessage(err instanceof Error ? err.message : String(err)),
		);
	}, [refreshWorkspaces]);

	useEffect(() => {
		setStatus(null);
		refreshStatus().catch((err) =>
			setMessage(err instanceof Error ? err.message : String(err)),
		);
	}, [refreshStatus]);

	const createWorkspace = async () => {
		setBusy(true);
		setMessage(null);
		try {
			const created = await localApi.workspaces.create({
				repoPath,
				branch: branch || undefined,
				name: name || undefined,
			});
			await refreshWorkspaces();
			setSelectedId(created.id);
			setRepoPath("");
			setBranch("");
			setName("");
		} catch (err) {
			setMessage(err instanceof Error ? err.message : String(err));
		} finally {
			setBusy(false);
		}
	};

	const adoptWorkspace = async () => {
		setBusy(true);
		setMessage(null);
		try {
			const adopted = await localApi.workspaces.adopt({
				repoPath,
				name: name || undefined,
			});
			await refreshWorkspaces();
			setSelectedId(adopted.id);
			setRepoPath("");
			setName("");
		} catch (err) {
			setMessage(err instanceof Error ? err.message : String(err));
		} finally {
			setBusy(false);
		}
	};

	const openTerminal = async (command?: string) => {
		setMessage(null);
		try {
			const opened = selectedWorkspace
				? await localApi.workspaces.openTerminal(selectedWorkspace.id, {
						command,
						cols: 120,
						rows: 32,
					})
				: await localApi.terminals.open({ command, cols: 120, rows: 32 });
			setTerminal(opened);
		} catch (err) {
			setMessage(err instanceof Error ? err.message : String(err));
		}
	};

	return (
		<main className="flex h-screen min-h-0 bg-neutral-950 text-neutral-100">
			<aside className="flex w-[360px] flex-col border-neutral-800 border-r bg-neutral-950">
				<div className="border-neutral-800 border-b p-4">
					<div className="flex items-center gap-2 font-medium">
						<TerminalSquare className="h-4 w-4 text-orange-300" />
						Superset Local Web
					</div>
					<div className="mt-1 truncate text-neutral-500 text-xs">
						{getLocalServerUrl()}
					</div>
				</div>

				<div className="space-y-3 border-neutral-800 border-b p-4">
					<input
						value={repoPath}
						onChange={(event) => setRepoPath(event.target.value)}
						placeholder="/path/to/repo"
						className="w-full border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-orange-300"
					/>
					<div className="grid grid-cols-2 gap-2">
						<input
							value={name}
							onChange={(event) => setName(event.target.value)}
							placeholder="Workspace name"
							className="border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-orange-300"
						/>
						<input
							value={branch}
							onChange={(event) => setBranch(event.target.value)}
							placeholder="Branch"
							className="border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-orange-300"
						/>
					</div>
					<div className="grid grid-cols-2 gap-2">
						<button
							type="button"
							disabled={busy || !repoPath}
							onClick={() => void createWorkspace()}
							className="border border-orange-300 bg-orange-300 px-3 py-2 font-medium text-neutral-950 text-sm disabled:cursor-not-allowed disabled:opacity-40"
						>
							Create worktree
						</button>
						<button
							type="button"
							disabled={busy || !repoPath}
							onClick={() => void adoptWorkspace()}
							className="border border-neutral-700 px-3 py-2 font-medium text-sm disabled:cursor-not-allowed disabled:opacity-40"
						>
							Adopt repo
						</button>
					</div>
				</div>

				<div className="flex items-center justify-between px-4 pt-4 pb-2">
					<span className="font-medium text-sm">Workspaces</span>
					<button
						type="button"
						onClick={() => void refreshWorkspaces()}
						className="p-1 text-neutral-400 hover:text-neutral-100"
						aria-label="Refresh workspaces"
					>
						<RefreshCcw className="h-4 w-4" />
					</button>
				</div>
				<div className="min-h-0 flex-1 overflow-auto px-2 pb-4">
					{workspaces.map((workspace) => (
						<button
							type="button"
							key={workspace.id}
							onClick={() => setSelectedId(workspace.id)}
							className={`mb-1 block w-full border px-3 py-2 text-left text-sm ${
								workspace.id === selectedId
									? "border-orange-300 bg-orange-300/10"
									: "border-transparent hover:border-neutral-800 hover:bg-neutral-900"
							}`}
						>
							<div className="truncate font-medium">{workspace.name}</div>
							<div className="mt-1 flex items-center gap-1 truncate text-neutral-500 text-xs">
								<GitBranch className="h-3 w-3 shrink-0" />
								{workspace.branch}
							</div>
						</button>
					))}
				</div>
			</aside>

			<section className="flex min-w-0 flex-1 flex-col">
				<header className="flex items-center justify-between border-neutral-800 border-b px-5 py-3">
					<div className="min-w-0">
						<div className="truncate font-medium">
							{selectedWorkspace?.name ?? "No workspace selected"}
						</div>
						<div className="truncate text-neutral-500 text-xs">
							{selectedWorkspace?.worktreePath ??
								"Open a shell or create a worktree"}
						</div>
					</div>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => void refreshStatus()}
							disabled={!selectedWorkspace}
							className="border border-neutral-700 px-3 py-2 text-sm disabled:opacity-40"
						>
							Status
						</button>
						<button
							type="button"
							onClick={() => void openTerminal()}
							className="inline-flex items-center gap-2 border border-orange-300 bg-orange-300 px-3 py-2 font-medium text-neutral-950 text-sm"
						>
							<Play className="h-4 w-4" />
							Shell
						</button>
						<button
							type="button"
							onClick={() => void openTerminal("claude")}
							className="border border-neutral-700 px-3 py-2 text-sm"
						>
							Claude
						</button>
						<button
							type="button"
							onClick={() => void openTerminal("gh auth status")}
							className="border border-neutral-700 px-3 py-2 text-sm"
						>
							gh auth
						</button>
						<button
							type="button"
							onClick={() => void openTerminal("codex")}
							className="border border-neutral-700 px-3 py-2 text-sm"
						>
							Codex
						</button>
					</div>
				</header>
				{message && (
					<div className="border-red-900/60 border-b bg-red-950/35 px-5 py-2 text-red-200 text-sm">
						{message}
					</div>
				)}
				<div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_320px] gap-0">
					<div className="flex min-h-0 p-4">
						{terminal ? (
							<LocalTerminal
								sessionId={terminal.sessionId}
								wsUrl={terminal.wsUrl}
							/>
						) : (
							<div className="flex flex-1 items-center justify-center border border-neutral-800 text-neutral-500 text-sm">
								Open a terminal to attach xterm.js to the local PTY backend.
							</div>
						)}
					</div>
					<aside className="border-neutral-800 border-l p-4">
						<div className="mb-3 flex items-center justify-between">
							<h2 className="font-medium text-sm">Git status</h2>
							<span className="text-neutral-500 text-xs">
								{statusLabel(status)}
							</span>
						</div>
						<pre className="max-h-[calc(100vh-150px)] overflow-auto whitespace-pre-wrap border border-neutral-800 bg-neutral-900 p-3 text-neutral-300 text-xs">
							{status?.raw || "Select a workspace and refresh status."}
						</pre>
					</aside>
				</div>
			</section>
		</main>
	);
}
