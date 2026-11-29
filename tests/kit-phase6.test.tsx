// The last surfaces on the shared kit (spec 2026-11-28 coherent UX §4.4-4.6, phase 6 plan Task 3).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfidenceControl, Key, KEY_CHIP } from "../components/kit/index.ts";
import * as flashDock from "../components/flash-dock.tsx";
import { FlashEndLine } from "../components/flash-card-line.tsx";
import { GraphContextCard } from "../components/graph-context-card.tsx";
import { Composer } from "../components/composer.tsx";
import { reviewEndBody, reviewEndLines } from "../src/core/review.ts";

const SUMMARY = { problems: { done: 5, recalled: 4 }, concepts: { done: 0, recalled: 0 }, secs: 600 } as never;

describe("ConfidenceControl", () => {
	it("one control: label, value, rail", () => {
		const html = renderToStaticMarkup(<ConfidenceControl idx={3} onChange={() => {}} />);
		assert.ok(html.includes(">Confidence<"));
		assert.ok(html.includes('data-testid="confidence-rail"'));
		assert.match(html, /data-testid="confidence-value"[^>]*>70%</);
	});
	it("disabled shows a dash", () => {
		assert.match(renderToStaticMarkup(<ConfidenceControl idx={3} onChange={() => {}} disabled />), /confidence-value[^>]*>—</);
	});
	it("the docks use it; the flash dock keeps no slider or key chip of its own", () => {
		assert.equal("ConfidenceSlider" in flashDock, false);
		assert.equal("keyChip" in flashDock, false);
	});
	it("Key is the kit chip", () => {
		assert.ok(renderToStaticMarkup(<Key k="q" />).includes(KEY_CHIP));
	});
});

describe("end line", () => {
	it("the body comes without the mode prefix; the lines add it", () => {
		assert.ok(!reviewEndBody(SUMMARY)[0]!.startsWith("Review done"));
		assert.equal(reviewEndLines(SUMMARY)[0], `Review done · ${reviewEndBody(SUMMARY)[0]}`);
	});
	it("the run's notice is a Notice", () => {
		const html = renderToStaticMarkup(<FlashEndLine data={{ items: 3, minutes: 2, notice: "Nothing more due." }} />);
		assert.match(html, /data-testid="notice" data-level="info"/);
	});
});

describe("folds and colours", () => {
	it("the graph context card is a Fold", () => {
		const html = renderToStaticMarkup(<GraphContextCard data={{ propositions: [{ id: "p", name: "n", statement: "s" }], chains: [] }} />);
		assert.ok(html.includes('data-testid="graph-context-card"'));
		assert.ok(html.includes("▸ Graph context · 1 proposition"));
		assert.ok(!html.includes("graph-context-body"));
	});
	it("Next problem wears the result colour, not a raw green", () => {
		const html = renderToStaticMarkup(<Composer busy={false} value="" onChange={() => {}} onSend={() => {}} onStop={() => {}} canSend={false} resume={{ kind: "practice", go: "send-next", label: "Next problem", count: null }} onNext={() => {}} />);
		assert.ok(html.includes("var(--result-good)"), html.slice(0, 300));
		assert.ok(!html.includes("bg-green-"));
	});
});
