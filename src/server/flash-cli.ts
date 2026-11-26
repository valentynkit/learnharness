/**
 * The bridge from the flash route to the `learn` CLI ($LH_QUEUE_CMD, no shell,
 * one JSON object on stdout) and to the recall judge.
 */
import { execFile } from "node:child_process";
import { FLASH_JUDGE_MODEL, JUDGE_TIMEOUT_MS, judgeRecall, type JudgeInput } from "../agent/flash-judge.ts";
import { piEngineForSpec, type PiEngine } from "../agent/models.ts";

export type FlashRun = { ok: true; json: unknown } | { ok: false; error: string };

function exec(cmd: string, args: string[]): Promise<FlashRun> {
	return new Promise((resolve) => {
		execFile(cmd, ["flash", ...args], { timeout: 15_000 }, (err, out, stderr) => {
			if (err) {
				const first = String(stderr).split("\n").find((l) => l.trim()) ?? err.message;
				return resolve({ ok: false, error: first.trim() });
			}
			try {
				resolve({ ok: true, json: JSON.parse(String(out)) });
			} catch {
				resolve({ ok: false, error: "the learn CLI returned no JSON" });
			}
		});
	});
}

// One CLI call at a time: two quick clicks must not run it concurrently.
let tail: Promise<unknown> = Promise.resolve();

export function runFlash(args: string[]): Promise<FlashRun> {
	const cmd = process.env.LH_QUEUE_CMD;
	if (!cmd) return Promise.resolve({ ok: false, error: "read-only" });
	const result = tail.then(() => exec(cmd, args));
	tail = result;
	return result;
}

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
