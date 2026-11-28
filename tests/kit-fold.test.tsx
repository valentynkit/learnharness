// Fold and FoldRow under clicks (spec 2026-11-28 coherent UX §4.4, phase 2 plan Task 1).
import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { Fold, FoldRow } from "../components/kit/index.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement,
	IS_REACT_ACT_ENVIRONMENT: true,
});

async function mount(el: React.ReactElement) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	await act(async () => root.render(el));
	return {
		host,
		render: (next: React.ReactElement) => act(async () => root.render(next)),
		click: (sel: string) => act(async () => (host.querySelector(sel) as HTMLElement).click()),
		done: () => { root.unmount(); host.remove(); },
	};
}

test("a fold with onToggle and no open still toggles, and reports each click", async () => {
	let calls = 0;
	const m = await mount(<Fold label="Why" onToggle={() => calls++}>BODY</Fold>);
	try {
		assert.doesNotMatch(m.host.innerHTML, /BODY/);
		await m.click("button");
		assert.match(m.host.innerHTML, /BODY/);
		assert.equal(calls, 1);
	} finally { m.done(); }
});

test("defaultOpen is followed until he clicks, then his state wins", async () => {
	const m = await mount(<Fold label="Why" defaultOpen>BODY</Fold>);
	try {
		assert.match(m.host.innerHTML, /BODY/);
		await m.render(<Fold label="Why" defaultOpen={false}>BODY</Fold>);
		assert.doesNotMatch(m.host.innerHTML, /BODY/, "no click yet: follows the new default");
		await m.click("button");
		await m.render(<Fold label="Why" defaultOpen={false}>BODY</Fold>);
		assert.match(m.host.innerHTML, /BODY/, "after a click his state wins");
	} finally { m.done(); }
});

test("a controlled open wins over defaultOpen", async () => {
	const m = await mount(<Fold label="Why" defaultOpen open={false}>BODY</Fold>);
	try { assert.doesNotMatch(m.host.innerHTML, /BODY/); } finally { m.done(); }
});

test("FoldRow puts every trigger in one row, open bodies below in item order", async () => {
	const items = [
		{ id: "a", label: "Alpha", defaultOpen: true, children: "A-BODY" },
		{ id: "b", label: "Beta", children: "B-BODY" },
	];
	const m = await mount(<FoldRow items={items} />);
	try {
		const h = m.host.innerHTML;
		assert.ok(h.indexOf("Beta") < h.indexOf("A-BODY"), "both triggers before any body");
		assert.doesNotMatch(h, /B-BODY/);
		await m.click('[data-fold-id="b"]');
		const h2 = m.host.innerHTML;
		assert.ok(h2.indexOf("A-BODY") < h2.indexOf("B-BODY"), "bodies in item order");
		assert.match(h2, /data-fold-id="b"[^>]*aria-expanded="true"|aria-expanded="true"[^>]*data-fold-id="b"/);
	} finally { m.done(); }
});
