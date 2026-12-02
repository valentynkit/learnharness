/**
 * The Concepts deck behind /api/concepts (concept cards v2, spec 2026-11-28).
 * The learn CLI owns the cards, the stored items and the schedule; this module
 * poses the chosen item, grades each answer (a script for exact answers, one
 * Sonnet call for the rest) and appends poses and results to the chat record
 * without waking the teacher agent.
 *
 * The key, the model answer, the required points, the exact value, the hint
 * and why_not stay in server memory under the pose id; none of them is in the
 * pose message or any response before the answer.
 */
import { randomBytes, randomInt } from "node:crypto";
import { GRADE_ITEM_PROMPT_VERSION, gradeItem, outcomeOf, scriptExact, type Item, type PointGrade } from "../agent/concept-items.ts";
import { CONCEPT_TIMEOUT_MS } from "../agent/concept-prompts.ts";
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
	awayBefore,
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

/** Who graded: the grade prompt version, so a prompt change shows in the history. */
export const CONCEPT_GRADER = `app:sonnet:${GRADE_ITEM_PROMPT_VERSION}`;
const SCRIPT_GRADER = "app:script";
const SURRENDER_GRADER = "app:surrender";
/** Cards without stored items skipped in one `next` before the deck gives up. */
const MAX_SKIPS = 50;
const MAX_ANSWER = 8000;
const MAX_NOTE = 300;
const CALL_ID = /^call_concept_[0-9a-f]{8}$/;
const FLAG_REASONS = ["unclear", "key-wrong", "misjudged", "missed"];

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
	why: string;
	traps: string[];
	hisWords: string | null;
	item: Item;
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
	/** Null for a v1 concept with no stored items. */
	item: Item | null;
}

/** Test seam: forgets held cards (a server restart) and, with "all", skip lists. */
export function resetConceptState(what: "restart" | "all" = "all"): void {
	held.clear();
	if (what === "all") skipped.clear();
}

/** The concept record plus the item, read from the CLI. */
async function readHeld(id: string, item: Item | string): Promise<Held | null> {
	const c = await runLearn(["concept", id, "--json"]);
	if (!c.ok) return null;
	let it = item;
	if (typeof it === "string") {
		const r = await runLearn(["concept-item", it, "--json"]);
		if (!r.ok) return null;
		it = r.json as Item;
	}
	const j = c.json as { title: string; key: string; why?: string; traps?: unknown; his_words?: string | null };
	return {
		id,
		title: j.title,
		key: j.key,
		why: j.why ?? "",
		traps: Array.isArray(j.traps) ? j.traps.filter((t): t is string => typeof t === "string") : [],
		hisWords: j.his_words ?? null,
		item: it,
	};
}

/** What grading and hints need that the record must not hold: from memory, or re-read after a restart. */
async function heldFor(toolCallId: string, pose: ConceptPose): Promise<Held | null> {
	const h = held.get(toolCallId);
	if (h) return h;
	if (!pose.iid) return null;
	const rebuilt = await readHeld(pose.id, pose.iid);
	if (rebuilt) hold(toolCallId, rebuilt);
	return rebuilt;
}

function shuffled(xs: string[]): string[] {
	const a = [...xs];
	for (let i = a.length - 1; i > 0; i--) {
		const j = randomInt(i + 1);
		[a[i], a[j]] = [a[j]!, a[i]!];
	}
	return a;
}

/** The browser's view of an item: the question and what it asks for, never what answers it. */
function poseOf(card: CardItem, item: Item): ConceptPose {
	return {
		id: card.id,
		cue: card.cue,
		mode: card.mode,
		probe: item.ask,
		hintAvailable: !!item.hint,
		iid: item.iid,
		format: item.format,
		...(item.setup ? { setup: item.setup } : {}),
		...(item.code ? { code: item.code } : {}),
		...(item.lang ? { lang: item.lang } : {}),
		give: item.give,
		...(item.options?.length ? (item.format === "pick" ? { options: shuffled(item.options) } : { hasOptions: true }) : {}),
	};
}

/** Whether he used a hint or looked at options he was not given from the start. */
const helped = (p: ConceptPose): boolean => !!p.hint || (!!p.options && p.format !== "pick");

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

type GradeRun = { ok: true; graded: ConceptGraded; today?: TodayBlock } | { ok: false; error?: string; refused?: boolean };

/** The CLI refuses a grade for good when the concept is suspended, retired or missing; retrying cannot help. */
const REFUSED_GRADE = /^cannot grade /;

