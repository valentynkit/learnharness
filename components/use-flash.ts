"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flashDeckOpen, pendingFlashOf, revealedFlashOf } from "@/src/core";
import type { ChatInput, TodayBlock } from "@/src/core";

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
export function useFlash(opts: { chatId: string; practice: boolean; nativeMessages: NativeMessages; send: (input: ChatInput) => unknown; busy?: boolean; review?: boolean; autoStart?: boolean }) {
	const { chatId, practice, nativeMessages, send, busy = false, review = false, autoStart = false } = opts;
	const pending = practice ? pendingFlashOf(nativeMessages) : null;
	const revealed = practice ? revealedFlashOf(nativeMessages) : null;
	const deckOpen = practice && flashDeckOpen(nativeMessages);
	const [notice, setNotice] = useState("");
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
	const act = useCallback(
		async (action: "next" | "end") => {
			if (inflight.current) return;
			inflight.current = true;
			try {
				setNotice((await call({ chatId, action })) ?? "");
			} finally {
				release();
			}
		},
		[chatId, release],
	);

	// Start review opens the chat with ?start=1: serve the first card once and drop the param.
	const autoStarted = useRef(false);
	useEffect(() => {
		if (!autoStart || !practice || autoStarted.current) return;
		autoStarted.current = true;
		void act("next");
		try {
			const url = new URL(window.location.href);
			url.searchParams.delete("start");
			window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
		} catch {
			// a missing history API leaves the param; the card is already served
		}
	}, [autoStart, practice, act]);

	// A confident miss is probed once, and only for a card answered in this mount.
	const seenPending = useRef(new Set<string>());
	const probed = useRef(new Set<string>());
	const retried = useRef(new Set<string>());
	if (pending) seenPending.current.add(pending.toolCallId);
	const sendRef = useRef(send);
	sendRef.current = send;
	const revealedId = revealed?.toolCallId;
	const miss = revealed?.details.answer && !revealed.details.answer.correct && revealed.details.conf === 100;
	useEffect(() => {
		if (!revealedId || !miss || !seenPending.current.has(revealedId) || probed.current.has(revealedId)) return;
		if (inflight.current) return; // release re-runs this effect
		probed.current.add(revealedId);
		inflight.current = true;
		void Promise.resolve(sendRef.current({ type: "flash-context", toolCallId: revealedId, ask: "confident-error" }))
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
	const [queued, setQueued] = useState(false);
	useEffect(() => {
		if (!queued) return;
		if (!deckOpen) return setQueued(false);
		if (busy || pending || revealed || inflight.current) return;
		setQueued(false);
		void act("next");
	}, [queued, busy, deckOpen, pending, revealed, act, released]);

	/** True when the text was the `flash` command (handled here). */
	const intercept = useCallback(
		(text: string) => {
			if (!practice || text.trim().toLowerCase() !== "flash") return false;
			void act("next");
			return true;
		},
		[practice, act],
	);

	return {
		pending,
		revealed,
		deckOpen,
		owns: !!pending || !!revealed,
		notice,
		today,
		todayError,
		setToday,
		queued,
		/** Enter on an open deck: next now, or after the running turn's reply. */
		requestNext: () => (busy ? setQueued(true) : void act("next")),
		next: () => act("next"),
		end: () => act("end"),
		ask: (ask: "explain" | "similar" | "code") => {
			if (!revealed || busy || inflight.current) return;
			inflight.current = true;
			const toolCallId = revealed.toolCallId;
			// `code` first saves his crate source on the result, so the context carries it.
			const ready = ask === "code" ? call({ chatId, action: "code", toolCallId }) : Promise.resolve(null);
			void ready.then(() => send({ type: "flash-context", toolCallId, ask })).finally(release);
		},
		intercept,
	};
}
