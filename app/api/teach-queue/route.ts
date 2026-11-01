/**
 * /api/teach-queue — the curated teach backlog an outside tool keeps in
 * <data dir>/teach-queue.json (written by the learn CLI).
 * GET reads it; the file is optional: missing or malformed means empty.
 * POST runs one edit through $LH_QUEUE_CMD (no shell) and returns the re-read file.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "@/config";
import type { DoneTopic, TeachEvidence, TeachTopic } from "@/components/teach-queue";

export const dynamic = "force-dynamic";

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

function readEvidence(raw: unknown): TeachEvidence[] {
	if (!Array.isArray(raw)) return [];
	return raw.flatMap((e): TeachEvidence[] => {
		if (typeof e === "string") return [{ text: e }];
		const o = e as Record<string, unknown> | null;
		if (typeof o?.text !== "string") return [];
		const at = str(o.at);
		const session = str(o.session);
		return [{ text: o.text, ...(at ? { at } : {}), ...(session ? { session } : {}) }];
	});
}

function readQueue(): { topics: TeachTopic[]; done: DoneTopic[] } {
	let raw: unknown;
	try {
		raw = JSON.parse(fs.readFileSync(path.join(PATHS.data, "teach-queue.json"), "utf-8"));
	} catch {
		return { topics: [], done: [] };
	}
	const { topics: list, done: doneList } = (raw ?? {}) as { topics?: unknown; done?: unknown };
	const topics = Array.isArray(list)
		? list.flatMap((t: Record<string, unknown>): TeachTopic[] => {
			if (typeof t?.id !== "string" || typeof t.title !== "string") return [];
			const goal = str(t.goal);
			const origin = str(t.origin);
			const added = str(t.added);
			const newest = str(t.newest);
			return [{
				id: t.id,
				title: t.title,
				lane: str(t.lane) ?? "",
				evidence: readEvidence(t.evidence),
				confident: t.confident === true,
				...(goal ? { goal } : {}),
				...(origin ? { origin } : {}),
				...(added ? { added } : {}),
				...(newest ? { newest } : {}),
				...(t.stale === true ? { stale: true } : {}),
			}];
		})
		: [];
	const done = Array.isArray(doneList)
		? doneList.flatMap((d: Record<string, unknown>): DoneTopic[] => {
			if (typeof d?.id !== "string" || typeof d.title !== "string") return [];
			const how = d.how === "taught" || d.how === "dropped" || d.how === "merged" ? d.how : "dropped";
			const reason = str(d.reason);
			const at = str(d.at);
			const into = str(d.into);
			return [{ id: d.id, title: d.title, how, ...(reason ? { reason } : {}), ...(at ? { at } : {}), ...(into ? { into } : {}) }];
		})
		: [];
	return { topics, done };
}

export async function GET() {
	return Response.json(readQueue());
}

const ID = /^[a-z]+\.[a-z0-9-]+$/;
const ACTIONS = new Set(["move", "edit", "drop", "restore"]);
const MAX_TEXT = 300;

/** A one-line string up to MAX_TEXT chars, or undefined when absent; null when invalid. */
function line(v: unknown): string | undefined | null {
	if (v === undefined || v === null) return undefined;
	if (typeof v !== "string" || v.length > MAX_TEXT || /[\r\n]/.test(v)) return null;
	return v;
}

function buildArgs(body: Record<string, unknown>): string[] | string {
	const { action, id } = body;
	if (typeof action !== "string" || !ACTIONS.has(action)) return "bad action";
	if (typeof id !== "string" || !ID.test(id)) return "bad id";
	if (action === "move") {
		const to = body.to;
		if (typeof to !== "number" || !Number.isInteger(to) || to < 1) return "bad position";
		return ["teach", "move", id, `--to=${to}`];
	}
	if (action === "restore") return ["teach", "restore", id];
	if (action === "drop") {
		const reason = line(body.reason);
		if (reason === null) return "bad reason";
		return ["teach", "drop", id, ...(reason ? [`--reason=${reason}`] : [])];
	}
	const title = line(body.title);
	const goal = line(body.goal);
	if (title === null || goal === null) return "bad text";
	if (title === "") return "bad title";
	if (title === undefined && goal === undefined) return "nothing to edit";
	return ["teach", "edit", id, ...(title !== undefined ? [`--title=${title}`] : []), ...(goal !== undefined ? [`--goal=${goal}`] : [])];
}

function run(cmd: string, args: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
	return new Promise((resolve) => {
		execFile(cmd, args, { timeout: 15_000 }, (err, _out, stderr) => {
			if (!err) return resolve({ ok: true });
			const first = String(stderr).split("\n").find((l) => l.trim()) ?? err.message;
			resolve({ ok: false, error: first.trim() });
		});
	});
}

// One write at a time: two quick clicks must not run the CLI concurrently.
let tail: Promise<unknown> = Promise.resolve();

export async function POST(req: Request) {
	const cmd = process.env.LH_QUEUE_CMD;
	if (!cmd) return Response.json({ error: "read-only" }, { status: 501 });
	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return Response.json({ error: "bad json" }, { status: 400 });
	}
	if (!body || typeof body !== "object") return Response.json({ error: "bad body" }, { status: 400 });
	const args = buildArgs(body as Record<string, unknown>);
	if (typeof args === "string") return Response.json({ error: args }, { status: 400 });
	const result = tail.then(() => run(cmd, args));
	tail = result;
	const r = await result;
	if (!r.ok) return Response.json({ error: r.error }, { status: 409 });
	return Response.json(readQueue());
}
