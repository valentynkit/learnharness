/**
 * The flash route's seams: the record-changing lock and the recall judge (the
 * `learn` CLI runner is learn-cli.ts).
 */
import { FLASH_JUDGE_MODEL, JUDGE_TIMEOUT_MS, judgeRecall, type JudgeInput } from "../agent/flash-judge.ts";
import { piEngineForSpec, type PiEngine } from "../agent/models.ts";

let lock: Promise<unknown> = Promise.resolve();

/** Runs record-changing actions one after another, so each reads the record the previous one saved. */
export function exclusiveFlash<T>(fn: () => Promise<T>): Promise<T> {
	const result = lock.then(fn, fn);
	lock = result.catch(() => undefined);
	return result;
}

let judgeEngine: PiEngine | null = null;

/** Test seam: null restores the real resolution. */
export function setFlashJudgeEngine(engine: PiEngine | null): void {
	judgeEngine = engine;
}

/** A verdict from the Sonnet judge, or null when it is missing, slow or fails. */
export async function judgeFlashRecall(
	input: JudgeInput,
	said: string,
	timeoutMs: number = JUDGE_TIMEOUT_MS,
): Promise<{ verdict: "right" | "partial" | "wrong"; why: string } | null> {
	const onFail = (reason: string) => console.warn(`[flash-judge] no verdict: ${reason}`);
	let engine = judgeEngine;
	if (!engine) {
		try {
			engine = piEngineForSpec(FLASH_JUDGE_MODEL);
		} catch (err) {
			onFail(`no engine: ${err instanceof Error ? err.message : String(err)}`);
			return null;
		}
	}
	// The race is the hard bound: a provider that ignores abort cannot hold the answer past it.
	let timer: ReturnType<typeof setTimeout> | undefined;
	const bound = new Promise<null>((resolve) => {
		timer = setTimeout(() => {
			onFail(`hard bound ${timeoutMs} ms`);
			resolve(null);
		}, timeoutMs);
	});
	try {
		return await Promise.race([judgeRecall(engine, input, said, { timeoutMs, onFail }), bound]);
	} finally {
		clearTimeout(timer);
	}
}
