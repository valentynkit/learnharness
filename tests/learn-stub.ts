/** A stub `learn` binary ($LH_QUEUE_CMD) that prints the contract fixtures and logs its argv. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const FIXTURES = path.join(import.meta.dirname, "fixtures", "learn");

export function installLearnStub(): { dir: string; argv: () => string[]; failWith: (msg: string | null) => void; cleanup: () => void } {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-learn-stub-"));
	const log = path.join(dir, "argv.log");
	const failFile = path.join(dir, "fail");
	const cmd = path.join(dir, "learn");
	fs.writeFileSync(
		cmd,
		`#!/bin/sh
printf '%s\\n' "$*" >> "${log}"
if [ -f "${failFile}" ]; then cat "${failFile}" >&2; exit 2; fi
case "$1" in
  today) cat "${FIXTURES}/today.json" ;;
  week) case "$*" in *"--weeks-ago 1"*) cat "${FIXTURES}/week-last.json" ;; *) cat "${FIXTURES}/week.json" ;; esac ;;
  *) echo '{}' ;;
esac
`,
		{ mode: 0o755 },
	);
	process.env.LH_QUEUE_CMD = cmd;
	return {
		dir,
		argv: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf-8").trim().split("\n").filter(Boolean) : []),
		failWith: (msg) => (msg === null ? fs.rmSync(failFile, { force: true }) : fs.writeFileSync(failFile, `${msg}\nsecond line\n`)),
		cleanup: () => {
			delete process.env.LH_QUEUE_CMD;
			fs.rmSync(dir, { recursive: true, force: true });
		},
	};
}
