"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { fuzzyScore, isReviewChat, sectionOf } from "@/src/core";
import type { ChatListItem, Section } from "@/src/core";
import { cn } from "@/lib/utils";

/**
 * The sidebar's sections (Review design 2026-11-27 §10): Review (today's
 * chat and a History row), Practice, Learn, Archived. The headers are plain
 * text that fold their rows; they are parts of one list, never a filter.
 * `buildSidebarModel` is the pure shape (what is visible, in walk order);
 * `SidebarList` only draws it.
 */

export const FOLDS_KEY = "lh:sidebar-folds";
/** Rows shown per Practice/Learn section before `N older`. */
export const RECENT_LIMIT = 5;

const LABEL: Record<Section, string> = { review: "Review", practice: "Practice", learn: "Learn", archived: "Archived" };

/** `true` = folded. Absent = the section's default (only Archived starts folded). */
export type Folds = Partial<Record<Section, boolean>>;
export type Expanded = { practice?: boolean; learn?: boolean };

export function isFolded(folds: Folds, section: Section): boolean {
	return folds[section] ?? section === "archived";
}

export function readFolds(): Folds {
	try {
		const parsed = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? "null") as unknown;
		if (!parsed || typeof parsed !== "object") return {};
		const out: Folds = {};
		for (const s of ["review", "practice", "learn", "archived"] as const) {
			const v = (parsed as Record<string, unknown>)[s];
			if (typeof v === "boolean") out[s] = v;
		}
		return out;
	} catch {
		return {};
	}
}

function writeFolds(folds: Folds): void {
	try {
		localStorage.setItem(FOLDS_KEY, JSON.stringify(folds));
	} catch {}
}

/** Fold state, restored after mount so server and first client render agree. */
export function useSidebarFolds(): { folds: Folds; toggle: (section: Section) => void } {
	const [folds, setFolds] = useState<Folds>({});
	useEffect(() => setFolds(readFolds()), []);
	const toggle = useCallback((section: Section) => {
		setFolds((prev) => {
			const next = { ...prev, [section]: !isFolded(prev, section) };
			writeFolds(next);
			return next;
		});
	}, []);
	return { folds, toggle };
}

export type NavItem = { index: number } & (
	| { kind: "header"; section: Section }
	| { kind: "row"; chat: ChatListItem; tag?: string }
	| { kind: "history" }
	| { kind: "older"; section: "practice" | "learn"; count: number }
);
type NavDraft = NavItem extends infer T ? (T extends unknown ? Omit<T, "index"> : never) : never;

export interface SectionModel {
	id: Section;
	label: string;
	folded: boolean;
	/** The rows under the header; empty while folded. */
	items: NavItem[];
}

export interface SidebarModel {
	/** A query is active: flat results, no sections. */
	search: boolean;
	sections: SectionModel[];
	/** Every focusable entry in walk order: headers and visible rows, or the flat results. */
	nav: NavItem[];
}

export function buildSidebarModel(input: {
	chats: ChatListItem[];
	today: string;
	query: string;
	folds: Folds;
	expanded: Expanded;
}): SidebarModel {
	const { chats, today, folds, expanded } = input;
	const nav: NavItem[] = [];
	let next = 0;
	const stamp = (draft: NavDraft): NavItem => {
		const item = { ...draft, index: next++ } as NavItem;
		nav.push(item);
		return item;
	};

	const q = input.query.trim();
	if (q) {
		chats
			.map((c) => ({ c, score: fuzzyScore(q, c.title) }))
			.filter((r): r is { c: ChatListItem; score: number } => r.score !== null)
			.sort((a, b) => b.score - a.score)
			.forEach((r) => stamp({ kind: "row", chat: r.c, tag: LABEL[sectionOf(r.c, today)] }));
		return { search: true, sections: [], nav };
	}

	const bucket: Record<Section, ChatListItem[]> = { review: [], practice: [], learn: [], archived: [] };
	for (const c of chats) bucket[sectionOf(c, today)].push(c);

	const sections: SectionModel[] = [];
	for (const id of ["review", "practice", "learn", "archived"] as const) {
		const rows = bucket[id];
		if (id !== "review" && rows.length === 0) continue;
		const folded = isFolded(folds, id);
		const label = id === "archived" ? `${LABEL[id]} ${rows.length}` : LABEL[id];
		stamp({ kind: "header", section: id });
		const items: NavItem[] = [];
		if (!folded) {
			const limited = (id === "practice" || id === "learn") && !expanded[id] && rows.length > RECENT_LIMIT;
			for (const c of limited ? rows.slice(0, RECENT_LIMIT) : rows) items.push(stamp({ kind: "row", chat: c }));
			if (id === "review") items.push(stamp({ kind: "history" }));
			if (limited && (id === "practice" || id === "learn")) {
				items.push(stamp({ kind: "older", section: id, count: rows.length - RECENT_LIMIT }));
			}
		}
		sections.push({ id, label, folded, items });
	}
	return { search: false, sections, nav };
}

