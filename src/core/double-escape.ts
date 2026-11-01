/**
 * Double-escaped tool text: the model sometimes JSON-encodes a string field
 * twice, so the record holds backslash-n where a line break belongs and the
 * card shows `\n` literally (chat_mvxt5pee, 7 of 31 calls). The rule runs at
 * the call boundary and returns the call to the model to resend; the display
 * repair in math-delims stays only for records saved before this check.
 *
 * A field is flagged only when it holds no real line break and either opens
 * a code fence with a literal `\n`, or has a literal `\n` outside code that
 * is not a TeX command (`\neq`, `\nabla`) or part of a path or URL.
 */
import { knownTexCommand, readContentSpans } from "./content-reader.ts";

function looksDoubleEscaped(text: string): boolean {
	if (text.includes("\n") || !text.includes("\\n")) return false;
	if (/```[\w+-]*\\n/.test(text)) return true;
	return readContentSpans(text).some((span) => {
		if (span.kind === "code") return false;
		for (const m of span.raw.matchAll(/(\\+)(n[A-Za-z]*)/g)) {
			if (m[1]!.length % 2 === 0) continue;
			if (span.kind === "math" && knownTexCommand(m[2]!)) continue;
			const word = span.raw.slice(0, m.index).split(/\s/).at(-1) ?? "";
			if (/^(?:[A-Za-z]:[\\/]|https?:\/\/|\/)/.test(word + m[0])) continue;
			return true;
		}
		return false;
	});
}

/** One problem per free-text field that looks double-escaped, named by its
 *  argument path (`question`, `options[2].label`). */
export function doubleEscapeProblems(args: unknown): string[] {
	const problems: string[] = [];
	const walk = (value: unknown, path: string) => {
		if (typeof value === "string") {
			if (looksDoubleEscaped(value)) {
				problems.push(
					`${path} contains the two characters backslash-n where a line break belongs: the arguments were escaped twice. ` +
						"Resend with real line breaks and single backslashes in LaTeX. If you meant a literal \\n, put it in backticks.",
				);
			}
		} else if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
		else if (value && typeof value === "object") {
			for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
		}
	};
	walk(args, "");
	return problems;
}
