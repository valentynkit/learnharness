import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-teach-queue-"));
process.env.LH_DATA_DIR = root;
const { GET, POST } = await import("../app/api/teach-queue/route.ts");
beforeEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root); });
afterEach(() => { delete process.env.LH_QUEUE_CMD; });
after(() => fs.rmSync(root, { recursive: true, force: true }));
const queue = async () => (await GET()).json() as Promise<{ topics: unknown[]; done: unknown[] }>;
const post = (body: unknown) => POST(new Request("http://x/api/teach-queue", { method: "POST", body: JSON.stringify(body) }));
const file = path.join(root, "teach-queue.json");

describe("GET /api/teach-queue", () => {
	it("serves topics in file order with object evidence, and maps legacy string evidence", async () => {
		fs.writeFileSync(file, JSON.stringify({ topics: [
			{ id: "algo.b", title: "B", lane: "algorithms", goal: "G", origin: "practice", stale: true, newest: "2026-10-01", added: "2026-09-01", confident: true,
				evidence: [{ text: "e", at: "2026-10-01", session: "chat_1" }, "legacy", { nope: 1 }] },
			{ id: "algo.a", title: "A", evidence: [], confident: false },
		], done: [{ id: "algo.c", title: "C", how: "merged", into: "algo.b", reason: null, at: "2026-11-01" }] }));
		assert.deepEqual(await queue(), {
			topics: [
				{ id: "algo.b", title: "B", lane: "algorithms", goal: "G", origin: "practice", stale: true, newest: "2026-10-01", added: "2026-09-01", confident: true,
					evidence: [{ text: "e", at: "2026-10-01", session: "chat_1" }, { text: "legacy" }] },
				{ id: "algo.a", title: "A", lane: "", evidence: [], confident: false },
			],
			done: [{ id: "algo.c", title: "C", how: "merged", into: "algo.b", at: "2026-11-01" }],
		});
	});

	it("serves nothing when the file is missing or malformed, and drops entries without an id and title", async () => {
		assert.deepEqual(await queue(), { topics: [], done: [] });
		fs.writeFileSync(file, "{not json");
		assert.deepEqual(await queue(), { topics: [], done: [] });
		fs.writeFileSync(file, JSON.stringify({ topics: [{ id: "x" }, { id: "algo.ok", title: "Ok" }], done: [{ title: "no id" }] }));
		assert.deepEqual(await queue(), { topics: [{ id: "algo.ok", title: "Ok", lane: "", evidence: [], confident: false }], done: [] });
	});
});

describe("POST /api/teach-queue", () => {
	const fake = (script: string) => {
		const cmd = path.join(root, "fake-learn");
		fs.writeFileSync(cmd, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
		process.env.LH_QUEUE_CMD = cmd;
	};

	it("answers 501 without LH_QUEUE_CMD", async () => {
		const res = await post({ action: "restore", id: "algo.a" });
		assert.equal(res.status, 501);
		assert.deepEqual(await res.json(), { error: "read-only" });
	});

	it("rejects bad input with 400 before running anything", async () => {
		fake(`echo ran >> "${root}/ran"`);
		const bad = [
			{ action: "nuke", id: "algo.a" },
			{ action: "drop", id: "Algo.a" },
			{ action: "drop", id: "algo.a; rm" },
			{ action: "move", id: "algo.a", to: 0 },
			{ action: "move", id: "algo.a", to: 1.5 },
			{ action: "move", id: "algo.a", to: "2" },
			{ action: "edit", id: "algo.a", title: "two\nlines" },
			{ action: "edit", id: "algo.a", title: "x".repeat(301) },
			{ action: "edit", id: "algo.a" },
			{ action: "drop", id: "algo.a", reason: "a\rb" },
		];
		for (const b of bad) assert.equal((await post(b)).status, 400, JSON.stringify(b));
		assert.equal((await POST(new Request("http://x", { method: "POST", body: "{nope" }))).status, 400);
		assert.equal(fs.existsSync(path.join(root, "ran")), false);
	});

	it("runs the command with an exact argv array and returns the re-read queue", async () => {
		const log = path.join(root, "argv.log");
		fake(`printf '%s\\n' "$@" | paste -sd'|' - >> "${log}"\nprintf '%s' '{"topics":[{"id":"algo.a","title":"A","evidence":["x"]}],"done":[]}' > "${file}"`);
		const cases: [Record<string, unknown>, string][] = [
			[{ action: "move", id: "algo.a", to: 3 }, "teach|move|algo.a|--to=3"],
			[{ action: "edit", id: "algo.a", title: "-T", goal: "g" }, "teach|edit|algo.a|--title=-T|--goal=g"],
			[{ action: "edit", id: "algo.a", goal: "" }, "teach|edit|algo.a|--goal="],
			[{ action: "drop", id: "algo.a", reason: "done it" }, "teach|drop|algo.a|--reason=done it"],
			[{ action: "drop", id: "algo.a" }, "teach|drop|algo.a"],
			[{ action: "restore", id: "algo.a" }, "teach|restore|algo.a"],
		];
		for (const [body] of cases) {
			const res = await post(body);
			assert.equal(res.status, 200);
			assert.deepEqual(await res.json(), { topics: [{ id: "algo.a", title: "A", lane: "", evidence: [{ text: "x" }], confident: false }], done: [] });
		}
		assert.deepEqual(fs.readFileSync(log, "utf-8").trim().split("\n"), cases.map(([, argv]) => argv));
	});

	it("answers 409 with the first stderr line on a non-zero exit", async () => {
		fake(`printf 'no such topic\\nmore\\n' >&2\nexit 2`);
		const res = await post({ action: "restore", id: "algo.a" });
		assert.equal(res.status, 409);
		assert.deepEqual(await res.json(), { error: "no such topic" });
	});
});
