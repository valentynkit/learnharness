import React, { act, useState } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import {
	FOLDS_KEY,
	activateNavItem,
	SidebarList,
	archiveActionOf,
	buildSidebarModel,
	readFolds,
	todayReviewChat,
	useSidebarFolds,
	type NavItem,
} from "../components/sidebar-sections.tsx";
import { SessionRow } from "../components/sidebar.tsx";
import { KEYBOARD_ACTIONS, actionForBinding } from "../src/core/keyboard.ts";
import type { ChatListItem } from "../src/core/index.ts";

const dom = parseHTML("<html><body></body></html>");
const store = new Map<string, string>();
const localStorageShim = {
	getItem: (k: string) => store.get(k) ?? null,
	setItem: (k: string, v: string) => void store.set(k, v),
	removeItem: (k: string) => void store.delete(k),
};
Object.assign(globalThis, {
	window: dom.window,
	document: dom.document,
	Element: dom.window.Element,
	localStorage: localStorageShim,
	IS_REACT_ACT_ENVIRONMENT: true,
});
let focused: Element | undefined;
dom.window.HTMLElement.prototype.focus = function () { focused = this; };
dom.window.HTMLElement.prototype.scrollIntoView = function () {};

const TODAY = "2026-11-27";
let n = 0;
function chat(overrides: Partial<ChatListItem> = {}): ChatListItem {
	n++;
	return {
		id: `c${n}`,
		title: `Chat ${n}`,
		kind: "teach",
		createdAt: new Date(2026, 10, 20, 10, n).toISOString(),
		updatedAt: new Date(2026, 10, 20, 10, n).toISOString(),
		messageCount: 2,
		phase: "probe",
		pendingQuestion: false,
		pendingProblem: false,
		busy: false,
		compacting: false,
		...overrides,
	};
}
const todayReview = () =>
	chat({ title: "Review · Fri 27 Nov", kind: "practice", activity: "review", createdAt: new Date(2026, 10, 27, 9).toISOString() });
const pastReview = () =>
	chat({ title: "Review · Thu 26 Nov", kind: "practice", activity: "review", createdAt: new Date(2026, 10, 26, 9).toISOString() });
const many = (count: number, overrides: Partial<ChatListItem> = {}) =>
	Array.from({ length: count }, () => chat(overrides));

const ids = (items: NavItem[]) => items.map((i) => (i.kind === "row" ? i.chat.id : i.kind === "header" ? `#${i.section}` : i.kind));
const base = { today: TODAY, query: "", folds: {}, expanded: {} };

