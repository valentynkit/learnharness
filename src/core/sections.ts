/** Sidebar sections (Review design 2026-11-27 §10). A chat's section is
 *  derived on read: an earlier review day files itself under Archived with
 *  nothing written, so the Review section only ever holds today. */

import type { ChatKind } from "./contracts/chat.ts";

export type Section = "review" | "practice" | "learn" | "archived";

export interface SectionInput {
	title: string;
	createdAt: string;
	kind?: ChatKind;
	activity?: "review";
	archived?: boolean;
}

const LEGACY_REVIEW_TITLE = /^Review \d{4}-\d{2}-\d{2}$/;

/** The local calendar date (YYYY-MM-DD) of an ISO timestamp. */
export function localDate(iso: string | Date): string {
	const d = typeof iso === "string" ? new Date(iso) : iso;
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isReviewChat(chat: Pick<SectionInput, "title" | "activity">): boolean {
	return chat.activity === "review" || LEGACY_REVIEW_TITLE.test(chat.title);
}

/** The local date a review chat belongs to: the legacy title's date, else createdAt's. */
export function reviewDate(chat: Pick<SectionInput, "title" | "createdAt">): string {
	return LEGACY_REVIEW_TITLE.test(chat.title) ? chat.title.slice("Review ".length) : localDate(chat.createdAt);
}

export function sectionOf(chat: SectionInput, today: string): Section {
	if (chat.archived) return "archived";
	if (isReviewChat(chat)) return reviewDate(chat) === today ? "review" : "archived";
	return chat.kind === "practice" ? "practice" : "learn";
}
