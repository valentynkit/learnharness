import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { readOpeningPrompt } from "../components/opening-prompt.ts";
import { SessionStarter } from "../components/start-session.ts";

const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
beforeEach(() => {
	const data = new Map<string, string>();
	Object.defineProperty(globalThis, "sessionStorage", {
		configurable: true,
		value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } },
	});
});
afterEach(() => {
	if (original) Object.defineProperty(globalThis, "sessionStorage", original);
	else Reflect.deleteProperty(globalThis, "sessionStorage");
});

describe("SessionStarter", () => {
	it("stashes openingPrompt over the title", async () => {
		const fetchLike = (async () => new Response(JSON.stringify({ id: "c1" }), { status: 200 })) as unknown as typeof fetch;
		await new SessionStarter().start({ title: "T", openingPrompt: "flash" }, fetchLike);
		assert.equal(readOpeningPrompt("c1"), "flash");
		await new SessionStarter().start({ title: "Plain" }, (async () => new Response(JSON.stringify({ id: "c2" }), { status: 200 })) as unknown as typeof fetch);
		assert.equal(readOpeningPrompt("c2"), "Plain");
	});
});
