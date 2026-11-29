"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CONFIDENT_ERROR_AT, activeProblemOf, firstDeckOf, flashDeckOpen, handoffOf, lastDeckOf, pendingFlashOf, pendingQuestionOf, revealedFlashOf, ungradedConceptsOf } from "@/src/core";
import { CONCEPTS_ENABLED } from "@/components/review-progress";
import { conceptCall, useConcepts } from "@/components/use-concepts";
import type { CardAsk, CardDeck, ChatInput, Resume, TodayBlock } from "@/src/core";

type NativeMessages = Parameters<typeof pendingFlashOf>[0];

async function call(body: Record<string, unknown>): Promise<string | null> {
	try {
		const res = await fetch("/api/flash", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		if (res.ok) {
			const j = (await res.json().catch(() => ({}))) as { end?: unknown };
			return body.action === "next" && j.end === null ? "Review: nothing due" : null;
		}
		const j = (await res.json().catch(() => ({}))) as { error?: string };
		return j.error ?? "flash failed";
	} catch {
		return "flash failed";
	}
}

/** The flash deck's seams in a practice chat: dock state, next/end, the `flash` text intercept. */
export function useFlash(opts: { chatId: string; practice: boolean; nativeMessages: NativeMessages; send: (input: ChatInput) => unknown; busy?: boolean; review?: boolean; autoStart?: boolean; conceptsEnabled?: boolean }) {
	const { chatId, practice, nativeMessages, send, busy = false, review = false, autoStart = false, conceptsEnabled = CONCEPTS_ENABLED } = opts;
	const concepts = useConcepts({ chatId, nativeMessages, enabled: practice && review && conceptsEnabled });
	const pending = practice ? pendingFlashOf(nativeMessages) : null;
	const revealed = practice ? revealedFlashOf(nativeMessages) : null;
	const flashOpen = practice && flashDeckOpen(nativeMessages);
	const deckOpen = flashOpen || concepts.deckOpen;
	const [flashNotice, setNotice] = useState("");
	const notice = flashNotice || concepts.notice;
	// The last message changing means the record moved on; an old notice no longer applies.
	const recordKey = `${nativeMessages.length}:${(nativeMessages[nativeMessages.length - 1] as { id?: string } | undefined)?.id ?? ""}`;
	useEffect(() => setNotice(""), [recordKey]);

	// A Review chat shows the CLI's numbers: loaded on mount and when the record moves, replaced by each answer's block.
	const [today, setToday] = useState<TodayBlock | null>(null);
	const [todayError, setTodayError] = useState("");
	useEffect(() => {
		if (!review) return;
		let live = true;
		fetch("/api/today", { cache: "no-store" })
			.then(async (res) => ({ ok: res.ok, json: (await res.json().catch(() => ({}))) as TodayBlock & { error?: string } }))
			.then(({ ok, json }) => {
				if (!live) return;
				if (ok) {
					setToday(json);
					setTodayError("");
				} else setTodayError(json.error ?? "the learn CLI failed");
			})
			.catch(() => live && setTodayError("the learn CLI failed"));
		return () => {
			live = false;
		};
	}, [review, recordKey]);

	const inflight = useRef(false);
	// Releasing re-renders so an effect that was told to wait can run again.
	const [released, setTick] = useState(0);
	const release = useCallback(() => {
		inflight.current = false;
		setTick((t) => t + 1);
	}, []);
	const [loadingNext, setLoadingNext] = useState(false);
	const act = useCallback(
		async (action: "next" | "end") => {
			if (inflight.current) return;
			inflight.current = true;
			if (action === "next") setLoadingNext(true);
			try {
				setNotice((await call({ chatId, action })) ?? "");
			} finally {
				setLoadingNext(false);
				release();
			}
		},
		[chatId, release],
	);

	// Start review opens the chat with ?start=1: serve the first card once and drop the param.
	// With Concepts on: grade any saved answer first, then serve the first deck still in its plan.
	const autoStarted = useRef(false);
	const messagesRef = useRef(nativeMessages);
	messagesRef.current = nativeMessages;
	useEffect(() => {
		if (!autoStart || !practice || autoStarted.current) return;
		autoStarted.current = true;
		if (!(review && conceptsEnabled)) void act("next");
		else {
			void (async () => {
				if (ungradedConceptsOf(messagesRef.current as never).length > 0) await conceptCall({ chatId, action: "retry" });
				let deck: "problems" | "concepts" = "problems";
				try {
					const res = await fetch("/api/today", { cache: "no-store" });
					if (res.ok) deck = firstDeckOf((await res.json()) as TodayBlock, true);
				} catch {
					// the CLI is out: Problems reports it
				}
				if (deck === "concepts") await concepts.next();
				else await act("next");
			})();
		}
		try {
			const url = new URL(window.location.href);
			url.searchParams.delete("start");
			window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
		} catch {
			// a missing history API leaves the param; the card is already served
		}
	}, [autoStart, practice, act, review, conceptsEnabled, chatId, concepts]);

	// A confident miss is probed once, and only for a card answered in this mount.
	const seenPending = useRef(new Set<string>());
	const probed = useRef(new Set<string>());
	const retried = useRef(new Set<string>());
	if (pending) seenPending.current.add(pending.toolCallId);
	const sendRef = useRef(send);
	sendRef.current = send;
	const revealedId = revealed?.toolCallId;
	const miss = revealed?.details.answer && !revealed.details.answer.correct && revealed.details.conf >= CONFIDENT_ERROR_AT;
	useEffect(() => {
		if (!revealedId || !miss || !seenPending.current.has(revealedId) || probed.current.has(revealedId)) return;
		if (inflight.current) return; // release re-runs this effect
		probed.current.add(revealedId);
		inflight.current = true;
		void Promise.resolve(sendRef.current({ type: "card-context", deck: "problems", toolCallId: revealedId, ask: "confident-error" }))
			.then((accepted) => {
				// A refused send (a turn was running) is tried once more; the next release re-runs the effect.
				if (accepted === false && !retried.current.has(revealedId)) {
					retried.current.add(revealedId);
					probed.current.delete(revealedId);
				}
			})
			.finally(release);
	}, [revealedId, miss, release, released]);

	// Enter while an agent turn runs waits for the reply, then asks for the next card.
	const [queued, setQueued] = useState<false | "next" | "switch" | "handoff" | "end">(false);
	const handoffRef = useRef<() => void>(() => {});
	const switchRef = useRef<() => void>(() => {});
	switchRef.current = () => void (concepts.owns || lastDeckOf(nativeMessages as never) === "concepts" ? act("next") : concepts.next());
	useEffect(() => {
		if (!queued) return;
		if (!deckOpen) return setQueued(false);
		if (busy || inflight.current) return;
		// The reply posed something he must answer first: next would be refused, so the queue gives up.
		if (pendingQuestionOf(nativeMessages as never) || activeProblemOf(nativeMessages as never)) return setQueued(false);
		// A revealed card is answered, so next is valid behind it; only an unanswered card blocks.
		if (pending || concepts.pending) return;
		setQueued(false);
		if (queued === "switch") return switchRef.current();
		if (queued === "handoff") return handoffRef.current();
		if (queued === "end") return void concepts.end();
		void (lastDeckOf(nativeMessages as never) === "concepts" ? concepts.next() : act("next"));
	}, [queued, busy, deckOpen, pending, revealed, act, released, nativeMessages]);

	/** True when the text was the `flash` command (handled here). */
	const intercept = useCallback(
		(text: string) => {
			if (!practice || text.trim().toLowerCase() !== "flash") return false;
			void act("next");
			return true;
		},
		[practice, act],
	);

	const handoff = () => {
		const h = today ? handoffOf(today, conceptsEnabled) : null;
		if (h?.concepts) void concepts.next();
		else void act("end");
	};
	handoffRef.current = handoff;
	/** One step-out for both decks, behind one in-flight guard. */
	const askAbout = (deck: CardDeck, toolCallId: string, ask: CardAsk) => {
		if (busy || inflight.current) return;
		inflight.current = true;
		// `code` first saves his crate source on the result, so the context carries it.
		const ready = deck === "problems" && ask === "code" ? call({ chatId, action: "code", toolCallId }) : Promise.resolve(null);
		void ready.then(() => send({ type: "card-context", deck, toolCallId, ask })).finally(release);
	};
	const requestNext = () => (busy ? setQueued("next") : void (lastDeckOf(nativeMessages as never) === "concepts" ? concepts.next() : act("next")));

	return {
		pending,
		revealed,
		deckOpen,
		owns: !!pending || !!revealed || concepts.owns,
		concepts,
		/** The deck the card on screen belongs to. */
		activeDeck: (concepts.owns || (!pending && !revealed && lastDeckOf(nativeMessages as never) === "concepts") ? "concepts" : "problems") as "problems" | "concepts",
		/** Enter at the Problems hand-off: start Concepts when it is offered, else finish. */
		handoff,
		/** `d`: serve the next card of the other deck. */
		switchDeck: () => switchRef.current(),
		/** `d` or Enter past the plan: switch now, or after the running turn's reply. */
		requestSwitch: () => (busy ? setQueued("switch") : switchRef.current()),
		/** Stop: the deck whose card is on screen. */
		endActive: () => (concepts.owns ? concepts.end() : act("end")),
		notice,
		today,
		todayError,
		setToday,
		queued: queued !== false,
		/** A next card is being fetched. */
		loadingNext,
		/** Enter on an open deck: next now, or after the running turn's reply. */
		requestNext,
		next: () => act("next"),
		end: () => act("end"),
		/** The way back (`resumeOf`): what the back button and Enter on an empty composer do. */
		resumeNow: (r: Resume) => {
			if (r.go === "next") return requestNext();
			if (r.go === "switch") return busy ? setQueued("switch") : switchRef.current();
			if (r.go === "handoff") return busy ? setQueued("handoff") : void handoff();
			if (r.go === "end") return busy ? setQueued("end") : void concepts.end();
			if (busy) return;
			void send({ type: "next" });
		},
		ask: (ask: "explain" | "similar" | "code") => {
			if (revealed) askAbout("problems", revealed.toolCallId, ask);
		},
		/** `e` on a revealed concept card: step out to talk about it (spec learning 2026-11-29). */
		explainConcept: () => {
			if (concepts.revealed) askAbout("concepts", concepts.revealed.toolCallId, "explain");
		},
		intercept,
	};
}
