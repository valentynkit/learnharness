/**
 * A session's type is fixed when it is created (ChatKind on the record).
 * The only type control is the home composer's chip; it starts on the type
 * of the session he last created or opened, remembered per browser.
 */
import { MODE, type ChatKind } from "@/src/core";

export const SESSION_TYPE_KEY = "lh:last-session-type";

export const SESSION_TYPE_LABEL: Record<ChatKind, string> = { teach: MODE.learn, practice: MODE.practice };

/** The chat header's label (spec 2026-11-28 coherent UX §5.6): a Review chat says Review; a running quiz its position. */
export function sessionLabel({ kind, review, quiz }: { kind: ChatKind; review?: boolean; quiz?: string | null }): string {
	if (kind === "practice" && quiz) return quiz;
	if (kind === "practice" && review) return MODE.review;
	return SESSION_TYPE_LABEL[kind];
}

export function readLastSessionType(): ChatKind {
	try {
		return localStorage.getItem(SESSION_TYPE_KEY) === "practice" ? "practice" : "teach";
	} catch {
		return "teach";
	}
}

export function rememberSessionType(kind: ChatKind): void {
	try {
		localStorage.setItem(SESSION_TYPE_KEY, kind);
	} catch {}
}
