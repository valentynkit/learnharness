import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, it } from "node:test";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-teach-queue-"));
process.env.LH_DATA_DIR = root;
const { GET } = await import("../app/api/teach-queue/route.ts");
beforeEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root); });
after(() => fs.rmSync(root, { recursive: true, force: true }));
const topics = async () => (await (await GET()).json() as { topics: unknown[] }).topics;

it("serves the topics from teach-queue.json in the data dir, in file order", async () => {
	fs.writeFileSync(path.join(root, "teach-queue.json"), JSON.stringify({ topics: [
		{ id: "algo.b", title: "B", lane: "algorithms", evidence: ["e"], confident: true, added: "2026-11-01", expires: "2026-11-29" },
		{ id: "algo.a", title: "A", lane: "algorithms", evidence: [], confident: false },
	] }));
	assert.deepEqual(await topics(), [
		{ id: "algo.b", title: "B", lane: "algorithms", evidence: ["e"], confident: true, added: "2026-11-01", expires: "2026-11-29" },
		{ id: "algo.a", title: "A", lane: "algorithms", evidence: [], confident: false },
	]);
});

it("serves no topics when the file is missing or malformed, and drops entries without an id and title", async () => {
	assert.deepEqual(await topics(), []);
	fs.writeFileSync(path.join(root, "teach-queue.json"), "{not json");
	assert.deepEqual(await topics(), []);
	fs.writeFileSync(path.join(root, "teach-queue.json"), JSON.stringify({ topics: [{ id: "x" }, { id: "algo.ok", title: "Ok" }] }));
	assert.deepEqual(await topics(), [{ id: "algo.ok", title: "Ok", lane: "", evidence: [], confident: false }]);
});
