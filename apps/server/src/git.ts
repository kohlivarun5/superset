import { execFile as execFileCallback } from "node:child_process";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type {
	FileTreeEntry,
	GitStatusFile,
	GitStatusResponse,
} from "@superset/shared/web-port-protocol";

const execFile = promisify(execFileCallback);

export async function git(
	cwd: string,
	args: string[],
	options?: { timeoutMs?: number },
): Promise<string> {
	const { stdout } = await execFile("git", args, {
		cwd,
		timeout: options?.timeoutMs ?? 30_000,
		maxBuffer: 1024 * 1024 * 10,
	});
	return stdout;
}

export async function resolveGitRoot(repoPath: string): Promise<string> {
	const absolute = resolve(repoPath);
	const root = await git(absolute, ["rev-parse", "--show-toplevel"]);
	return root.trim();
}

export async function currentBranch(cwd: string): Promise<string> {
	return (await git(cwd, ["branch", "--show-current"])).trim();
}

export async function defaultBranch(cwd: string): Promise<string> {
	const originHead = await git(cwd, [
		"symbolic-ref",
		"--quiet",
		"--short",
		"refs/remotes/origin/HEAD",
	]).catch(() => "");
	if (originHead.trim().startsWith("origin/")) {
		return originHead.trim().replace(/^origin\//, "");
	}
	const branch = await currentBranch(cwd).catch(() => "");
	return branch || "main";
}

export async function createWorktree(args: {
	repoPath: string;
	worktreePath: string;
	branch: string;
	baseBranch: string;
}): Promise<void> {
	await git(args.repoPath, [
		"worktree",
		"add",
		args.worktreePath,
		"-b",
		args.branch,
		args.baseBranch,
	]);
}

export async function removeWorktree(worktreePath: string): Promise<void> {
	await git(worktreePath, ["worktree", "remove", "--force", worktreePath]);
}

export function safeBranchName(input: string): string {
	const slug = input
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9._/-]+/g, "-")
		.replace(/\/+/g, "/")
		.replace(/^-+|-+$/g, "")
		.replace(/\.\.+/g, ".");
	return slug || `web-${Date.now()}`;
}

export function worktreePathFor(repoPath: string, branch: string): string {
	const parent = dirname(repoPath);
	const repoName = basename(repoPath);
	const pathSafeBranch = branch.replace(/[^a-zA-Z0-9._-]+/g, "-");
	return resolve(parent, `${repoName}-${pathSafeBranch}`);
}

export async function gitStatus(
	workspaceId: string,
	worktreePath: string,
): Promise<GitStatusResponse> {
	const raw = await git(worktreePath, ["status", "--porcelain=v1", "-b"]);
	const lines = raw.split("\n").filter(Boolean);
	const header = lines[0] ?? "";
	const branchMatch =
		/^## (?<branch>[^.\s]+|\S+?)(?:\.\.\.(?<upstream>\S+))?(?: \[(?<state>[^\]]+)\])?/.exec(
			header,
		);
	const state = branchMatch?.groups?.state ?? "";
	const ahead = /ahead (?<ahead>\d+)/.exec(state)?.groups?.ahead;
	const behind = /behind (?<behind>\d+)/.exec(state)?.groups?.behind;
	const files: GitStatusFile[] = lines.slice(1).map((line) => ({
		raw: line,
		index: line.slice(0, 1),
		workingTree: line.slice(1, 2),
		path: line.slice(3),
	}));
	return {
		workspaceId,
		branch: branchMatch?.groups?.branch ?? null,
		upstream: branchMatch?.groups?.upstream ?? null,
		ahead: ahead ? Number(ahead) : 0,
		behind: behind ? Number(behind) : 0,
		isClean: files.length === 0,
		files,
		raw,
	};
}

export async function gitDiff(worktreePath: string): Promise<string> {
	return git(worktreePath, ["diff", "--stat", "--patch"], {
		timeoutMs: 30_000,
	});
}

export async function changedFiles(worktreePath: string): Promise<string[]> {
	const output = await git(worktreePath, ["status", "--porcelain=v1"]);
	return output
		.split("\n")
		.filter(Boolean)
		.map((line) => line.slice(3));
}

export function resolveInside(root: string, userPath = "."): string {
	if (isAbsolute(userPath)) {
		throw new Error("Absolute paths are not allowed");
	}
	const workspaceRoot = resolve(root);
	const target = resolve(workspaceRoot, userPath);
	if (
		target !== workspaceRoot &&
		!target.startsWith(`${workspaceRoot}${sep}`)
	) {
		throw new Error("Path escapes workspace root");
	}
	return target;
}

export async function fileTree(
	root: string,
	userPath = ".",
): Promise<FileTreeEntry[]> {
	const target = resolveInside(root, userPath);
	const entries = await readdir(target, { withFileTypes: true });
	const visible = entries
		.filter((entry) => entry.name !== ".git" && entry.name !== "node_modules")
		.sort((a, b) => {
			if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
			return a.name.localeCompare(b.name);
		})
		.slice(0, 500);
	return Promise.all(
		visible.map(async (entry) => {
			const absolute = resolve(target, entry.name);
			const entryStat = await stat(absolute);
			const relative =
				userPath === "." ? entry.name : `${userPath}/${entry.name}`;
			return {
				name: entry.name,
				path: relative,
				type: entry.isDirectory() ? "directory" : "file",
				size: entry.isDirectory() ? undefined : entryStat.size,
				updatedAt: entryStat.mtime.toISOString(),
			};
		}),
	);
}

export async function readWorkspaceFile(
	root: string,
	userPath: string,
): Promise<string> {
	return readFile(resolveInside(root, userPath), "utf8");
}

export async function writeWorkspaceFile(
	root: string,
	userPath: string,
	content: string,
): Promise<void> {
	await writeFile(resolveInside(root, userPath), content);
}
