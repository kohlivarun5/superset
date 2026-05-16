import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { WorkspaceRecord } from "@superset/shared/web-port-protocol";

interface StoreShape {
	workspaces: WorkspaceRecord[];
}

const emptyStore = (): StoreShape => ({ workspaces: [] });

export class WorkspaceStore {
	private data: StoreShape = emptyStore();
	private loaded = false;

	constructor(private readonly filePath: string) {}

	async load(): Promise<void> {
		if (this.loaded) return;
		this.loaded = true;
		try {
			const raw = await readFile(this.filePath, "utf8");
			const parsed = JSON.parse(raw) as Partial<StoreShape>;
			this.data = {
				workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
			};
		} catch (err) {
			const code = (err as NodeJS.ErrnoException).code;
			if (code !== "ENOENT") throw err;
			this.data = emptyStore();
			await this.save();
		}
	}

	async list(): Promise<WorkspaceRecord[]> {
		await this.load();
		return [...this.data.workspaces].sort((a, b) =>
			b.createdAt.localeCompare(a.createdAt),
		);
	}

	async get(id: string): Promise<WorkspaceRecord | null> {
		await this.load();
		return (
			this.data.workspaces.find((workspace) => workspace.id === id) ?? null
		);
	}

	async upsert(record: WorkspaceRecord): Promise<WorkspaceRecord> {
		await this.load();
		const index = this.data.workspaces.findIndex(
			(workspace) => workspace.id === record.id,
		);
		if (index >= 0) {
			this.data.workspaces[index] = record;
		} else {
			this.data.workspaces.push(record);
		}
		await this.save();
		return record;
	}

	async markDeleted(id: string): Promise<WorkspaceRecord | null> {
		const existing = await this.get(id);
		if (!existing) return null;
		const updated: WorkspaceRecord = { ...existing, status: "deleted" };
		await this.upsert(updated);
		return updated;
	}

	private async save(): Promise<void> {
		await mkdir(dirname(this.filePath), { recursive: true });
		await writeFile(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`);
	}
}
