import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { getClaudeBinary } from "./binary.ts";
import { inspectClaudeInstallation, readClaudeVersion, type ReadClaudeVersion } from "./installation.ts";
import type { RunClaude } from "./stream.ts";

export class ClaudeLaunchError extends Error {}

/** Injectable seams keep all verification offline; production uses the installed CLI. */
export function createClaudeLauncher({
	findBinary = getClaudeBinary,
	readVersion = readClaudeVersion,
	spawnProcess = spawn,
}: {
	findBinary?: () => string | null;
	readVersion?: ReadClaudeVersion;
	spawnProcess?: typeof spawn;
} = {}): RunClaude {
	// A settled verdict per binary file; the version probe spawns a process, so it runs once per binary build.
	const verdicts = new Map<string, Awaited<ReturnType<typeof inspectClaudeInstallation>>>();
	return async (args, options) => {
		if (options.signal?.aborted) throw new ClaudeLaunchError("Request was aborted");
		const binary = findBinary();
		if (!binary) return null;
		let key: string | null = null;
		try { key = `${binary}\0${statSync(binary).mtimeMs}`; } catch { /* unstatable: probe every time */ }
		let status = key ? verdicts.get(key) : undefined;
		if (!status) {
			status = await inspectClaudeInstallation(() => binary, readVersion);
			if (key && status.state !== "version-unchecked") verdicts.set(key, status);
		}
		if (status.state === "update-required") {
			throw new ClaudeLaunchError(`Claude Code ${status.version} requires an update. LearnHarness requires at least ${status.minimumVersion}; update Claude Code outside LearnHarness.`);
		}
		if (status.state !== "meets-minimum") {
			throw new ClaudeLaunchError("Claude Code's version could not be checked. Check your installation outside LearnHarness and try again.");
		}
		if (options.signal?.aborted) throw new ClaudeLaunchError("Request was aborted");
		return spawnProcess(binary, args, { cwd: options.cwd, env: options.env, stdio: "pipe" });
	};
}