/** Today's Review chat, if one exists. */
export function todayReviewChat(chats: ChatListItem[], today: string): ChatListItem | undefined {
	return chats.find((c) => sectionOf(c, today) === "review");
}

/** The row menu's entry: review chats file themselves, so they get none. */
export function archiveActionOf(chat: ChatListItem): "archive" | "unarchive" | null {
	if (isReviewChat(chat)) return null;
	return chat.archived ? "unarchive" : "archive";
}

/** What Enter does on a walked entry. */
export function activateNavItem(
	item: NavItem,
	on: { open: (chat: ChatListItem) => void; toggle: (section: Section) => void; history: () => void; expand: (section: "practice" | "learn") => void },
): void {
	if (item.kind === "row") on.open(item.chat);
	else if (item.kind === "header") on.toggle(item.section);
	else if (item.kind === "history") on.history();
	else on.expand(item.section);
}

const ENTRY =
	"flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";

export function SidebarList({
	model,
	kbdIndex,
	onToggle,
	onExpand,
	onHistory,
	renderRow,
}: {
	model: SidebarModel;
	/** Search-walk highlight: an index into `model.nav`. */
	kbdIndex: number | null;
	onToggle: (section: Section) => void;
	onExpand: (section: "practice" | "learn") => void;
	onHistory: () => void;
	renderRow: (chat: ChatListItem, nav: { index: number; tag?: string; kbdSelected: boolean }) => React.ReactNode;
}) {
	const row = (item: Extract<NavItem, { kind: "row" }>) =>
		renderRow(item.chat, { index: item.index, tag: item.tag, kbdSelected: item.index === kbdIndex });
	const selected = (i: number) => i === kbdIndex && "bg-accent/60 ring-1 ring-border";

	// ↑/↓ on a focused entry move to the neighbouring one; folded sections have
	// no rows in the DOM, so they are skipped. Enter is the entry's own click.
	const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
		if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
		if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
		const from = (e.target as HTMLElement).closest?.("[data-nav]");
		if (!from) return;
		const to = Number(from.getAttribute("data-nav")) + (e.key === "ArrowDown" ? 1 : -1);
		const el = e.currentTarget.querySelector<HTMLElement>(`[data-nav="${to}"]`);
		e.preventDefault();
		el?.focus();
	};

	if (model.search) {
		return (
			<div onKeyDown={onKeyDown}>
				{model.nav.map((item) => (item.kind === "row" ? row(item) : null))}
			</div>
		);
	}
	return (
		<div onKeyDown={onKeyDown}>
			{model.sections.map((s) => {
				const header = model.nav.find((i) => i.kind === "header" && i.section === s.id)!;
				return (
					<section key={s.id} className="mb-1">
						<button
							type="button"
							data-testid="section-header"
							data-section={s.id}
							data-nav={header.index}
							aria-expanded={!s.folded}
							onClick={() => onToggle(s.id)}
							className={cn(ENTRY, "uppercase tracking-widest text-muted-foreground/70", selected(header.index))}
						>
							{s.folded ? <ChevronRightIcon className="size-3" /> : <ChevronDownIcon className="size-3" />}
							{s.label}
						</button>
						{s.items.map((item) =>
							item.kind === "row" ? (
								row(item)
							) : item.kind === "history" ? (
								<button
									key="history"
									type="button"
									data-testid="history-row"
									data-nav={item.index}
									onClick={onHistory}
									className={cn(ENTRY, "px-3", selected(item.index))}
								>
									History
								</button>
							) : item.kind === "older" ? (
								<button
									key={`older-${item.section}`}
									type="button"
									data-testid="older-row"
									data-nav={item.index}
									onClick={() => onExpand(item.section)}
									className={cn(ENTRY, "px-3", selected(item.index))}
								>
									{item.count} older
								</button>
							) : null,
						)}
					</section>
				);
			})}
		</div>
	);
}
