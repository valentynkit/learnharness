"use client";

import { useCallback, useRef, useState } from "react";
import { conceptDeckOpen, pendingConceptOf, revealedConceptOf, type LhMessage } from "@/src/core";

type NativeMessages = readonly LhMessage[];

export async function conceptCall(body: Record<string, unknown>): Promise<{ ok: boolean; json: Record<string, unknown> }> {
	try {
		const res = await fetch("/api/concepts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		return { ok: res.ok, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
	} catch {
		return { ok: false, json: { error: "network error" } };
	}
}

/** The Concepts deck's seams in a Review chat: dock state, next, end, settle. */
export function useConcepts(opts: { chatId: string; nativeMessages: NativeMessages; enabled: boolean }) {
	const { chatId, nativeMessages, enabled } = opts;
	const pending = enabled ? pendingConceptOf(nativeMessages) : null;
	const revealed = enabled ? revealedConceptOf(nativeMessages) : null;
	const deckOpen = enabled && conceptDeckOpen(nativeMessages);
	const [notice, setNotice] = useState("");
	const inflight = useRef(false);

	const run = useCallback(
		async (action: "next" | "end" | "retry") => {
			if (inflight.current) return;
			inflight.current = true;
			try {
				const r = await conceptCall({ chatId, action });
				if (!r.ok) setNotice(String(r.json.error ?? "concepts failed"));
				else if (r.json.end === null) setNotice("Review: nothing due");
				else if (r.json.failed || r.json.paused) setNotice("grader unavailable");
				else setNotice(typeof r.json.notice === "string" ? r.json.notice : "");
			} finally {
				inflight.current = false;
			}
		},
		[chatId],
	);

	return {
		pending,
		revealed,
		deckOpen,
		owns: !!pending || !!revealed,
		notice,
		clearNotice: () => setNotice(""),
		next: () => run("next"),
		end: () => run("end"),
		/** Grades every saved answer that has no grade yet (the next Start does this first). */
		settle: () => run("retry"),
	};
}
