"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flashDeckOpen, pendingFlashOf, revealedFlashOf } from "@/src/core";
import type { ChatInput } from "@/src/core";

type NativeMessages = Parameters<typeof pendingFlashOf>[0];

async function call(body: Record<string, unknown>): Promise<string | null> {
	try {
		const res = await fetch("/api/flash", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		if (res.ok) return null;
		const j = (await res.json().catch(() => ({}))) as { error?: string };
		return j.error ?? "flash failed";
	} catch {
		return "flash failed";
	}
}

/** The flash deck's seams in a practice chat: dock state, next/end, the `flash` text intercept. */
export function useFlash(opts: { chatId: string; practice: boolean; nativeMessages: NativeMessages; send: (input: ChatInput) => unknown; busy?: boolean }) {
	const { chatId, practice, nativeMessages, send, busy = false } = opts;
	const pending = practice ? pendingFlashOf(nativeMessages) : null;
	const revealed = practice ? revealedFlashOf(nativeMessages) : null;
	const deckOpen = practice && flashDeckOpen(nativeMessages);
	const [notice, setNotice] = useState("");

	const inflight = useRef(false);
	const act = useCallback(
		async (action: "next" | "end") => {
			if (inflight.current) return;
			inflight.current = true;
			try {
				setNotice((await call({ chatId, action })) ?? "");
			} finally {
				inflight.current = false;
			}
		},
		[chatId],
	);

	// A confident miss is probed once, and only for a card answered in this mount.
	const seenPending = useRef(new Set<string>());
	const probed = useRef(new Set<string>());
	if (pending) seenPending.current.add(pending.toolCallId);
	const sendRef = useRef(send);
	sendRef.current = send;
	const revealedId = revealed?.toolCallId;
	const miss = revealed?.details.answer && !revealed.details.answer.correct && revealed.details.conf === 100;
	useEffect(() => {
		if (!revealedId || !miss || !seenPending.current.has(revealedId) || probed.current.has(revealedId)) return;
		probed.current.add(revealedId);
		void sendRef.current({ type: "flash-context", toolCallId: revealedId, ask: "confident-error" });
	}, [revealedId, miss]);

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
		next: () => act("next"),
		end: () => act("end"),
		ask: (ask: "explain" | "similar") => {
			if (!revealed || busy || inflight.current) return;
			inflight.current = true;
			void Promise.resolve(send({ type: "flash-context", toolCallId: revealed.toolCallId, ask })).finally(() => {
				inflight.current = false;
			});
		},
		intercept,
	};
}
