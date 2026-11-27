import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { installLearnStub } from "./learn-stub.ts";

const stub = installLearnStub();
const { GET: getToday } = await import("../app/api/today/route.ts");
const { GET: getWeek } = await import("../app/api/week/route.ts");
after(() => stub.cleanup());
afterEach(() => stub.failWith(null));

const fixture = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", f), "utf-8"));

describe("/api/today and /api/week", () => {
	it("today returns the CLI block", async () => {
		const res = await getToday();
		assert.equal(res.status, 200);
		assert.deepEqual(await res.json(), fixture("today.json"));
		assert.equal(stub.argv().at(-1), "today --json");
	});

	it("week passes weeksAgo through", async () => {
		assert.deepEqual(await (await getWeek(new Request("http://x/api/week"))).json(), fixture("week.json"));
		assert.equal(stub.argv().at(-1), "week --json");
		assert.deepEqual(await (await getWeek(new Request("http://x/api/week?weeksAgo=1"))).json(), fixture("week-last.json"));
		assert.equal(stub.argv().at(-1), "week --json --weeks-ago 1");
	});

	it("a bad weeksAgo is a 400 and runs nothing", async () => {
		const before = stub.argv().length;
		for (const v of ["-1", "x", "1.5", "99"]) assert.equal((await getWeek(new Request(`http://x/api/week?weeksAgo=${v}`))).status, 400);
		assert.equal(stub.argv().length, before);
	});

	it("a CLI failure is 503 with the first stderr line", async () => {
		stub.failWith("learn: no store");
		for (const res of [await getToday(), await getWeek(new Request("http://x/api/week"))]) {
			assert.equal(res.status, 503);
			assert.deepEqual(await res.json(), { error: "learn: no store" });
		}
	});
});
