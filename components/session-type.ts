/**
 * A session's type is fixed when it is created (ChatKind on the record).
 * The only type control is the home composer's chip; it starts on the type
 * of the session he last created or opened, remembered per browser.
 */
import type { ChatKind } from "@/src/core";

export const SESSION_TYPE_KEY = "lh:last-session-type";

export const SESSION_TYPE_LABEL: Record<ChatKind, string> = { teach: "Learn", practice: "Practice" };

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
