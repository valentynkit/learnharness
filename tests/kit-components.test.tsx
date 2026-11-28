// The shared components every mode draws from (spec 2026-11-28 coherent UX §4.4).
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { EndMarker, Fold, FooterKeys, KeyHint, Notice, ResultChip, ResultHeader } from "../components/kit/index.ts";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("ResultChip / ResultHeader", () => {
	it("chip keeps the word's own case inside an uppercase row", () => {
		assert.match(html(<ResultChip tone="neutral" word="Your guess" />), /normal-case/);
	});
	it("chip carries its tone and word", () => {
		assert.match(html(<ResultChip tone="miss" word="Missed" />), /data-testid="result-chip"[^>]*data-tone="miss"[^>]*>Missed</);
	});
	it("header joins the parts it has and skips the rest", () => {
		const h = html(<ResultHeader chip={{ tone: "help", word: "Hard" }} meaning="right, with gaps" back="back in 3 days" />);
		assert.match(h, /Hard/);
		assert.match(h, /right, with gaps/);
		assert.match(h, /· back in 3 days/);
		assert.doesNotMatch(h, /sure/);
		assert.match(html(<ResultHeader chip={{ tone: "miss", word: "Missed" }} calibration={{ text: "you were 90% sure", tone: "miss" }} />), /· you were 90% sure/);
	});
});

describe("Fold", () => {
	it("starts closed, opens with defaultOpen, and a controlled open wins", () => {
		const closed = html(<Fold label="Why">body text</Fold>);
		assert.match(closed, /▸ Why/);
		assert.doesNotMatch(closed, /body text/);
		assert.match(html(<Fold label="Why" defaultOpen>body text</Fold>), /▾ Why[\s\S]*body text/);
		assert.doesNotMatch(html(<Fold label="Why" defaultOpen open={false}>body text</Fold>), /body text/);
	});
	it("shows its key hint", () => {
		assert.match(html(<Fold label="Why" hint="w">x</Fold>), />w</);
	});
});

describe("KeyHint / FooterKeys", () => {
	it("renders shown keys only", () => {
		assert.match(html(<KeyHint k="Enter" label="next" />), /Enter[\s\S]*next/);
		const f = html(<FooterKeys keys={[{ k: "Enter", label: "next" }, { k: "s", label: "similar", show: false }]} />);
		assert.match(f, /data-testid="footer-keys"/);
		assert.match(f, /next/);
		assert.doesNotMatch(f, /similar/);
	});
});

describe("Notice / EndMarker", () => {
	it("only an error is an alert", () => {
		assert.match(html(<Notice level="error" text="CLI failed" />), /role="alert"/);
		assert.doesNotMatch(html(<Notice level="info" text="Nothing due" />), /role="alert"/);
	});
	it("end marker leads with the mode", () => {
		assert.match(html(<EndMarker mode="Quiz" lines={["6 of 9 right", "14 min"]} next="Up next: arrays" />), /Quiz done · 6 of 9 right[\s\S]*14 min[\s\S]*Up next: arrays/);
	});
});
