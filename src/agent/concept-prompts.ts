import { normalizeContext, type Message } from "@earendil-works/pi-ai";
import type { PiEngine } from "./models.ts";

/** Shared plumbing for the concept deck's one model call (the grade, in concept-items.ts). */
export const CONCEPT_TIMEOUT_MS = 20_000;

export function firstJson(text: string): Record<string, unknown> | null {
	const match = text.match(/\{[\s\S]*\}/);
	if (!match) return null;
	try {
		const parsed: unknown = JSON.parse(match[0]);
		return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

export async function callText(engine: PiEngine, systemPrompt: string, user: string, timeoutMs: number, tag: string, outcome?: { timedOut: boolean }): Promise<string | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => {
		if (outcome) outcome.timedOut = true;
		controller.abort();
	}, timeoutMs);
	try {
		const messages: Message[] = [{ role: "user", content: user, timestamp: Date.now() }];
		const stream = engine.streamFn(engine.model, normalizeContext({ systemPrompt, messages, tools: [] }), {
			sessionId: `${tag}-${Date.now()}`,
			signal: controller.signal,
		} as never);
		for await (const event of stream) {
			if (event.type === "done") return event.message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
			if (event.type === "error") return null;
		}
		return null;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}
