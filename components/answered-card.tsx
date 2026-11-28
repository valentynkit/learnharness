"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ConfidenceRail } from "@/components/confidence-rail";
import { GlyphMark } from "@/components/ui/glyph-mark";
import { ThinkingBlock } from "@/components/thinking-block";
import { Fold, ResultHeader } from "@/components/kit";
import { WHY_ATTR, registerWhy } from "@/components/why-registry";
import { PathText } from "@/components/file-path-chip";
import { ROLE, resultColor, type ResultTone } from "@/lib/type-roles";
import { cn } from "@/lib/utils";
import { ToolContentResponse } from "@/components/ai-elements/message";
import type { QuestionAnswerData } from "@/src/core";
import { GLOSSARY, VERDICT, answerForPresentation, calibration, parseAskInput, parseQuizInput, parseRun, quizEyebrow } from "@/src/core";

/**
 * Static rendering of an answered question (tool part in `output-available`).
 *
 * Quiz answers are GRADED: the verdict row, ✓/✗ marks, the correct answers,
 * and the Why. Ask answers are NOT graded — a plain record of what was said.
 * (The v1 bug this pins: ask answers must never get quiz grading UI.)
 * Explain answers are graded by the MODEL in its next reply, not by the
 * client — the card reveals his answer and the committed key, with NO
 * verdict (owner ruling 2026-09-27; spec 2026-11-28 coherent UX §7a.4).
 */
