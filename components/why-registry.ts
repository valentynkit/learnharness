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

const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING

export function toggleLatestWhy(): boolean {
	let last: { entry: WhyEntry; el: Element } | null = null;
	for (const entry of entries) {
		const el = entry.el();
		if (!el) continue;
		if (!last || last.el.compareDocumentPosition(el) & FOLLOWING) last = { entry, el };
	}
	last?.entry.toggle();
	return last !== null;
}

function subscribe(fn: () => void): () => void {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

export function useHasWhy(): boolean {
	return useSyncExternalStore(subscribe, () => entries.size > 0, () => false);
}