describe("buildSidebarModel", () => {
	it("groups rows under Review, Practice, Learn, Archived N", () => {
		const r = todayReview();
		const p = chat({ kind: "practice" });
		const l = chat();
		const a = chat({ archived: true });
		const m = buildSidebarModel({ ...base, chats: [r, p, l, a] });
		assert.deepEqual(m.sections.map((s) => s.label), ["Review", "Practice", "Learn", "Archived 1"]);
		assert.deepEqual(ids(m.nav), ["#review", r.id, "history", "#practice", p.id, "#learn", l.id, "#archived"]);
	});

	it("Review holds only today's review chat; earlier review days file under Archived", () => {
		const r = todayReview();
		const old = pastReview();
		const m = buildSidebarModel({ ...base, chats: [r, old], folds: { archived: false } });
		const review = m.sections.find((s) => s.id === "review")!;
		assert.deepEqual(ids(review.items), [r.id, "history"]);
		assert.equal(m.sections.find((s) => s.id === "archived")!.label, "Archived 1");
		assert.ok(ids(m.nav).includes(old.id));
	});

	it("Review keeps its History row with no review today", () => {
		const m = buildSidebarModel({ ...base, chats: [chat()] });
		assert.deepEqual(ids(m.sections[0]!.items), ["history"]);
	});

	it("empty Practice, Learn and Archived sections have no header", () => {
		const m = buildSidebarModel({ ...base, chats: [] });
		assert.deepEqual(m.sections.map((s) => s.id), ["review"]);
	});

	it("Learn shows its 5 newest then N older; expanding shows all", () => {
		const chats = many(8);
		const m = buildSidebarModel({ ...base, chats });
		const learn = m.sections.find((s) => s.id === "learn")!;
		assert.deepEqual(ids(learn.items), [...chats.slice(0, 5).map((c) => c.id), "older"]);
		const older = learn.items.at(-1)!;
		assert.equal(older.kind === "older" && older.count, 3);
		const open = buildSidebarModel({ ...base, chats, expanded: { learn: true } });
		const all = open.sections.find((s) => s.id === "learn")!;
		assert.deepEqual(ids(all.items), chats.map((c) => c.id));
	});

	it("Practice shows 5 then older too", () => {
		const m = buildSidebarModel({ ...base, chats: many(7, { kind: "practice" }) });
		const practice = m.sections.find((s) => s.id === "practice")!;
		assert.equal(practice.items.filter((i) => i.kind === "row").length, 5);
		assert.equal(practice.items.at(-1)!.kind, "older");
	});

	it("Archived starts folded; a stored false opens it; folded sections drop out of the walk", () => {
		const chats = [chat({ archived: true }), chat()];
		const closed = buildSidebarModel({ ...base, chats });
		assert.equal(closed.sections.find((s) => s.id === "archived")!.folded, true);
		assert.ok(!ids(closed.nav).includes(chats[0]!.id));
		const open = buildSidebarModel({ ...base, chats, folds: { archived: false } });
		assert.ok(ids(open.nav).includes(chats[0]!.id));
		const learnFolded = buildSidebarModel({ ...base, chats, folds: { learn: true } });
		assert.deepEqual(ids(learnFolded.nav), ["#review", "history", "#learn", "#archived"]);
	});

	it("search is flat over every chat, archived included, with a section tag", () => {
		const a = chat({ title: "ownership quiz", archived: true });
		const l = chat({ title: "ownership notes" });
		const p = chat({ title: "other", kind: "practice" });
		const old = { ...pastReview(), title: "ownership review" };
		const m = buildSidebarModel({ ...base, chats: [a, l, p, old], query: "ownership" });
		assert.equal(m.search, true);
		assert.equal(m.sections.length, 0);
		assert.deepEqual(new Set(ids(m.nav)), new Set([a.id, l.id, old.id]));
		const tags = Object.fromEntries(m.nav.map((i) => (i.kind === "row" ? [i.chat.id, i.tag] : [])));
		assert.equal(tags[a.id], "Archived");
		assert.equal(tags[l.id], "Learn");
		assert.equal(tags[old.id], "Archived");
	});

	it("todayReviewChat finds today's review chat only", () => {
		const r = todayReview();
		assert.equal(todayReviewChat([chat(), pastReview(), r], TODAY)?.id, r.id);
		assert.equal(todayReviewChat([chat(), pastReview()], TODAY), undefined);
	});
});

describe("archiveActionOf", () => {
	it("Archive on Practice and Learn rows, Unarchive on archived rows, nothing on review rows", () => {
		assert.equal(archiveActionOf(chat()), "archive");
		assert.equal(archiveActionOf(chat({ kind: "practice" })), "archive");
		assert.equal(archiveActionOf(chat({ archived: true })), "unarchive");
		assert.equal(archiveActionOf(todayReview()), null);
		assert.equal(archiveActionOf(pastReview()), null);
		assert.equal(archiveActionOf({ ...chat({ title: "Review 2026-11-02" }) }), null);
	});
});

describe("activateNavItem", () => {
	it("Enter toggles a header, opens a row, goes to History, expands older", () => {
		const m = buildSidebarModel({ ...base, chats: [...many(7), todayReview()] });
		const calls: string[] = [];
		const on = {
			open: (c: ChatListItem) => void calls.push(`open ${c.id}`),
			toggle: (s: string) => void calls.push(`toggle ${s}`),
			history: () => void calls.push("history"),
			expand: (s: string) => void calls.push(`expand ${s}`),
		};
		for (const item of m.nav) if (item.kind !== "row") activateNavItem(item, on);
		activateNavItem(m.nav.find((i) => i.kind === "row")!, on);
		assert.deepEqual(calls, ["toggle review", "history", "toggle learn", "expand learn", "open " + (m.nav.find((i) => i.kind === "row") as { chat: ChatListItem }).chat.id]);
	});
});

describe("SessionRow tag", () => {
	it("a search row carries the section tag; plain rows carry none", () => {
		const html = (tag?: string) => renderToStaticMarkup(<SessionRow chat={chat()} active={false} onOpen={() => {}} tag={tag} />);
		assert.match(html("Archived"), /data-testid="section-tag"[^>]*>Archived</);
		assert.doesNotMatch(html(), /section-tag/);
	});
});

describe("⌘⇧R", () => {
	it("is a registered global action with no other binding on it", () => {
		assert.equal(actionForBinding("mod+shift+r"), "open-review");
		assert.equal(KEYBOARD_ACTIONS.filter((a) => a.binding === "mod+shift+r").length, 1);
	});
});

let root: Root | undefined;
let host: HTMLDivElement | undefined;
const opened: string[] = [];
let history = 0;
let chatsNow: ChatListItem[] = [];
let expandedProbe: (s: "practice" | "learn") => void = () => {};

