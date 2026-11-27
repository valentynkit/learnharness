/**
 * Sidebar sections (owner 2026-11-27, Review design rev 2 §10): a chat's
 * section is derived on read from kind, activity, archived and the local
 * date; nothing is written to file a past review day.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-chat-sections-"));
process.env.LH_DATA_DIR = TMP_DATA;

const { chatStore } = await import("../src/store/chats.ts");
const { sectionOf, isReviewChat, localDate } = await import("../src/core/sections.ts");
const route = await import("../app/api/chats/[id]/route.ts");
const listRoute = await import("../app/api/chats/route.ts");

after(() => {
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

const at = (iso: string) => new Date(iso).toISOString();
const base = { title: "x", createdAt: at("2026-11-27T10:00:00+02:00") };

describe("sectionOf", () => {
	const today = "2026-11-27";
	it("archived wins over everything", () => {
		assert.equal(sectionOf({ ...base, kind: "practice", activity: "review", archived: true }, today), "archived");
	});
	it("today's review chat is in Review, by activity or legacy title", () => {
		assert.equal(sectionOf({ ...base, kind: "practice", activity: "review" }, today), "review");
		assert.equal(sectionOf({ ...base, title: "Review 2026-11-27", kind: "practice" }, today), "review");
	});
	it("an earlier review day files itself under Archived", () => {
		const old = { ...base, createdAt: at("2026-11-26T22:00:00+02:00"), kind: "practice" as const, activity: "review" as const };
		assert.equal(sectionOf(old, today), "archived");
	});
	it("practice and learn by kind", () => {
		assert.equal(sectionOf({ ...base, kind: "practice" }, today), "practice");
		assert.equal(sectionOf({ ...base, kind: "teach" }, today), "learn");
		assert.equal(sectionOf(base, today), "learn");
	});
	it("isReviewChat ignores look-alike titles", () => {
		assert.equal(isReviewChat({ ...base, title: "Review the stack chapter" }), false);
		assert.equal(isReviewChat({ ...base, title: "Review 2026-11-02" }), true);
	});
	it("localDate is the local calendar day", () => {
		const d = new Date(2026, 10, 27, 0, 30);
		assert.equal(localDate(d.toISOString()), "2026-11-27");
	});
});

describe("store and routes", () => {
	it("createChat stamps activity review", () => {
		const chat = chatStore.createChat("Review · Thu 27 Nov", "practice", "review");
		assert.equal(chat.activity, "review");
		assert.equal(chatStore.listChats().find((c) => c.id === chat.id)?.activity, "review");
	});
	it("setArchived keeps updatedAt and shows in the list", () => {
		const chat = chatStore.createChat("quiz", "practice");
		const before = chatStore.getChat(chat.id)!.updatedAt;
		const rec = chatStore.setArchived(chat.id, true);
		assert.equal(rec.archived, true);
		assert.equal(chatStore.getChat(chat.id)!.updatedAt, before);
		assert.equal(chatStore.listChats().find((c) => c.id === chat.id)?.archived, true);
		chatStore.setArchived(chat.id, false);
		assert.equal(chatStore.getChat(chat.id)!.archived, undefined);
	});
	it("PUT accepts archived without a title", async () => {
		const chat = chatStore.createChat("learn");
		const res = await route.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ archived: true }) }), { params: Promise.resolve({ id: chat.id }) });
		assert.equal(res.status, 200);
		assert.equal(chatStore.getChat(chat.id)!.archived, true);
	});
	it("PUT with neither title nor archived is refused", async () => {
		const chat = chatStore.createChat("learn2");
		const res = await route.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({}) }), { params: Promise.resolve({ id: chat.id }) });
		assert.equal(res.status, 400);
	});
	it("POST accepts activity review", async () => {
		const res = await listRoute.POST(new Request("http://x", { method: "POST", body: JSON.stringify({ title: "Review · Thu 27 Nov", kind: "practice", activity: "review" }) }));
		const body = (await res.json()) as { id: string };
		assert.equal(chatStore.getChat(body.id)!.activity, "review");
	});
});
