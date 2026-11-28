/** The eyebrow over a question, one word for the card, the dock and its collapsed bar
 *  (spec 2026-11-28 coherent UX §4.3). A run item says its place; the probe-phase tools keep
 *  their own names (owner 2026-10-09); then the kind. Pure. */
import { quizEyebrow } from "./quiz-run.ts";

export function eyebrowFor(tool: string, opts: { predict?: boolean; quizRun?: { item: number; of: number } | null } = {}): string {
	if (opts.quizRun) return quizEyebrow(opts.quizRun);
	if (tool === "probe") return "Probe";
	if (tool === "recall") return "Recall";
	if (tool === "quiz") return opts.predict ? "Prediction" : "Check";
	if (tool === "explain") return "Explain";
	return "Question";
}
