// Your thinking and the agent's thinking share one trigger style (review fix, phase 2; spec 2026-11-28
// coherent UX §4.2 label role, §4.4 Fold; owner rounds 4-5: one heading register for both rows).
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Reasoning, ReasoningTrigger } from "../components/ai-elements/reasoning.tsx";
import { ThinkingBlock } from "../components/thinking-block.tsx";

const trigger = (html: string) => html.match(/<button[^>]*>[\s\S]*?<\/button>/)![0];

test("both rows: label role, glyph first, sentence case, full-width trigger", () => {
	const agent = trigger(renderToStaticMarkup(<Reasoning isStreaming={false} defaultOpen={false}><ReasoningTrigger /></Reasoning>));
	const mine = trigger(renderToStaticMarkup(<ThinkingBlock text="t" />));
	for (const t of [agent, mine]) {
		assert.match(t, /font-ui text-xs text-muted-foreground/);
		assert.match(t, /w-full/);
		assert.doesNotMatch(t, /uppercase/);
		assert.match(t, />\s*▸/);
	}
	assert.match(agent, /Agent’s thinking/);
	assert.match(mine, /Your thinking/);
});
