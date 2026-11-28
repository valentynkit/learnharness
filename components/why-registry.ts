"use client";

import { useSyncExternalStore } from "react";

/** Every answered card on the page, so `w` can toggle the Why of the newest one (the last in
 *  document order) and do nothing when that card has none. Module scope, one per page load,
 *  like the ⌘T thinking store. */
interface CardEntry {
	el: () => Element | null;
	/** Absent when the card has no Why (ask, explain, a check without an explanation). */
	toggle?: () => void;
}

const entries = new Set<CardEntry>();
const listeners = new Set<() => void>();
const emit = () => {
	for (const l of listeners) l();
};

export function registerWhy(entry: CardEntry): () => void {
	entries.add(entry);
	emit();
	return () => {
		entries.delete(entry);
		emit();
	};
}

/** Marks an answered card's root so document order comes from the page itself. */
export const WHY_ATTR = "data-why";

function latest(): CardEntry | null {
	if (typeof document === "undefined") return null;
	const byEl = new Map<Element, CardEntry>();
	for (const entry of entries) {
		const el = entry.el();
		if (el) byEl.set(el, entry);
	}
	const nodes = document.querySelectorAll(`[${WHY_ATTR}]`);
	for (let i = nodes.length - 1; i >= 0; i--) {
		const entry = byEl.get(nodes[i]!);
		if (entry) return entry;
	}
	return null;
}

export function toggleLatestWhy(): boolean {
	const entry = latest();
	if (!entry?.toggle) return false;
	entry.toggle();
	return true;
}

function subscribe(fn: () => void): () => void {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

/** True when the newest answered card has a Why for `w` to toggle. */
export function useHasWhy(): boolean {
	return useSyncExternalStore(subscribe, () => !!latest()?.toggle, () => false);
}
