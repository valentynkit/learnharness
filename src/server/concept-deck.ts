/**
 * The Concepts deck behind /api/concepts (Review design 2026-11-27 §7). The
 * learn CLI owns the cards and the schedule; this module writes each probe,
 * grades each answer with two separate Sonnet calls, and appends poses and
 * results to the chat record without waking the teacher agent.
 *
 * The key, the target, the asked value and the hint stay in server memory
 * under the pose id; none of them is in the pose message or any response
 * before the answer.
 */
import { createHash, randomBytes } from "node:crypto";
import {
	CONCEPT_TIMEOUT_MS,
	GRADE_PROMPT_VERSION,
	WRITE_PROMPT_VERSION,
	gradeAnswerVoted,
	GRADE_VOTES,
	targetFor,
	writeProbe,
	type Grade,
	type GradeInput,
	type Probe,
} from "../agent/concept-prompts.ts";
import { FLASH_JUDGE_MODEL } from "../agent/flash-judge.ts";
import { piEngineForSpec, type PiEngine } from "../agent/models.ts";
import {
	CONFIDENCE_STOPS,
	PAUSED_LINE,
	REWRITE_LINE,
	PAUSE_AFTER_FAILURES,
	activeProblemOf,
	conceptRunStats,
	consecutiveGradeFailures,
	emit,
	hasUnresolvedQuestion,
	isReviewChat,
	newConceptPose,
	newConceptResult,
	newFlashEndMarker,
	pendingConceptOf,
	pendingFlashOf,
	summaryOf,
	ungradedConceptsOf,
	type ConceptGraded,
	type ConceptOutcome,
	type ConceptPose,
	type ConceptResultDetails,
	type TodayBlock,
} from "../core/index.ts";
import { CONCEPT_TOOL, type LhMessage } from "../core/native-messages.ts";
import { getChat } from "./chats.ts";
import { exclusiveFlash } from "./flash-cli.ts";
import { runLearn } from "./learn-cli.ts";
import { conceptNoteInput, scheduleNote } from "./review-notes.ts";
import { stores } from "./stores.ts";
import { isTurnRunning } from "./turn-liveness.ts";

/** Who graded: the write and grade prompt versions, so a prompt change shows in the history. */
export const CONCEPT_GRADER = `app:sonnet:${WRITE_PROMPT_VERSION}${GRADE_PROMPT_VERSION}v${GRADE_VOTES}`;
const SURRENDER_GRADER = "app:surrender";
/** Cards tried in one `next` before the deck pauses (each failed probe joins the skip list). */
const MAX_PROBE_TRIES = 3;
const MAX_ANSWER = 8000;
const MAX_NOTE = 300;
const CALL_ID = /^call_concept_[0-9a-f]{8}$/;

// ─── Seams ────────────────────────────────────────────────────────────────────

let engineSeam: PiEngine | null = null;
let timeoutMs = CONCEPT_TIMEOUT_MS;

/** Test seam: null restores the real resolution. */
export function setConceptEngine(engine: PiEngine | null): void {
	engineSeam = engine;
}
/** Test seam: the per-call model timeout. */
export function setConceptTimeoutMs(ms: number | null): void {
	timeoutMs = ms ?? CONCEPT_TIMEOUT_MS;
}

function engine(): PiEngine | null {
	if (engineSeam) return engineSeam;
	try {
		return piEngineForSpec(FLASH_JUDGE_MODEL);
	} catch (err) {
		console.warn(`[concepts] no engine: ${err instanceof Error ? err.message : String(err)}`);
		return null;
	}
}

/** The race is the hard bound: a provider that ignores abort cannot hold the card past it. */
async function bounded<T>(work: (e: PiEngine) => Promise<T | null>, ms: number): Promise<T | null> {
	const e = engine();
	if (!e) return null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const limit = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), ms);
	});
	try {
		return await Promise.race([work(e).catch(() => null), limit]);
	} finally {
		clearTimeout(timer);
	}
}

// ─── Server-held state ────────────────────────────────────────────────────────

interface Held {
	id: string;
	title: string;
	key: string;
	target: string;
	value: string | null;
	hint: string | null;
}
const held = new Map<string, Held>();
const HELD_MAX = 100;
function hold(toolCallId: string, h: Held): void {
	held.set(toolCallId, h);
	if (held.size > HELD_MAX) held.delete(held.keys().next().value as string);
}

