/**
 * /api/flash: the flash deck inside a practice chat. The learn CLI owns the
 * cards and the schedule; this route appends poses, results and markers to
 * the record without waking the agent.
 */
import {
	awayBefore,
	CONFIDENCE_STOPS,
	activeProblemOf,
	emit,
	flashRunStats,
	hasUnresolvedQuestion,
	isReviewChat,
	newFlashEndMarker,
	newFlashPose,
	newFlashResult,
	pendingConceptOf,
	pendingFlashOf,
	summaryOf,
	type FlashAnswer,
	type FlashItem,
	type FlashResultDetails,
	type TodayBlock,
} from "@/src/core";
import { exclusiveFlash, flashNoteInput, getChat, isTurnRunning, judgeFlashRecall, runFlash, runLearn, scheduleNote, stores } from "@/src/server";

export const dynamic = "force-dynamic";

const MAX_TEXT = 300;
const CALL_ID = /^call_flash_[0-9a-f]{8}$/;
const RECALLS = new Set(["right", "partial", "wrong", "none", "ungraded"]);

// CLI refusals that mean the card in the record no longer matches the learning data.
const STALE = /stale card|already answered today|unknown (tell|problem|concept)|--recall is for recall tells|a recall tell needs --recall/;

const bad = (error: string, status = 400) => Response.json({ error }, { status });

/** A one-line string up to MAX_TEXT chars, or undefined when absent; null when invalid. */
function line(v: unknown): string | undefined | null {
	if (v === undefined || v === null) return undefined;
	if (typeof v !== "string" || v.length > MAX_TEXT || /[\r\n]/.test(v)) return null;
	return v;
}

/** His typed answer: any length, any lines; undefined when absent, null when not a string. */
function answerText(v: unknown): string | undefined | null {
	if (v === undefined || v === null) return undefined;
	return typeof v === "string" ? v : null;
}

const stop = (v: unknown): v is number => typeof v === "number" && CONFIDENCE_STOPS.includes(v);

export async function GET() {
	const r = await runFlash(["peek"]);
	const minutes = r.ok ? (r.json as { minutes?: unknown }).minutes : 0;
	return Response.json({ minutes: typeof minutes === "number" ? minutes : 0 });
}

export async function POST(req: Request) {
	if (!process.env.LH_QUEUE_CMD) return bad("read-only", 501);
	const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body !== "object") return bad("bad json");
	// `recall` writes nothing; every other action reads the record only after the one before it saved.
	return body.action === "recall" ? handle(body) : exclusiveFlash(() => handle(body));
}