/** Grades the stored answer and writes the review; any failure counts against the card. */
async function gradeStored(chatId: string, toolCallId: string): Promise<GradeRun> {
	const d = (getChat(chatId)?.messages.find((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === CONCEPT_TOOL) as { details?: ConceptResultDetails } | undefined)?.details;
	if (!d) return { ok: false, error: "no such card" };
	const fail = (error?: string): GradeRun => {
		patchResult(chatId, toolCallId, (cur) => ({ ...cur, failures: cur.failures + 1 }));
		return { ok: false, ...(error ? { error } : {}) };
	};
	const ctx = await heldFor(toolCallId, d.pose);
	if (!ctx) return fail();
	const { item } = ctx;
	let outcome: ConceptOutcome;
	let miss: string | null = null;
	let feedback = "";
	let latency = 0;
	let grader = CONCEPT_GRADER;
	let points: PointGrade[] = [];
	/** What the reveal lists; a surrender sends no points to the CLI but still shows what was missed. */
	let shownPoints: PointGrade[] | null = null;
	/** The wrong idea the grader found in his answer, for the reveal. */
	let trapStated: string | null = null;
	if (d.surrendered) {
		outcome = "surrendered";
		grader = SURRENDER_GRADER;
		shownPoints = item.required.map((point) => ({ point, hit: false, note: "" }));
	} else {
		// Options he asked to see turn an open item into a pick: right is solved with hints.
		const shown = item.format !== "pick" && !!d.pose.options;
		const scripted = shown || item.format === "pick" || item.format === "predict";
		const script = scripted ? scriptExact(shown ? { ...item, format: "pick" } : item, d.answer) : null;
		let exactOk: boolean | null = script;
		let trap: string | null = null;
		let cls: string | null = null;
		const scriptOnly = shown || item.format === "pick" || (item.format === "predict" && item.required.length <= 1 && script === true);
		if (scriptOnly) {
			points = item.required.map((point) => ({ point, hit: !!exactOk, note: "" }));
			grader = SCRIPT_GRADER;
			if (!exactOk) cls = item.format === "predict" ? "execution" : "discrimination";
		} else {
			const t0 = Date.now();
			const g = await bounded((e) => gradeItem(e, { item, key: ctx.key, traps: ctx.traps, answer: d.answer }, timeoutMs), timeoutMs + 500);
			latency = Date.now() - t0;
			if (!g) return fail();
			points = g.points;
			trap = g.trap;
			trapStated = g.trap;
			cls = g.missClass;
			feedback = g.feedback;
			// The script's yes stands; when it says no or is undecided, the model decides the exact value, and the record says so.
			if (item.format === "predict" && points[0] && script === true) points[0] = { ...points[0], hit: true };
			else if (item.format === "predict" && points[0]) {
				exactOk = points[0].hit;
				points[0] = { ...points[0], note: `model:${points[0].note ? ` ${points[0].note}` : ""}` };
				if (script === false && exactOk) grader = `${CONCEPT_GRADER}+m0`;
			}
		}
		outcome = shown ? (exactOk ? "solved_with_hints" : "wrong") : outcomeOf(item, points, trap, exactOk);
		// A miss is recorded only when something was missed; a right pick after revealed options has none.
		const label = trap ?? points.find((p) => !p.hit)?.point;
		if (label) {
			// A wrong exact value is an execution miss even when the model saw nothing missed.
			if (item.format === "predict" && !exactOk) cls ??= "execution";
			miss = `${cls ?? "structural"}: ${label}`;
		}
	}
	const args = [
		"grade", d.pose.id, "--json", "--outcome", outcome, "--hints", String(d.hints), "--conf", String(d.conf), "--secs", String(d.secs),
		"--cue", item.tier, "--mode", d.pose.mode, `--probe=${d.pose.probe}`, `--latency-ms=${latency}`,
		"--grader", grader, "--iid", item.iid, "--format", item.format,
	]; // fmt: skip
	// `=` forms: his words may start with a dash.
	if (miss) args.push(`--miss=${miss}`);
	const away = awayBefore((getChat(chatId)?.messages ?? []) as LhMessage[], toolCallId, "concepts");
	if (away > 0) args.push(`--away=${away}`);
	if (d.answer) args.push(`--answer=${d.answer}`);
	if (feedback) args.push(`--feedback=${feedback}`);
	if (points.length) args.push("--points", JSON.stringify(points));
	const r = await runLearn(args);
	if (!r.ok) return REFUSED_GRADE.test(r.error) ? { ok: false, error: r.error, refused: true } : fail(r.error);
	const { rating, today, next } = r.json as { rating: number; today?: TodayBlock; next?: string };
	const graded: ConceptGraded = {
		outcome,
		rating,
		feedback,
		miss,
		key: ctx.key,
		title: ctx.title,
		...((shownPoints ?? points).length ? { points: shownPoints ?? points } : {}),
		...(trapStated ? { trap: trapStated } : {}),
		modelAnswer: item.answer,
		why: ctx.why,
		hisWords: ctx.hisWords,
		...(typeof next === "string" ? { next } : {}),
	};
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
	/** Grades every saved answer without a grade, oldest first; a v1 answer has no item to grade against and is closed. */
	const settleUngraded = async (list: LhMessage[]): Promise<Response | null> => {
		for (const u of ungradedConceptsOf(list)) {
			if (!u.details.pose.iid) {
				patchResult(chatId, u.toolCallId, (cur) => ({ ...cur, ended: true }));
				continue;
			}
			const g = await gradeStored(chatId, u.toolCallId);
			if (!g.ok && g.refused) patchResult(chatId, u.toolCallId, (cur) => ({ ...cur, ended: true }));
			else if (!g.ok) return failedResponse(g.error);
		}
		return null;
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
		if (pending?.pose.iid) return Response.json({ toolCallId: pending.toolCallId, pose: pending.pose, posedAt: pending.posedAt });
		// A v1 pose has no item to grade against: it is closed unanswered.
		if (pending) saveTo(chatId, newConceptResult(pending.toolCallId, { pose: pending.pose, answer: "", conf: 50, secs: 0, hints: 0, failures: 0, ended: true }));
		// An answer saved but never graded is graded before anything new is posed.
		const stuck = await settleUngraded(getChat(chatId)!.messages as LhMessage[]);
		if (stuck) return stuck;
		const skips = skipList(chatId);
		for (let tries = 0; tries < MAX_SKIPS; tries++) {
			const r = await runLearn(["next", ...[...skips].flatMap((id) => ["--exclude", id])]);
			if (!r.ok) return bad(r.error, 409);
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
			if (!card.item) {
				skips.add(card.id);
				continue;
			}
			const h = await readHeld(card.id, card.item);
			if (!h) return bad("could not read the concept", 409);
			// `next` records nothing in the CLI, so dropping the pose when a turn began meanwhile is safe.
			if (isTurnRunning(chatId)) return bad("a turn is running", 409);
			const toolCallId = `call_concept_${randomBytes(4).toString("hex")}`;
			const pose = poseOf(card, card.item);
			hold(toolCallId, h);
			const message = newConceptPose(toolCallId, pose);
			saveTo(chatId, message);
			return Response.json({ toolCallId, pose, posedAt: message.timestamp });
		}
		return bad("too many concepts without items", 409);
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
		const stuck = await settleUngraded(messages);
		if (stuck) return stuck;
		return Response.json({ graded: true, ...(await todayBlock().then((t) => (t ? { today: t } : {}))) });
	}
	if (typeof toolCallId !== "string" || !CALL_ID.test(toolCallId)) return bad("bad toolCallId");

	if (action === "answer" || action === "surrender") {
		if (isTurnRunning(chatId)) return bad("a turn is running", 409);
		if (pending?.toolCallId !== toolCallId) return bad("that card is not pending");
		const { secs } = body;
		if (typeof secs !== "number" || !(secs >= 0 && secs <= 3600)) return bad("bad secs");
		const hints = helped(pending.pose) ? 1 : 0;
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
		const hint = (await heldFor(toolCallId, pending.pose))?.item.hint;
		if (!hint) return bad("hint unavailable", 409);
		patchPose(chatId, toolCallId, (p) => ({ ...p, hint }));
		return Response.json({ hint });
	}

	if (action === "options") {
		if (pending?.toolCallId !== toolCallId) return bad("that card is not pending");
		if (pending.pose.options) return Response.json({ options: pending.pose.options });
		if (!pending.pose.hasOptions) return bad("no options", 409);
		const stored = (await heldFor(toolCallId, pending.pose))?.item.options;
		if (!stored?.length) return bad("no options", 409);
		const options = shuffled(stored);
		patchPose(chatId, toolCallId, (p) => ({ ...p, options }));
		return Response.json({ options });
	}

	if (action === "retry") {
		const u = ungradedConceptsOf(messages).find((r) => r.toolCallId === toolCallId);
		if (!u) return bad("nothing to retry", 409);
		if (u.details.failures >= PAUSE_AFTER_FAILURES) return bad("already retried", 409);
		return gradeResponse(toolCallId);
	}

	if (action === "flag") {
		const { reason } = body;
		if (typeof reason !== "string" || !FLAG_REASONS.includes(reason)) return bad("bad reason");
		if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > MAX_NOTE || /[\r\n]/.test(body.note))) return bad("bad note");
		const note = typeof body.note === "string" ? body.note.trim() : "";
		const result = messages.find((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === CONCEPT_TOOL) as { details?: ConceptResultDetails } | undefined;
		if (!result?.details?.graded) return bad("no graded card to flag");
		const { pose } = result.details;
		const r = await runLearn(["concept-flag", pose.id, "--reason", reason, ...(pose.iid ? ["--iid", pose.iid] : []), ...(note ? [`--note=${note}`] : [])]);
		if (!r.ok) return bad(r.error, 409);
		const voided = !!(r.json as { voided?: boolean }).voided;
		patchResult(chatId, toolCallId, (d) => ({ ...d, flagged: true, voided }));
		return Response.json({ ok: true, voided });
	}

	return bad("bad action");
}