function Harness() {
	const { folds, toggle } = useSidebarFolds();
	const [expanded, setExpanded] = useState<{ practice?: boolean; learn?: boolean }>({});
	expandedProbe = (s) => setExpanded((e) => ({ ...e, [s]: true }));
	const model = buildSidebarModel({ chats: chatsNow, today: TODAY, query: "", folds, expanded });
	return (
		<SidebarList
			model={model}
			kbdIndex={null}
			onToggle={toggle}
			onExpand={expandedProbe}
			onHistory={() => void history++}
			renderRow={(c, nav) => (
				<SessionRow key={c.id} chat={c} active={false} navIndex={nav.index} tag={nav.tag} onOpen={() => void opened.push(c.id)} />
			)}
		/>
	);
}
async function mount(chats: ChatListItem[]) {
	chatsNow = chats;
	opened.length = 0;
	history = 0;
	focused = undefined;
	host = document.createElement("div");
	document.body.appendChild(host);
	root = createRoot(host);
	await act(async () => { root!.render(<Harness />); });
}
beforeEach(() => store.clear());
afterEach(async () => {
	await act(async () => { root?.unmount(); });
	root = undefined;
	host?.remove();
});
const q = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const qa = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
async function click(el: Element) {
	await act(async () => { el.dispatchEvent(new dom.window.Event("click", { bubbles: true })); });
}
async function key(target: Element, k: string) {
	const event = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
	Object.defineProperty(event, "key", { value: k });
	await act(async () => { target.dispatchEvent(event); });
	return event;
}

describe("SidebarList", () => {
	it("renders plain-text headers, the History row and Archived N folded", async () => {
		await mount([todayReview(), chat({ title: "Practice one", kind: "practice" }), chat({ archived: true }), chat({ archived: true })]);
		assert.deepEqual(qa('[data-testid="section-header"]').map((h) => h.textContent!.trim()), ["Review", "Practice", "Archived 2"]);
		assert.equal(q('[data-testid="section-header"][data-section="archived"]').getAttribute("aria-expanded"), "false");
		assert.equal(qa('[data-testid="session-row"]').length, 2);
		await click(q('[data-testid="history-row"]'));
		assert.equal(history, 1);
	});

	it("a header click folds and unfolds, and the choice persists in lh:sidebar-folds", async () => {
		await mount([chat({ title: "Learn one" }), chat({ archived: true })]);
		assert.equal(FOLDS_KEY, "lh:sidebar-folds");
		await click(q('[data-section="learn"]'));
		assert.equal(qa('[data-testid="session-row"]').length, 0);
		assert.deepEqual(JSON.parse(store.get(FOLDS_KEY)!), { learn: true });
		await click(q('[data-section="archived"]'));
		assert.equal(qa('[data-testid="session-row"]').length, 1);
		assert.deepEqual(JSON.parse(store.get(FOLDS_KEY)!), { learn: true, archived: false });
		await act(async () => { root!.unmount(); });
		host!.remove();
		assert.deepEqual(readFolds(), { learn: true, archived: false });
		await mount([chat({ title: "Learn one" }), chat({ archived: true })]);
		assert.equal(qa('[data-testid="session-row"]').length, 1, "a reload keeps Learn folded and Archived open");
	});

	it("N older expands the section", async () => {
		await mount(many(8));
		assert.equal(qa('[data-testid="session-row"]').length, 5);
		const older = q('[data-testid="older-row"]');
		assert.match(older.textContent!, /3 older/);
		await click(older);
		assert.equal(qa('[data-testid="session-row"]').length, 8);
	});

	it("↑/↓ walk headers and visible rows in order, skipping folded sections", async () => {
		const learn = many(2);
		await mount([todayReview(), ...learn, chat({ archived: true })]);
		const nav = (i: number) => q(`[data-nav="${i}"]`);
		// #review, review row, history, #learn, learn1, learn2, #archived (folded)
		assert.equal(qa("[data-nav]").length, 7);
		await key(nav(1), "ArrowDown");
		assert.equal(focused, nav(2));
		await key(nav(2), "ArrowDown");
		assert.equal(focused, nav(3));
		assert.equal(nav(3).getAttribute("data-section"), "learn");
		await key(nav(6), "ArrowDown");
		assert.equal(focused, nav(3), "no wrap past the last row: focus stays put");
		await key(nav(4), "ArrowUp");
		assert.equal(focused, nav(3));
	});

	it("Enter on a header toggles it (a header is a real button, Enter is its click)", async () => {
		await mount([chat()]);
		const header = q('[data-section="learn"]');
		assert.equal(header.tagName, "BUTTON");
		await click(header);
		assert.equal(header.getAttribute("aria-expanded"), "false");
	});
});
