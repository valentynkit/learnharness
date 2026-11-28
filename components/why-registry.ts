"use client";

import { useSyncExternalStore } from "react";

/** The Why folds mounted on the page, so `w` can toggle the newest one (the last in document
 *  order). Module scope, one per page load, like the ⌘T thinking store. */
interface WhyEntry {
	el: () => Element | null;
	toggle: () => void;
}

const entries = new Set<WhyEntry>();
const listeners = new Set<() => void>();
const emit = () => {
	for (const l of listeners) l();
};

export function registerWhy(entry: WhyEntry): () => void {
	entries.add(entry);
	emit();
	return () => {
		entries.delete(entry);
		emit();
	};
}

/** Marks a Why fold's element so document order comes from the page itself. */
export const WHY_ATTR = "data-why";

export function toggleLatestWhy(): boolean {
	if (typeof document === "undefined") return false;
	const byEl = new Map<Element, WhyEntry>();
	for (const entry of entries) {
		const el = entry.el();
		if (el) byEl.set(el, entry);
	}
	const nodes = document.querySelectorAll(`[${WHY_ATTR}]`);
	for (let i = nodes.length - 1; i >= 0; i--) {
		const entry = byEl.get(nodes[i]!);
		if (entry) {
			entry.toggle();
			return true;
		}
	}
	return false;
}

function subscribe(fn: () => void): () => void {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

export function useHasWhy(): boolean {
	return useSyncExternalStore(subscribe, () => entries.size > 0, () => false);
}
