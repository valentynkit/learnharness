/**
 * One-call grader flip check (concept cards v2 spec §5). Grades the oldest
 * model-graded v2 answers twice more and reports how often a point's hit
 * differs from the stored grade. Read-only: no learn writes.
 *
 *   npx tsx scripts/concept-flip-check.ts [--n 20] [--dry]
 *   LEARN_ROOT (default ~/PersonalOS/learning), LH_QUEUE_CMD (default <root>/bin/learn)
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gradeItem, type Item } from "../src/agent/concept-items.ts";
import { FLASH_JUDGE_MODEL } from "../src/agent/flash-judge.ts";
import { piEngineForSpec } from "../src/agent/models.ts";

export interface ReviewEvent {
	kind: string;
	t: string;
	concept: string;
	iid?: string;
	answer?: string;
	grader?: string;
	points?: { point: string; hit: boolean }[];
	review_t?: string;
}

export const FLIP_LIMIT_PCT = 10;

/** Model-graded v2 reviews not voided, oldest first, at most n. */
export function eligibleEvents(events: ReviewEvent[], n: number): ReviewEvent[] {
	const voided = new Set(events.filter((e) => e.kind === "review-void").map((e) => `${e.concept}|${e.review_t}`));
	return events
		.filter((e) => e.kind === "review" && e.iid && Array.isArray(e.points) && e.points.length > 0 && typeof e.answer === "string" && e.grader?.startsWith("app:sonnet:") && !voided.has(`${e.concept}|${e.t}`))
		.sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
		.slice(0, n);
}

/** Indices of model-decided points whose hit differs; a predict item's point 0 is script-decided. */
export function differingPoints(format: string, stored: boolean[], run: boolean[]): { compared: number; differing: number[] } {
	const from = format === "predict" ? 1 : 0;
	const differing: number[] = [];
	let compared = 0;
	for (let i = from; i < stored.length; i++) {
		compared++;
		if (stored[i] !== run[i]) differing.push(i);
	}
	return { compared, differing };
}

export function verdict(compared: number, differing: number): string {
	const pct = compared ? (differing / compared) * 100 : 0;
	return pct <= FLIP_LIMIT_PCT ? "verdict: one call holds" : "verdict: bring back three votes";
}

function readEvents(root: string): ReviewEvent[] {
	const dir = path.join(root, "memory", "events");
	return fs
		.readdirSync(dir)
		.filter((f) => f.endsWith(".jsonl"))
		.sort()
		.flatMap((f) => fs.readFileSync(path.join(dir, f), "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as ReviewEvent));
}

const run = promisify(execFile);

async function main(): Promise<number> {
	const args = process.argv.slice(2);
	const dry = args.includes("--dry");
	const ni = args.indexOf("--n");
	const n = ni >= 0 ? Number(args[ni + 1]) : 20;
	if (!Number.isInteger(n) || n < 1) throw new Error("--n wants a positive integer");
	const root = process.env.LEARN_ROOT ?? "/Users/vkit/PersonalOS/learning";
	const cmd = process.env.LH_QUEUE_CMD ?? path.join(root, "bin", "learn");
	const events = eligibleEvents(readEvents(root), n);
	if (dry) {
		for (const e of events) console.log(`${e.iid}\t${e.t}\t${e.concept}`);
		console.log(`${events.length} eligible`);
		return events.length < n ? 2 : 0;
	}
	if (events.length < n) {
		console.log(`${events.length} eligible, need ${n}`);
		return 2;
	}
	const learn = async <T>(a: string[]): Promise<T> => JSON.parse((await run(cmd, a, { env: { ...process.env, LEARN_ROOT: root } })).stdout) as T;
	const engine = piEngineForSpec(FLASH_JUDGE_MODEL);
	let compared = 0;
	let differing = 0;
	for (const e of events) {
		const item = await learn<Item>(["concept-item", e.iid!, "--json"]);
		const c = await learn<{ key: string; traps?: unknown }>(["concept", e.concept, "--json"]);
		const traps = Array.isArray(c.traps) ? c.traps.filter((t): t is string => typeof t === "string") : [];
		const stored = e.points!.map((p) => p.hit);
		const hits: boolean[][] = [];
		const diffs = new Set<number>();
		let cmp = 0;
		for (let r = 0; r < 2; r++) {
			const g = await gradeItem(engine, { item, key: c.key, traps, answer: e.answer! });
			if (!g) {
				hits.push([]);
				continue;
			}
			const h = g.points.map((p) => p.hit);
			hits.push(h);
			const d = differingPoints(item.format, stored, h);
			cmp += d.compared;
			differing += d.differing.length;
			for (const i of d.differing) diffs.add(i);
		}
		compared += cmp;
		const fmt = (h: boolean[]) => (h.length ? h.map((x) => (x ? "1" : "0")).join("") : "none");
		console.log(`${e.iid}\tstored ${fmt(stored)}\trun1 ${fmt(hits[0]!)}\trun2 ${fmt(hits[1]!)}\tdiffering ${[...diffs].join(",") || "-"}`);
	}
	const pct = compared ? (differing / compared) * 100 : 0;
	console.log(`points compared ${compared}, differing ${differing} (${pct.toFixed(1)}%)`);
	console.log(verdict(compared, differing));
	return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	process.exit(await main());
}
