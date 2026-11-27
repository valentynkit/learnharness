import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { installLearnStub } from "./learn-stub.ts";

const { runLearn, runFlash } = await import("../src/server/learn-cli.ts");
const stub = installLearnStub();
after(() => stub.cleanup());
beforeEach(() => stub.failWith(null));
afterEach(() => stub.failWith(null));

describe("runLearn", () => {
	it("passes argv verbatim and parses the JSON", async () => {
		const r = await runLearn(["week", "--json", "--weeks-ago", "1"]);
		assert.ok(r.ok);
		assert.equal((r.json as { start: string }).start, "2026-11-16");
		assert.equal(stub.argv().at(-1), "week --json --weeks-ago 1");
	});

	it("a non-zero exit returns the first stderr line", async () => {
		stub.failWith("learn: store locked");
		const r = await runLearn(["today", "--json"]);
		assert.deepEqual(r, { ok: false, error: "learn: store locked" });
	});

	it("a missing binary is an error, not a throw", async () => {
		const keep = process.env.LH_QUEUE_CMD;
		process.env.LH_QUEUE_CMD = "/no/such/learn";
		try {
			const r = await runLearn(["today", "--json"]);
			assert.equal(r.ok, false);
		} finally { process.env.LH_QUEUE_CMD = keep; }
	});

	it("read-only without LH_QUEUE_CMD", async () => {
		const keep = process.env.LH_QUEUE_CMD;
		delete process.env.LH_QUEUE_CMD;
		try { assert.deepEqual(await runLearn(["today", "--json"]), { ok: false, error: "read-only" }); }
		finally { process.env.LH_QUEUE_CMD = keep; }
	});

	it("runFlash prefixes flash and shares the serial queue", async () => {
		await Promise.all([runFlash(["peek"]), runLearn(["today", "--json"]), runFlash(["next"])]);
		assert.deepEqual(stub.argv().slice(-3), ["flash peek", "today --json", "flash next"]);
	});
});
