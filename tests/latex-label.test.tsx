// A \text in an option label survives JSON's \t decoding (audit 2026-11-28 §4 item 15, phase 6 plan Task 7).
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { QuestionDock } from "../components/question-dock.tsx";

test("an option label whose \\text became a tab renders the command", () => {
	const html = renderToStaticMarkup(
		<QuestionDock
			toolName="quiz"
			toolCallId="c1"
			input={{ question: "Cost?", options: [{ label: "$O(n)\text{ time}$" }, { label: "b" }], explanation: "e", correctAnswer: "b" } as never}
			expanded
			onExpand={() => {}}
			onSubmit={() => {}}
		/>,
	);
	assert.ok(!html.includes("\t"), "no raw tab left");
	assert.ok(html.includes("\\text{ time}"), "the command is whole in the TeX annotation");
	assert.match(html, /katex/);
});
