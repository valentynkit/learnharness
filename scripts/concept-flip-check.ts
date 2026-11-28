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
import { GRADE_ITEM_PROMPT_VERSION, gradeItem, type Item } from "../src/agent/concept-items.ts";
import { FLASH_JUDGE_MODEL } from "../src/agent/flash-judge.ts";
import { piEngineForSpec } from "../src/agent/models.ts";

export interface ReviewEvent {
	kind: string;
	t: string;
	concept: string;
	iid?: string;
	answer?: string;
	grader?: string;
	points?: { point: string; hit: boolean; note?: string }[];
	review_t?: string;
}

export const FLIP_LIMIT_PCT = 10;

/** v2 reviews graded by the current prompt version, not voided, oldest first, at most n. */
export function eligibleEvents(events: ReviewEvent[], n: number): ReviewEvent[] {
	const voided = new Set(events.filter((e) => e.kind === "review-void").map((e) => `${e.concept}|${e.review_t}`));
	return events
		.filter((e) => e.kind === "review" && e.iid && Array.isArray(e.points) && e.points.length > 0 && typeof e.answer === "string" && (e.grader === `app:sonnet:${GRADE_ITEM_PROMPT_VERSION}` || e.grader === `app:sonnet:${GRADE_ITEM_PROMPT_VERSION}+m0`) && !voided.has(`${e.concept}|${e.t}`))
		.sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
		.slice(0, n);
}

/** True when the stored point 0 was decided by the model (its note starts with `model:`). */
export const point0ByModel = (points: ReviewEvent["points"]): boolean => !!points?.[0]?.note?.startsWith("model:");

/** Indices of model-decided points whose hit differs; a predict item's point 0 is script-decided unless the stored note says the model decided it. */
export function differingPoints(format: string, stored: boolean[], run: boolean[], point0Model = false): { compared: number; differing: number[] } {
	const from = format === "predict" && !point0Model ? 1 : 0;
	const differing: number[] = [];
	let compared = 0;
	for (let i = from; i < stored.length; i++) {
		compared++;
		if (stored[i] !== run[i]) differing.push(i);
	}
	return { compared, differing };
}

/** Differences over the reruns that came back; a rerun with no grade (null) is counted apart and not in `compared`. */
export function tally(items: { format: string; stored: boolean[]; runs: (boolean[] | null)[]; point0Model?: boolean }[]): { compared: number; differing: number; failedRuns: number; totalRuns: number } {
	let compared = 0;
	let differing = 0;
	let failedRuns = 0;
	let totalRuns = 0;
	for (const it of items) {
		for (const run of it.runs) {
			totalRuns++;
			if (!run) {
				failedRuns++;
				continue;
			}
			const d = differingPoints(it.format, it.stored, run, it.point0Model);
			compared += d.compared;
			differing += d.differing.length;
		}
	}
	return { compared, differing, failedRuns, totalRuns };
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
	const done: Parameters<typeof tally>[0] = [];
	for (const e of events) {
		const item = await learn<Item>(["concept-item", e.iid!, "--json"]);
		const c = await learn<{ key: string; traps?: unknown }>(["concept", e.concept, "--json"]);
		const traps = Array.isArray(c.traps) ? c.traps.filter((t): t is string => typeof t === "string") : [];
		const stored = e.points!.map((p) => p.hit);
		const runs: (boolean[] | null)[] = [];
		for (let r = 0; r < 2; r++) {
			const g = await gradeItem(engine, { item, key: c.key, traps, answer: e.answer! });
			runs.push(g ? g.points.map((p) => p.hit) : null);
		}
		const point0Model = point0ByModel(e.points);
		done.push({ format: item.format, stored, runs, point0Model });
		const fmt = (h: boolean[] | null) => (h ? h.map((x) => (x ? "1" : "0")).join("") : "failed");
		const diffs = new Set(runs.flatMap((h) => (h ? differingPoints(item.format, stored, h, point0Model).differing : [])));
		console.log(`${e.iid}\tstored ${fmt(stored)}\trun1 ${fmt(runs[0]!)}\trun2 ${fmt(runs[1]!)}\tdiffering ${[...diffs].join(",") || "-"}`);
	}
	const { compared, differing, failedRuns, totalRuns } = tally(done);
	const pct = compared ? (differing / compared) * 100 : 0;
	console.log(`reruns failed ${failedRuns} of ${totalRuns} (excluded from the points below)`);
	console.log(`points compared ${compared}, differing ${differing} (${pct.toFixed(1)}%)`);
	console.log(verdict(compared, differing));
	return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	process.exit(await main());
}
