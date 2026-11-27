import { isReviewChat, localDate, reviewDate, type SectionInput } from "@/src/core";

export interface ReviewChatRow extends SectionInput {
	id: string;
	updatedAt: string;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `Review · Fri 27 Nov`: the local date of the day's Review chat. */
export function reviewTitle(d: Date): string {
	return `Review · ${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** Today's Review chat (the latest, when a duplicate bug left several): by activity and local date, legacy title included. */
export function findTodayReview<T extends ReviewChatRow>(chats: readonly T[], today: string): T | undefined {
	return chats
		.filter((c) => isReviewChat(c) && reviewDate(c) === today)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/**
 * Start review: opens today's Review chat with `?start=1` (which serves the
 * first deck still in its plan), creating it only when the day has none.
 */
export async function startTodayReview(fetchLike: typeof fetch = fetch, now: Date = new Date()): Promise<string> {
	const list = (await (await fetchLike("/api/chats", { cache: "no-store" })).json()) as { chats?: ReviewChatRow[] };
	const existing = findTodayReview(list.chats ?? [], localDate(now));
	if (existing) return `/chat/${existing.id}?start=1`;
	const res = await fetchLike("/api/chats", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ title: reviewTitle(now), kind: "practice", activity: "review" }),
	});
	const created = res.ok ? ((await res.json()) as { id?: unknown }) : {};
	if (typeof created.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(created.id)) throw new Error("could not create the Review chat");
	return `/chat/${created.id}?start=1`;
}
