"use client";

import { useEffect, useRef } from "react";
import { dockKey, isTypingSurface, type RevealKey } from "@/src/core";
import { FooterKeys, Key } from "./key-hint";

/** Binds every shown reveal key on the window; `blocked` stands it down behind a layer of the dock's own. */
export function useRevealKeys(keys: RevealKey[], opts: { blocked?: boolean } = {}): void {
	const ref = useRef({ keys, blocked: !!opts.blocked });
	ref.current = { keys, blocked: !!opts.blocked };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (ref.current.blocked) return;
			const k = dockKey(e);
			if (k === null) return;
			if (e.metaKey || e.ctrlKey || e.altKey || isTypingSurface(e)) return;
			// A control that takes its own Enter (Retry, the flag reasons) keeps it.
			if (k === "Enter" && (e.target as Element | null)?.closest?.("[data-own-enter]")) return;
			const hit = ref.current.keys.find((x) => x.k === k && x.show);
			if (!hit) return;
			hit.run();
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}

/** The reveal's footer: the listed keys, the deck switch as its own button, then stop. */
export function RevealFooter({ keys, testId, switchTestId }: { keys: RevealKey[]; testId: string; switchTestId: string }) {
	const listed = keys.filter((x) => x.show && x.listed);
	const sw = keys.find((x) => x.k === "d" && x.show);
	const stop = listed.find((x) => x.k === "q");
	return (
		<div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-ui text-xs text-muted-foreground" data-testid={testId}>
			<FooterKeys keys={listed.filter((x) => x.k !== "q")} />
			{sw && (
				<button type="button" data-testid={switchTestId} onClick={sw.run} className="hover:text-foreground">
					<Key k="d" /> {sw.label}
				</button>
			)}
			{stop && <FooterKeys keys={[stop]} />}
		</div>
	);
}
