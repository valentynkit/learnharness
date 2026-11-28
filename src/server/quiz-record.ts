/**
 * Graded quiz items go to the learn CLI (`learn quiz item`), so Today and Week count quizzes
 * (spec 2026-11-28 coherent UX §5.2). Called after every persist; the CLI dedups by key, this
 * set only saves repeat calls in one server process. Never throws.
 */
import { quizItems } from "../core/quiz-run.ts";
import type { LhMessage } from "../core/native-messages.ts";
import { runLearn, type LearnRun } from "./learn-cli.ts";

const sent = new Set<string>();

export function resetQuizRecordCache(): void {
	sent.clear();
}

export async function recordQuizItems(
	chatId: string,
	messages: readonly LhMessage[],
	run: (args: string[]) => Promise<LearnRun> = runLearn,
): Promise<void> {
	for (const item of quizItems(messages, chatId)) {
		if (sent.has(item.key)) continue;
		const args = ["quiz", "item", "--key", item.key, "--run", item.runId, "--item", String(item.item), "--of", String(item.of), "--verdict", item.verdict];
		if (item.conf !== null) args.push("--conf", String(item.conf));
		try {
			const res = await run(args);
			if (res.ok) sent.add(item.key);
			else if (res.error !== "read-only") console.warn(`[quiz ${chatId}] not recorded: ${res.error}`);
		} catch (err) {
			console.warn(`[quiz ${chatId}] not recorded:`, err);
		}
	}
}