const skipped = new Map<string, Set<string>>();
const skipList = (chatId: string): Set<string> => {
	let s = skipped.get(chatId);
	if (!s) skipped.set(chatId, (s = new Set()));
	return s;
};

interface CardItem {
	id: string;
	title: string;
	key: string;
	cue: string;
	mode: string;
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const cacheKey = (c: CardItem) => `${c.id}|${c.cue}|${c.mode}|${sha(c.key)}`;
const probes = new Map<string, Promise<Probe | null>>();
const PROBES_MAX = 8;
const inflight = new Set<Promise<unknown>>();

/** Test seam: resolves when every background prefetch has settled. */
export async function conceptPrefetchIdle(): Promise<void> {
	while (inflight.size) await Promise.allSettled([...inflight]);
}
/** Test seam: forgets held cards, skip lists and cached probes (a server restart). */
export function resetConceptState(what: "restart" | "all" = "all"): void {
	held.clear();
	if (what === "all") {
		skipped.clear();
		probes.clear();
	}
}

async function priorProbes(id: string): Promise<string[]> {
	const r = await runLearn(["concept", id, "--json", "--probes"]);
	const list = r.ok ? (r.json as { probes?: unknown }).probes : null;
	return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [];
}

function writeFor(card: CardItem): Promise<Probe | null> {
	return (async () => {
		const prior = await priorProbes(card.id);
		return bounded((e) => writeProbe(e, { title: card.title, key: card.key, cue: card.cue as never, mode: card.mode as never, prior }, timeoutMs), timeoutMs * 2 + 500);
	})();
}

/** The cached probe when `next` landed on the prefetched card, else a fresh write. */
async function probeFor(card: CardItem): Promise<Probe | null> {
	const k = cacheKey(card);
	const cached = probes.get(k);
	if (cached) {
		probes.delete(k);
		const hit = await cached;
		if (hit) return hit;
	}
	return writeFor(card);
}

/** After a pose is out: write the probe of the card that would come next, so it is waiting. */
function prefetch(chatId: string, posedId: string): void {
	const work = (async () => {
		const exclude = [posedId, ...skipList(chatId)];
		const r = await runLearn(["next", ...exclude.flatMap((id) => ["--exclude", id])]);
		if (!r.ok || (r.json as { done?: boolean }).done) return;
		const card = r.json as CardItem;
		const written = writeFor(card);
		probes.set(cacheKey(card), written);
		await written;
		while (probes.size > PROBES_MAX) probes.delete(probes.keys().next().value as string);
	})().catch(() => undefined);
	inflight.add(work);
	void work.finally(() => inflight.delete(work));
}

// ─── Record helpers ──────────────────────────────────────────────────────────

type Append = Parameters<typeof stores.chatStore.saveMessages>[1];

function saveTo(chatId: string, ...appends: Append): void {
	const fresh = getChat(chatId);
	if (!fresh) return;
	stores.chatStore.saveMessages(chatId, [...fresh.messages, ...appends]);
	emit("record-changed", { chatId });
}

/** Rewrites one concept result in place (the answer stays; the grade lands on it). */
function patchResult(chatId: string, toolCallId: string, patch: (d: ConceptResultDetails) => ConceptResultDetails): ConceptResultDetails | null {
	const fresh = getChat(chatId);
	const at = fresh?.messages.findIndex((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === CONCEPT_TOOL) ?? -1;
	if (!fresh || at < 0) return null;
	const next = [...fresh.messages];
	const cur = next[at] as unknown as { details: ConceptResultDetails };
	const details = patch(cur.details);
	next[at] = { ...(next[at] as object), details } as never;
	stores.chatStore.saveMessages(chatId, next);
	emit("record-changed", { chatId });
	return details;
}

function patchPose(chatId: string, toolCallId: string, patch: (p: ConceptPose) => ConceptPose): void {
	const fresh = getChat(chatId);
	const at = fresh?.messages.findIndex((m) => m.role === "assistant" && (m as { content: { id?: string }[] }).content.some((b) => b.id === toolCallId)) ?? -1;
	if (!fresh || at < 0) return;
	const next = [...fresh.messages];
	const m = next[at] as unknown as { content: { type: string; id?: string; arguments: unknown }[] };
	next[at] = { ...m, content: m.content.map((b) => (b.id === toolCallId ? { ...b, arguments: patch(b.arguments as ConceptPose) } : b)) } as never;
	stores.chatStore.saveMessages(chatId, next);
	emit("record-changed", { chatId });
}

const bad = (error: string, status = 400) => Response.json({ error }, { status });

async function todayBlock(): Promise<TodayBlock | undefined> {
	const r = await runLearn(["today", "--json"]);
	return r.ok ? (r.json as TodayBlock) : undefined;
}

// ─── Grading ─────────────────────────────────────────────────────────────────

/** What grading needs that the record must not hold: from memory, or re-read after a restart. */
async function contextFor(toolCallId: string, d: ConceptResultDetails): Promise<Held | null> {
	const h = held.get(toolCallId);
	if (h) return h;
	const c = await runLearn(["concept", d.pose.id, "--json"]);
	if (!c.ok) return null;
	const { key, title } = c.json as { key: string; title: string };
	// A surrender makes no model call: the whole key stands in for the target.
	const t = d.surrendered ? { target: key, value: null } : await bounded((e) => targetFor(e, d.pose.probe, key, timeoutMs), timeoutMs + 500);
	if (!t) return null;
	const rebuilt: Held = { id: d.pose.id, title, key, target: t.target, value: t.value, hint: null };
	hold(toolCallId, rebuilt);
	return rebuilt;
}

type GradeRun = { ok: true; graded: ConceptGraded; today?: TodayBlock } | { ok: false; error?: string };

/** Grades the stored answer and writes the review; any failure counts against the card. */
async function gradeStored(chatId: string, toolCallId: string): Promise<GradeRun> {
	const d = (getChat(chatId)?.messages.find((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === CONCEPT_TOOL) as { details?: ConceptResultDetails } | undefined)?.details;
	if (!d) return { ok: false, error: "no such card" };
	const fail = (error?: string): GradeRun => {
		patchResult(chatId, toolCallId, (cur) => ({ ...cur, failures: cur.failures + 1 }));
		return { ok: false, ...(error ? { error } : {}) };
	};
	const ctx = await contextFor(toolCallId, d);
	if (!ctx) return fail();
	let outcome: ConceptOutcome;
	let miss: string | null = null;
	let feedback = "";
	let latency = 0;
	if (d.surrendered) outcome = "surrendered";
	else {
		const input: GradeInput = { probe: d.pose.probe, target: ctx.target, value: ctx.value, key: ctx.key, answer: d.answer };
		const t0 = Date.now();
		const g: Grade | null = await bounded((e) => gradeAnswerVoted(e, input, timeoutMs), timeoutMs + 500);
		latency = Date.now() - t0;
		if (!g) return fail();
		({ outcome, miss, feedback } = g);
	}
	const args = [
		"grade", d.pose.id, "--json", "--outcome", outcome, "--hints", String(d.hints), "--conf", String(d.conf), "--secs", String(d.secs),
		"--cue", d.pose.cue, "--mode", d.pose.mode, `--probe=${d.pose.probe}`, `--target=${ctx.target}`, `--latency-ms=${latency}`,
		"--grader", d.surrendered ? SURRENDER_GRADER : CONCEPT_GRADER,
	]; // fmt: skip
	// `=` forms: his words may start with a dash.
	if (miss) args.push(`--miss=${miss}`);
	if (d.answer) args.push(`--answer=${d.answer}`);
	if (feedback) args.push(`--feedback=${feedback}`);
	const r = await runLearn(args);
	if (!r.ok) return fail(r.error);
	const { rating, today, next } = r.json as { rating: number; today?: TodayBlock; next?: string };
	const graded: ConceptGraded = { outcome, rating, feedback, miss, target: ctx.target, key: ctx.key, title: ctx.title, ...(typeof next === "string" ? { next } : {}) };
	const patched = patchResult(chatId, toolCallId, (cur) => ({ ...cur, graded }));
	const noteInput = patched ? conceptNoteInput(patched) : null;
	if (noteInput) void scheduleNote({ chatId, toolCallId, toolName: CONCEPT_TOOL, ref: { id: d.pose.id }, input: noteInput });
	return { ok: true, graded, ...(today ? { today } : {}) };
}

// ─── The handler ─────────────────────────────────────────────────────────────

const stop = (v: unknown): v is number => typeof v === "number" && (CONFIDENCE_STOPS as readonly number[]).includes(v);

export function handleConceptsRequest(body: Record<string, unknown>): Promise<Response> {
	return exclusiveFlash(() => handle(body));
}

async function handle(body: Record<string, unknown>): Promise<Response> {
	const { chatId, action } = body;
	if (typeof chatId !== "string") return bad("bad chatId");
	const chat = getChat(chatId);
	if (!chat) return bad("Unknown chat", 404);
	if (chat.kind !== "practice") return bad("concepts run in practice chats only");
	const messages = chat.messages as LhMessage[];
	const pending = pendingConceptOf(messages);

	/** The closing marker; a Review chat keeps the day's numbers on it. */
	const endMarker = async (items: number, minutes: number, notice?: string) => {
		if (!isReviewChat(chat)) return newFlashEndMarker(items, minutes, undefined, notice);
		const t = await todayBlock();
		return newFlashEndMarker(items, minutes, t ? summaryOf(t) : undefined, notice);
	};
	/** Two grade failures in a row stop the deck; the answers stay ungraded for the next Start. */
	const pauseIfDue = async (): Promise<boolean> => {
		const now = getChat(chatId)?.messages as LhMessage[] | undefined;
		if (!now || consecutiveGradeFailures(now) < PAUSE_AFTER_FAILURES) return false;
		const stats = conceptRunStats(now);
		saveTo(chatId, await endMarker(stats.items, stats.minutes, PAUSED_LINE));
		skipped.delete(chatId);
		return true;
	};
	const failedResponse = async (error?: string): Promise<Response> => {
		const paused = await pauseIfDue();
		return Response.json({ graded: false, failed: true, paused, ...(error ? { error } : {}) });
	};
	const gradeResponse = async (toolCallId: string): Promise<Response> => {
		const r = await gradeStored(chatId, toolCallId);
		return r.ok ? Response.json({ graded: true, ...(r.today ? { today: r.today } : {}) }) : failedResponse(r.error);
	};

	if (action === "next") {
		if (isTurnRunning(chatId)) return bad("a turn is running", 409);
		if (activeProblemOf(messages)) return bad("finish or dismiss the problem first", 409);
		if (hasUnresolvedQuestion(messages)) return bad("answer the question first", 409);
		if (pendingFlashOf(messages)) return bad("finish the problem card first", 409);
		if (pending) return Response.json({ toolCallId: pending.toolCallId, pose: pending.pose, posedAt: pending.posedAt });
		// An answer saved but never graded is graded before anything new is posed.
		for (const u of ungradedConceptsOf(messages)) {
			const g = await gradeStored(chatId, u.toolCallId);
			if (!g.ok) return failedResponse(g.error);
		}
		const skips = skipList(chatId);
		let skippedNow = 0;
		for (let tries = 0; tries < MAX_PROBE_TRIES; tries++) {
			const r = await runLearn(["next", ...[...skips].flatMap((id) => ["--exclude", id])]);
			if (!r.ok) return bad(r.error, 409);
			if ((r.json as { done?: boolean }).done && skippedNow > 0) break; // only unwritable cards were left
			if ((r.json as { paused?: boolean }).paused) return Response.json({ end: null, notice: REWRITE_LINE });
			if ((r.json as { done?: boolean }).done) {
				const fresh = getChat(chatId)!.messages as LhMessage[];
				const stats = conceptRunStats(fresh);
				if (stats.items === 0) return Response.json({ end: null });
				saveTo(chatId, await endMarker(stats.items, stats.minutes));
				skipped.delete(chatId);
				return Response.json({ end: stats });
			}
			const card = r.json as CardItem;
			const probe = await probeFor(card);
			if (!probe) {
				skips.add(card.id);
				skippedNow++;
				continue;
			}
			// `next` records nothing in the CLI, so dropping the pose when a turn began meanwhile is safe.
			if (isTurnRunning(chatId)) return bad("a turn is running", 409);
			const toolCallId = `call_concept_${randomBytes(4).toString("hex")}`;
			const pose: ConceptPose = { id: card.id, cue: card.cue, mode: card.mode, probe: probe.probe, hintAvailable: true };
			hold(toolCallId, { id: card.id, title: card.title, key: card.key, target: probe.target, value: probe.value, hint: probe.hint });
			const message = newConceptPose(toolCallId, pose);
			saveTo(chatId, message);
			prefetch(chatId, card.id);
			return Response.json({ toolCallId, pose, posedAt: message.timestamp, ...(skippedNow ? { notice: "grader unavailable" } : {}) });
		}
		// Every card tried had no probe: the grader is out, so the deck pauses.
		const stats = conceptRunStats(getChat(chatId)!.messages as LhMessage[]);
		saveTo(chatId, await endMarker(stats.items, stats.minutes, PAUSED_LINE));
		skipped.delete(chatId);
		return Response.json({ paused: true });
	}

	if (action === "end") {
		if (isTurnRunning(chatId)) return bad("a turn is running", 409);
		const appends: Append = [];
		if (pending) {
			appends.push(
				newConceptResult(pending.toolCallId, { pose: pending.pose, answer: "", conf: 50, secs: 0, hints: 0, failures: 0, ended: true }),
			);
			saveTo(chatId, ...appends);
		}
		const stats = conceptRunStats(getChat(chatId)!.messages as LhMessage[]);
		if (!pending && stats.items === 0) return Response.json({ end: null });
		saveTo(chatId, await endMarker(stats.items, stats.minutes));
		skipped.delete(chatId);
		return Response.json({ end: stats });
	}

	const toolCallId = body.toolCallId;
	if (action === "retry" && toolCallId === undefined) {
		// Settles every saved answer without a grade, oldest first (the next Start does the same).
		for (const u of ungradedConceptsOf(messages)) {
			const g = await gradeStored(chatId, u.toolCallId);
			if (!g.ok) return failedResponse(g.error);
		}
		return Response.json({ graded: true, ...(await todayBlock().then((t) => (t ? { today: t } : {}))) });
	}
	if (typeof toolCallId !== "string" || !CALL_ID.test(toolCallId)) return bad("bad toolCallId");

	if (action === "answer" || action === "surrender") {
		if (isTurnRunning(chatId)) return bad("a turn is running", 409);
		if (pending?.toolCallId !== toolCallId) return bad("that card is not pending");
		const { secs } = body;
		if (typeof secs !== "number" || !(secs >= 0 && secs <= 3600)) return bad("bad secs");
		const hints = pending.pose.hint ? 1 : 0;
		if (action === "surrender") {
			saveTo(chatId, newConceptResult(toolCallId, { pose: pending.pose, answer: "", conf: 0, secs: Math.round(secs), hints, surrendered: true, failures: 0 }));
			return gradeResponse(toolCallId);
		}
		const answer = typeof body.answer === "string" ? body.answer.trim() : "";
		if (!answer || answer.length > MAX_ANSWER) return bad("type an answer, or pick No idea");
		if (!stop(body.conf)) return bad("bad conf");
		// The answer is in the record before any grading, so a failed grade loses nothing.
		saveTo(chatId, newConceptResult(toolCallId, { pose: pending.pose, answer, conf: body.conf, secs: Math.round(secs), hints, failures: 0 }));
		return gradeResponse(toolCallId);
	}

	if (action === "hint") {
		if (pending?.toolCallId !== toolCallId) return bad("that card is not pending");
		if (pending.pose.hint) return Response.json({ hint: pending.pose.hint });
		const hint = held.get(toolCallId)?.hint;
		if (!hint) return bad("hint unavailable", 409);
		patchPose(chatId, toolCallId, (p) => ({ ...p, hint }));
		return Response.json({ hint });
	}

	if (action === "retry") {
		const u = ungradedConceptsOf(messages).find((r) => r.toolCallId === toolCallId);
		if (!u) return bad("nothing to retry", 409);
		if (u.details.failures >= PAUSE_AFTER_FAILURES) return bad("already retried", 409);
		return gradeResponse(toolCallId);
	}

	if (action === "flag") {
		const note = typeof body.note === "string" && body.note.length <= MAX_NOTE && !/[\r\n]/.test(body.note) ? body.note.trim() : "";
		if (!note) return bad("bad note");
		const result = messages.find((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === CONCEPT_TOOL) as { details?: ConceptResultDetails } | undefined;
		if (!result?.details?.graded) return bad("no graded card to flag");
		const r = await runLearn(["concept-flag", result.details.pose.id, `--note=${note}`]);
		if (!r.ok) return bad(r.error, 409);
		patchResult(chatId, toolCallId, (d) => ({ ...d, flagged: true }));
		return Response.json({ ok: true });
	}

	return bad("bad action");
}