export function AnsweredCard({
	answer: savedAnswer,
	input,
}: {
	answer: QuestionAnswerData;
	input?: unknown;
}) {
	const answer = answerForPresentation(savedAnswer, input);
	const isGuess = answer.questionType === "predict";
	const missed = !isGuess && (answer.correct === false || answer.dontKnow);
	// A missed check opens its Why; a right one and a guess keep it folded; his toggle
	// (or `w`) wins (spec 2026-11-28 coherent UX §7a).
	const [whyToggled, setWhyOpen] = useState<boolean | null>(null);
	const whyOpen = whyToggled ?? missed;
	const cardRef = useRef<HTMLDivElement | null>(null);
	const hasWhy = answer.kind === "quiz" && !answer.dismissed && !!answer.explanation;
	// Every answered card registers, so `w` acts only on the newest one (spec 2026-11-28 coherent UX §5.1).
	useEffect(() => {
		return registerWhy({ el: () => cardRef.current, toggle: hasWhy ? () => setWhyOpen((v) => !(v ?? missed)) : undefined });
	}, [hasWhy, missed]);

	if (answer.dismissed) {
		return (
			<div ref={cardRef} {...{ [WHY_ATTR]: "" }} className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
				<span className="font-medium">{answer.questionText}</span> — skipped
			</div>
		);
	}

	const isQuiz = answer.kind === "quiz";
	const quizRun = parseRun(input);
	const isExplain = answer.kind === "explain";
	const selectedIdx = new Set(answer.answers.map((a) => a.index));
	const correctIdx = new Set(answer.correctIndices ?? []);
	// The question's own context rides the ORIGINAL CALL, not the answer
	// snapshot (owner, 2026-10-12): the details line — and, for ask
	// questions, option descriptions — re-render from the persisted
	// arguments, so every existing transcript shows them too. The lean
	// snapshot (what the model sees, compactAnswerForModel) is untouched;
	// any parse failure or absent input renders exactly the older card.
	const askInput = answer.kind === "ask" ? parseAskInput(input) : undefined;
	const parsedDetails = askInput?.details ?? (answer.kind === "quiz" ? parseQuizInput(input)?.details : undefined);
	const descByIndex = new Map((askInput?.options ?? []).map((o, i) => [i + 1, o.description]));
	// The verdict row (spec 2026-11-28 coherent UX §5.1): a guess stays neutral; a prediction
	// answered Don't know says so (phase 2 ruling 1). Calibration only when off (rating.ts).
	const verdict = answer.dontKnow ? VERDICT.dontKnow : isGuess ? VERDICT.guess : answer.correct ? VERDICT.right : VERDICT.missed;
	const offBy = isQuiz && !isGuess && !answer.dontKnow && answer.confidence != null ? calibration(answer.correct === true, answer.confidence) : null;
	const cal = offBy ? { text: offBy.text, tone: (offBy.tone === "again" ? "miss" : "neutral") as ResultTone } : undefined;

	return (
		<>
		{/* The reading channel LIFTED (owner round, 2026-10-05): thoughts
		    captured while reading are chronologically PRIOR to the question —
		    rendered as its own user-side block ABOVE the card. */}
		{answer.readingThinking && (
			<ThinkingBlock testId="reading-thinking-block" text={answer.readingThinking} defaultOpen />
		)}
		{/* [&>*:last-child]:mb-0 (owner round, 2026-10-07): the card's own
		    padding is the bottom rhythm when a row ends the card. */}
		<div
			ref={cardRef}
			{...{ [WHY_ATTR]: "" }}
			className="rounded-xl border bg-card p-4 text-card-foreground [&>*:last-child]:mb-0"
			data-testid="answered-card"
		>
			<div className={`mb-1 ${ROLE.eyebrow}`}>
				{quizRun ? quizEyebrow(quizRun) : null}
				{/* The tool's OWN name first (owner 2026-10-09): probe-phase
				    cards label Probe/Recall. No `tool` on old records: kind labels as before. */}
				{quizRun ? null : answer.tool === "probe"
					? "Probe"
					: answer.tool === "recall"
						? "Recall"
						: isQuiz
							? isGuess
								? "Prediction"
								: "Check"
							: isExplain
								? "Explain"
								: "Question"}
			</div>
			{isQuiz && (
				<div className="mb-2">
					<ResultHeader chip={verdict} calibration={cal} />
				</div>
			)}
			<div data-testid="answered-question" className={`mb-3 ${ROLE.reading}`}>
				<ToolContentResponse>{answer.questionText}</ToolContentResponse>
			</div>
			{parsedDetails && (
				// The details line, same markdown as the pending dock (owner, 2026-10-12).
				<div className={`mb-3 ${ROLE.reading}`}>
					<ToolContentResponse>{parsedDetails}</ToolContentResponse>
				</div>
			)}

			{((answer.options?.length ?? 0) > 0 || answer.other) && (
				<div className={`flex flex-col gap-1.5 ${ROLE.reading}`}>
					{answer.options?.map((opt) => {
						const sel = selectedIdx.has(opt.index);
						const key = isQuiz && correctIdx.has(opt.index);
						return (
							<div
								key={opt.index}
								className={cn(
									"flex items-center gap-2 rounded-lg border px-3 py-1.5",
									sel && !key && isGuess && "border-primary bg-accent",
									sel && !isQuiz && "border-primary bg-accent",
								)}
								style={optionTint(sel && key ? "good" : sel && isQuiz && !isGuess ? "miss" : null, !sel && key)}
							>
								{isQuiz && (
									// Zapf-Dingbats-derived SVG outlines (owner, round 6); see ui/glyph-mark.
									<span
										aria-hidden
										data-mark={sel && key ? "check" : sel && !key && !isGuess ? "x" : !sel && key ? "check" : undefined}
										className="flex shrink-0 items-center"
										style={key ? { color: resultColor("good") } : sel && !isGuess ? { color: resultColor("miss") } : undefined}
									>
										{(key || (sel && !isGuess)) && <GlyphMark kind={key ? "check" : "x"} className="size-3.5" />}
									</span>
								)}
								<span>
									<ToolContentResponse>{opt.label}</ToolContentResponse>
									{descByIndex.get(opt.index) && (
										// Ask-option subtext (owner, 2026-10-12); quiz options carry
										// none (owner ruling 2026-09-26).
										<ToolContentResponse className="lh-prose block text-xs text-muted-foreground">
											{descByIndex.get(opt.index)}
										</ToolContentResponse>
									)}
								</span>
							</div>
						);
					})}
					{/* The learner's own typed option is an OPTION — same container,
					    same selected styling as its siblings. Quotes keep his words. */}
					{answer.other && (
						<div
							data-testid="answered-other"
							className="flex items-center gap-2 rounded-lg border border-primary bg-accent px-3 py-1.5"
						>
							<span className={ROLE.hisWords}>“<PathText text={answer.other} />”</span>
						</div>
					)}
				</div>
			)}

			{answer.text && <div className={`mt-2 whitespace-pre-wrap ${ROLE.hisWords}`}>“<PathText text={answer.text} />”</div>}

			{/* The confidence record (owner round 6): the slider's rail, disc
			    removed. Quiz answers only, and only when a confidence exists. */}
			{isQuiz && answer.confidence != null && (
				<div className="mt-3 flex items-center gap-3" data-testid="answered-confidence">
					<ConfidenceRail value={answer.confidence} className="min-w-0 flex-1" />
					<span className={`w-9 shrink-0 text-right text-sm text-muted-foreground ${ROLE.numeric}`}>
						{answer.confidence}%
					</span>
				</div>
			)}

			{(answer.thinking ?? answer.note) && (
				// The same unified row, rail only inside the card (owner round five, 2026-10-07).
				<ThinkingBlock testId="your-thinking" text={answer.thinking ?? answer.note ?? ""} inCard />
			)}

			{/* Why: open on a miss or a don't-know, folded on a right answer or a guess
			    (spec 2026-11-28 coherent UX §5.1, §7a). */}
			{hasWhy && (
				<div className="mt-2" data-testid="tucked-explanation">
					<Fold label={GLOSSARY.why} testId="why-fold" open={whyOpen} onToggle={() => setWhyOpen(!whyOpen)}>
						<div className={ROLE.reading}>
							<ToolContentResponse>{answer.explanation}</ToolContentResponse>
						</div>
					</Fold>
				</div>
			)}

			{/* The explain reveal (owner ruling 2026-09-27): the committed key shown on
			    submit; no verdict, the model's next reply IS the grading. */}
			{isExplain && answer.committed && (
				<div className="mt-3">
					<div className={ROLE.label}>{GLOSSARY.key}</div>
					<div className={ROLE.reading}>
						<ToolContentResponse>{answer.committed}</ToolContentResponse>
					</div>
				</div>
			)}
		</div>
		</>
	);
}

/** An option row's border and fill in a result tone; a key he did not pick gets a light border. */
function optionTint(tone: ResultTone | null, unpickedKey: boolean): CSSProperties | undefined {
	if (tone) {
		const c = resultColor(tone);
		return { borderColor: `color-mix(in oklch, ${c} 60%, transparent)`, background: `color-mix(in oklch, ${c} 10%, transparent)` };
	}
	if (unpickedKey) return { borderColor: `color-mix(in oklch, ${resultColor("good")} 40%, transparent)` };
	return undefined;
}
