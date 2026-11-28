import { normalizeContext, type Message } from "@earendil-works/pi-ai";
import type { PiEngine, ResolvedModelSpec } from "./models.ts";

export interface JudgeInput {
	gist: string;
	phrasing: string;
	keys: string[];
	why: string;
	accept: string[][];
	distractors: string[];
}

export type JudgeVerdict = { verdict: "right" | "partial" | "wrong"; why: string };

export const JUDGE_TIMEOUT_MS = 4000;

/** The judge never falls back to another model: no Claude Code provider means no verdict. */
export const FLASH_JUDGE_MODEL: ResolvedModelSpec = { provider: "claude-code", id: "sonnet", thinkingLevel: "off" };

export const JUDGE_SYSTEM_PROMPT = `You grade one typed answer to a flash card about a solved coding problem.
Grade the idea, not the wording. A short or loose answer that states the deciding mechanism is right, even if it leaves out the why or a side detail. In a longer answer, grade the mechanism it commits to; a side remark that would not change the output does not make it wrong.
It is wrong if it names one of the known wrong ideas, or uses the key's words with roles, order, direction, side or condition reversed or changed.
It is partial only when the deciding mechanism itself is half there.
why: verdict first in a short clause, then what was right or missing; address him as you; at most 15 words.
Reply with JSON only: {"verdict": "right" | "partial" | "wrong", "why": "<at most 15 words>"}`;

function userMessage(input: JudgeInput, said: string): string {
	return [
		`Gist: ${input.gist}`,
		`Question: ${input.phrasing}`,
		`Key: ${input.keys.join("; ")}`,
		`Why: ${input.why}`,
		`Words a right answer tends to use: ${input.accept.map((group) => group.join(", ")).join(" | ")}`,
		`Known wrong ideas: ${input.distractors.join("; ")}`,
		`His words: ${JSON.stringify(said)}`,
	].join("\n");
}

function parseVerdict(text: string): JudgeVerdict | null {
	const match = text.match(/\{[^{}]*\}/);
	if (!match) return null;
	try {
		const parsed = JSON.parse(match[0]) as { verdict?: unknown; why?: unknown };
		if (parsed.verdict !== "right" && parsed.verdict !== "partial" && parsed.verdict !== "wrong") return null;
		return { verdict: parsed.verdict, why: typeof parsed.why === "string" ? parsed.why.slice(0, 120) : "" };
	} catch {
		return null;
	}
}

export async function judgeRecall(
	engine: PiEngine,
	input: JudgeInput,
	said: string,
	opts: { timeoutMs?: number; signal?: AbortSignal; onFail?: (reason: string) => void } = {},
): Promise<JudgeVerdict | null> {
	const timeoutMs = opts.timeoutMs ?? JUDGE_TIMEOUT_MS;
	const controller = new AbortController();
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, timeoutMs);
	const onOuter = () => controller.abort();
	if (opts.signal?.aborted) controller.abort();
	else opts.signal?.addEventListener("abort", onOuter, { once: true });
	const fail = (reason: string): null => {
		opts.onFail?.(reason);
		return null;
	};
	try {
		const messages: Message[] = [{ role: "user", content: userMessage(input, said), timestamp: Date.now() }];
		const stream = engine.streamFn(engine.model, normalizeContext({ systemPrompt: JUDGE_SYSTEM_PROMPT, messages, tools: [] }), {
			sessionId: `flash-judge-${Date.now()}`,
			signal: controller.signal,
		} as never);
		for await (const event of stream) {
			if (event.type === "done") {
				const text = event.message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
				return parseVerdict(text) ?? fail(`unparsed reply: ${text.slice(0, 80)}`);
			}
			if (event.type === "error") return fail(`provider error: ${event.error?.errorMessage ?? event.reason}`);
		}
		return fail("stream ended without a reply");
	} catch (err) {
		return fail(timedOut ? `timeout after ${timeoutMs} ms` : `threw: ${err instanceof Error ? err.message : String(err)}`);
	} finally {
		clearTimeout(timer);
		opts.signal?.removeEventListener("abort", onOuter);
	}
}
