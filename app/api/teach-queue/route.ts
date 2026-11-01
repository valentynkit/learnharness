/**
 * GET /api/teach-queue — the topics an outside tool queued for teaching,
 * read from <data dir>/teach-queue.json (written by the learn CLI). The
 * file is optional: missing or malformed means no topics.
 */
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "@/config";

export const dynamic = "force-dynamic";

export interface TeachTopic {
	id: string;
	title: string;
	lane: string;
	evidence: string[];
	confident: boolean;
}

function readTopics(): TeachTopic[] {
	let raw: unknown;
	try {
		raw = JSON.parse(fs.readFileSync(path.join(PATHS.data, "teach-queue.json"), "utf-8"));
	} catch {
		return [];
	}
	const list = (raw as { topics?: unknown })?.topics;
	if (!Array.isArray(list)) return [];
	return list.flatMap((t: Record<string, unknown>) =>
		typeof t?.id === "string" && typeof t.title === "string"
			? [{
				id: t.id,
				title: t.title,
				lane: typeof t.lane === "string" ? t.lane : "",
				evidence: Array.isArray(t.evidence) ? t.evidence.filter((e): e is string => typeof e === "string") : [],
				confident: t.confident === true,
			}]
			: [],
	);
}

export async function GET() {
	return Response.json({ topics: readTopics() });
}
