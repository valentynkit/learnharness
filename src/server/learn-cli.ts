/**
 * The bridge to the `learn` CLI ($LH_QUEUE_CMD, no shell, one JSON object on
 * stdout). Every call runs on one serial queue: two quick clicks must not
 * run the CLI concurrently.
 */
import { execFile } from "node:child_process";

export type LearnRun = { ok: true; json: unknown } | { ok: false; error: string };

function exec(cmd: string, args: string[]): Promise<LearnRun> {
	return new Promise((resolve) => {
		execFile(cmd, args, { timeout: 15_000 }, (err, out, stderr) => {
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

let tail: Promise<unknown> = Promise.resolve();

/** `learn <args>` with the full argv. */
export function runLearn(args: string[]): Promise<LearnRun> {
	const cmd = process.env.LH_QUEUE_CMD;
	if (!cmd) return Promise.resolve({ ok: false, error: "read-only" });
	const result = tail.then(() => exec(cmd, args));
	tail = result;
	return result;
}

/** `learn flash <args>`. */
export function runFlash(args: string[]): Promise<LearnRun> {
	return runLearn(["flash", ...args]);
}