async function handle(body: Record<string, unknown>): Promise<Response> {
	const { chatId, action } = body;
	if (typeof chatId !== "string") return bad("bad chatId");
	const chat = getChat(chatId);
	if (!chat) return bad("Unknown chat", 404);
	if (chat.kind !== "practice") return bad("flash runs in practice chats only");

	// Appends to the record as it is now: the CLI call that came first may have outlived other writers.
	const save = (...appends: Parameters<typeof stores.chatStore.saveMessages>[1]) => {
		const fresh = getChat(chatId);
		if (!fresh) return;
		stores.chatStore.saveMessages(chatId, [...fresh.messages, ...appends]);
		emit("record-changed", { chatId });
	};
	/** Closes a card the CLI no longer recognises, so the dock can ask for the next one. */
	const endStale = (card: { toolCallId: string; item: FlashItem }) => {
		if (pendingFlashOf(getChat(chatId)?.messages ?? [])?.toolCallId !== card.toolCallId) return;
		save(newFlashResult(card.toolCallId, { item: card.item, picks: [], dontKnow: false, conf: 50, secs: 0, ended: true }));
	};
	const pending = pendingFlashOf(chat.messages);
	/** The closing marker; a Review chat keeps the day's numbers on it (a failing CLI leaves the plain one). */
	const endMarker = async (items: number, minutes: number) => {
		if (!isReviewChat(chat)) return newFlashEndMarker(items, minutes);
		const r = await runLearn(["today", "--json"]);
		return newFlashEndMarker(items, minutes, r.ok ? summaryOf(r.json as TodayBlock) : undefined);
	};

	if (action === "next") {
		if (isTurnRunning(chatId)) return bad("a turn is running", 409);
		if (activeProblemOf(chat.messages)) return bad("finish or dismiss the problem first", 409);
		if (hasUnresolvedQuestion(chat.messages)) return bad("answer the question first", 409);
		if (pendingConceptOf(chat.messages)) return bad("answer the concept card first", 409);
		if (pending) return Response.json({ item: pending.item });
		const r = await runFlash(["next"]);
		if (!r.ok) return bad(r.error, 409);
		const item = (r.json as { item?: FlashItem | null }).item;
		if (item) {
			// `next` records nothing in the CLI, so dropping the pose when a turn began meanwhile is safe.
			if (isTurnRunning(chatId)) return bad("a turn is running", 409);
			save(newFlashPose(item));
			return Response.json({ item });
		}
		const stats = flashRunStats(chat.messages);
		if (stats.items === 0) return Response.json({ end: null });
		save(await endMarker(stats.items, stats.minutes));
		return Response.json({ end: stats });
	}

	if (action === "end") {
		if (isTurnRunning(chatId)) return bad("a turn is running", 409);
		const appends: Parameters<typeof save> = [];
		let messages = chat.messages;
		if (pending) {
			const ended = newFlashResult(pending.toolCallId, { item: pending.item, picks: [], dontKnow: false, conf: 50, secs: 0, ended: true });
			appends.push(ended);
			messages = [...messages, ended];
		}
		const stats = flashRunStats(messages);
		if (!pending && stats.items === 0) return Response.json({ end: null });
		appends.push(await endMarker(stats.items, stats.minutes));
		save(...appends);
		return Response.json({ end: stats });
	}

	const toolCallId = body.toolCallId;
	if (typeof toolCallId !== "string" || !CALL_ID.test(toolCallId)) return bad("bad toolCallId");

	if (action === "recall") {
		const said = answerText(body.said)?.trim();
		if (!said) return bad("type an answer, or pick No idea");
		const card = pending?.toolCallId === toolCallId ? pending : null;
		if (!card) return bad("that card is not pending");
		const token = card.item.token;
		const r = await runFlash(["recall", "--token", token, "--said", said]);
		if (!r.ok) {
			if (!STALE.test(r.error)) return bad(r.error, 409);
			await exclusiveFlash(async () => endStale(card));
			return Response.json({ stale: true });
		}
		const recall = (r.json as { recall?: string }).recall;
		if (recall === "none") return Response.json({ recall });
		const input = await runFlash(["judge-input", "--token", token]);
		if (!input.ok) return bad(input.error, 409);
		const verdict = await judgeFlashRecall(input.json as never, said);
		if (verdict) return Response.json(verdict.verdict === "right" ? { recall: "right", why: verdict.why } : { recall: verdict.verdict });
		// the keyword match alone passes reversed-role answers, so it only stands in when the judge is out
		return Response.json({ recall: recall === "right" ? "right" : "ungraded", fallback: true });
	}

	if (action === "answer") {
		if (isTurnRunning(chatId)) return bad("a turn is running", 409);
		const { picks, dontKnow, conf, secs, confRecall } = body;
		const said = answerText(body.said);
		const recallWhy = line(body.recallWhy);
		if (!Array.isArray(picks) || !picks.every((p) => Number.isInteger(p) && p >= 1 && p <= 9) || new Set(picks).size !== picks.length) return bad("bad picks");
		if (typeof dontKnow !== "boolean") return bad("bad dontKnow");
		if (!stop(conf)) return bad("bad conf");
		if (confRecall !== undefined && !stop(confRecall)) return bad("bad confRecall");
		if (typeof secs !== "number" || !(secs >= 0 && secs <= 3600)) return bad("bad secs");
		if (said === null || recallWhy === null) return bad("bad text");
		if (body.recall !== undefined && (typeof body.recall !== "string" || !RECALLS.has(body.recall))) return bad("bad recall");
		if (pending?.toolCallId !== toolCallId) return bad("that card is not pending");

		const args = ["answer", "--token", pending.item.token];
		for (const p of picks as number[]) args.push(`--choice=${p}`);
		if (dontKnow) args.push("--dont-know");
		args.push(`--conf=${conf}`, `--secs=${secs}`);
		if (said) args.push("--said", said);
		if (body.recall !== undefined) args.push(`--recall=${body.recall as string}`);
		if (recallWhy) args.push("--recall-why", recallWhy);
		if (confRecall !== undefined) args.push(`--conf-recall=${confRecall}`);
		const away = awayBefore(chat.messages, pending.toolCallId, "problems");
		if (away > 0) args.push(`--away=${away}`);
		const r = await runFlash(args);
		if (!r.ok) {
			if (!STALE.test(r.error)) return bad(r.error, 409);
			endStale(pending);
			return Response.json({ stale: true });
		}
		// The CLI also returns the day's block; it rides the response, not the saved result.
		const { today, ...answer } = r.json as FlashAnswer & { today?: TodayBlock };
		const details: FlashResultDetails = {
			item: pending.item,
			answer,
			picks: picks as number[],
			dontKnow,
			conf,
			secs,
			...(said ? { said } : {}),
			...(body.recall !== undefined ? { recall: body.recall as string } : {}),
			...(recallWhy ? { recallWhy } : {}),
			...(confRecall !== undefined ? { confRecall } : {}),
		};
		save(newFlashResult(toolCallId, details));
		const noteInput = flashNoteInput(details);
		if (noteInput) void scheduleNote({ chatId, toolCallId, toolName: "flash", ref: { token: pending.item.token }, input: noteInput });
		return Response.json(today ? { answer, today } : { answer });
	}

	if (action === "flag") {
		const note = line(body.note);
		if (!note) return bad("bad note");
		const idx = chat.messages.findIndex((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === "flash");
		if (idx < 0) return bad("no such card result");
		const result = chat.messages[idx] as ReturnType<typeof newFlashResult>;
		const details = result.details as unknown as FlashResultDetails;
		const r = await runFlash(["flag", "--token", details.item.token, "--note", note]);
		if (!r.ok) return bad(r.error, 409);
		const fresh = getChat(chatId);
		const at = fresh?.messages.findIndex((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === "flash") ?? -1;
		if (fresh && at >= 0) {
			const next = [...fresh.messages];
			// The fresh record's details: a note may have landed while the CLI ran.
			next[at] = { ...next[at]!, details: { ...((next[at] as { details?: object }).details ?? details), flagged: true } as never } as never;
			stores.chatStore.saveMessages(chatId, next);
			emit("record-changed", { chatId });
		}
		return Response.json({ ok: true });
	}

	if (action === "code") {
		const idx = chat.messages.findIndex((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === "flash");
		if (idx < 0) return bad("no such card result");
		const details = (chat.messages[idx] as ReturnType<typeof newFlashResult>).details as unknown as FlashResultDetails;
		const r = await runFlash(["code", "--token", details.item.token]);
		// No crate source is not an error: the agent is told and explains without it.
		if (!r.ok) return Response.json({ ok: false });
		const { crate, source, truncated } = r.json as { crate: string; source: string; truncated: boolean };
		const fresh = getChat(chatId);
		const at = fresh?.messages.findIndex((m) => m.role === "toolResult" && m.toolCallId === toolCallId && m.toolName === "flash") ?? -1;
		if (fresh && at >= 0) {
			const next = [...fresh.messages];
			const cur = (next[at] as ReturnType<typeof newFlashResult>).details as unknown as FlashResultDetails;
			next[at] = { ...next[at]!, details: { ...cur, code: { crate, source, truncated } } as never } as never;
			stores.chatStore.saveMessages(chatId, next);
			emit("record-changed", { chatId });
		}
		return Response.json({ ok: true });
	}

	return bad("bad action");
}
