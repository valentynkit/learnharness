import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { doubleEscapeProblems } from "../src/core/double-escape.ts";

// The two stored payloads behind the 2026-11-01 screenshots (chat_mvxt5pee).
const fencedQuestion =
	"A new loop counts the positive numbers:\\n\\n```rust\\nlet mut cnt = 0;\\nfor i in 0..a.len() {\\n    // <-- top of iteration i\\n    if a[i] > 0 { cnt += 1; }\\n}\\ncnt\\n```\\n\\nWhich statement is true at the top of **every** iteration?";
const singleBreakQuestion =
	'$s = "aab", t = "bba", i = 2$. What is\\n\\\\#_{a}(s[0..i]) - \\\\#_{a}(t[0..i])\\\\ ?';

describe("doubleEscapeProblems", () => {
	it("rejects a fenced block written on one line with literal \\n", () => {
		const problems = doubleEscapeProblems({ question: fencedQuestion });
		assert.equal(problems.length, 1);
		assert.match(problems[0]!, /^question /);
	});

	it("rejects a single literal \\n in prose", () => {
		const problems = doubleEscapeProblems({ question: singleBreakQuestion, options: [{ label: "x" }, { label: "a\\nb" }] });
		assert.deepEqual(problems.map((p) => p.split(" ")[0]), ["question", "options[1].label"]);
	});

	it("accepts the same question with real line breaks", () => {
		assert.deepEqual(doubleEscapeProblems({ question: fencedQuestion.replaceAll("\\n", "\n") }), []);
	});

	it("accepts a literal \\n inside backticks, TeX n-commands in math, and paths", () => {
		assert.deepEqual(
			doubleEscapeProblems({
				question: "What does `println!(\"a\\nb\")` print?",
				label: "$a \\neq b$ and $\\nabla f$",
				context: "Open C:\\new\\file.txt or https://x.dev/a\\nb",
			}),
			[],
		);
	});

	it("ignores non-string values", () => {
		assert.deepEqual(doubleEscapeProblems({ multiSelect: true, n: 3, options: [] }), []);
	});
});
