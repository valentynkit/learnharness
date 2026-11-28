"use client";

import { ToolContentResponse } from "@/components/ai-elements/message";
import { Fold, ResultHeader } from "@/components/kit";
import { ROLE } from "@/lib/type-roles";
import { GLOSSARY, VERDICT, parseRun, quizEyebrow, type ArtifactPartProps } from "@/src/core";

/**
 * The practice transcript cards (practice sessions, owner design
 * 2026-10-04): three quiet records in the stream —
 *
 * - ProblemCard — a posed problem: the statement, compact-expandable
 *   (like every card here; the dock is the working surface, this is the
 *   record). The commitment NEVER renders — only the call's statement.
 * - ConcludeCard — the conclusion: the verdict row, the agent's note on
 *   his answer, the model solution, and a Details fold (spec 2026-11-28
 *   coherent UX §5.3). A dismissal synthesis renders as one muted line.
 * - ThinkingCard — his submission ("Your answer"), the unified rail row.
 */

import { useEffect, useState } from "react";

import { ThinkingBlock } from "@/components/thinking-block";

/* TARGET NAMES (owner round 17, 2026-10-06): targets are normalized to
 * opaque node ids at the record seam (owner round 9 — the mastery trace
 * groups on them), so the drawer resolves names at render time. One
 * lazy module-cached fetch of the graph view (the id → name map is a
 * few KB); failures degrade to raw ids — observability never breaks the
 * card. */
let nodeNameMapPromise: Promise<Record<string, string>> | null = null;
function nodeNameMap(): Promise<Record<string, string>> {
	nodeNameMapPromise ??= fetch("/api/graph")
		.then((r) => (r.ok ? r.json() : { nodes: [] }))
		.then((g: { nodes?: Array<{ id?: unknown; name?: unknown }> }) =>
			Object.fromEntries(
				(g.nodes ?? [])
					.filter((n) => typeof n.id === "string")
					.map((n) => [n.id as string, typeof n.name === "string" ? (n.name as string) : (n.id as string)]),
			),
		)
		.catch(() => ({}));
	return nodeNameMapPromise;
}

/** The practice-thinking marker's details (native-messages.ts). */
export interface PracticeThinkingData {
	problemCallId: string;
	/** Legacy records (pre 2026-10-05) carry the old two-lane flag; ignored. */
	commit?: boolean;
	text: string;
}

export function ProblemCard({ part }: ArtifactPartProps) {
	// Always open, no chevron (owner round, 2026-10-05): the record IS the
	// statement — same container + eyebrow discipline as the answered card
	// and the dock (which mirrors this in Slice D). The commitment never
	// renders — only the call's statement.
	const input = (part.input ?? {}) as { statement?: string };
	const statement = typeof input.statement === "string" ? input.statement : "";
	const run = parseRun(part.input);
	return (
		<div data-testid="problem-card" className="lh-card-enter my-1 rounded-xl border bg-card p-4">
			<div className={`mb-1 ${ROLE.eyebrow}`}>{run ? quizEyebrow(run) : "Problem"}</div>
			<div className={ROLE.reading}>
				<ToolContentResponse>{statement}</ToolContentResponse>
			</div>
		</div>
	);
}

/** A conclude outcome as a verdict (spec 2026-11-28 coherent UX §5.2): moving on is a miss too. */
const OUTCOME_VERDICT: Record<string, keyof typeof VERDICT> = {
	solved: "right",
	solvedWithHints: "partly",
	movedOn: "missed",
	surrendered: "missed",
};

export function ConcludeCard({ part }: ArtifactPartProps) {
	// The model solution committed at pose time (part.reveal, the view-seam join), shown
	// verbatim; legacy inputs that carry their own solutionReveal fall back to it.
	const input = (part.input ?? {}) as { outcome?: string; verdict?: string; solutionReveal?: string };
	const outcome = typeof input.outcome === "string" ? input.outcome : "";
	const verdict = typeof input.verdict === "string" ? input.verdict : "";
	const reveal =
		typeof part.reveal === "string" ? part.reveal : typeof input.solutionReveal === "string" ? input.solutionReveal : "";

	if (outcome === "dismissed") {
		return (
			<div data-testid="conclude-card" className={`my-1 px-1 ${ROLE.chrome}`}>
				{GLOSSARY.problemDismissed}
			</div>
		);
	}

	const v = Object.hasOwn(OUTCOME_VERDICT, outcome) ? OUTCOME_VERDICT[outcome] : undefined;
	const run = parseRun(part.problemInput);
	const missClass = typeof (input as { missClass?: unknown }).missClass === "string" ? (input as { missClass: string }).missClass : "";
	return (
		<div data-testid="conclude-card" className="lh-card-enter relative my-1 rounded-xl border bg-card p-4">
			<div className={`mb-1 ${ROLE.eyebrow}`}>{run ? quizEyebrow(run) : "Concluded"}</div>
			{v && (
				<div className="mb-2">
					<ResultHeader chip={VERDICT[v]} />
					{/* A quiz item's miss class, visible (spec 2026-11-28 coherent UX §5.2). */}
					{run && missClass && <div className={`mt-1 ${ROLE.chrome}`}>{GLOSSARY.miss}: {missClass}</div>}
				</div>
			)}
			{verdict.length > 0 && (
				<div>
					<div className={ROLE.label}>{GLOSSARY.onYourAnswer}</div>
					<div className={ROLE.reading}>
						<ToolContentResponse>{verdict}</ToolContentResponse>
					</div>
				</div>
			)}
			{reveal.length > 0 && (
				<>
					<div className="my-3 border-t" />
					<div>
						<div className={`mb-0.5 ${ROLE.label}`}>{GLOSSARY.modelSolution}</div>
						<div className={ROLE.reading}>
							<ToolContentResponse>{reveal}</ToolContentResponse>
						</div>
					</div>
				</>
			)}
			<div className="mt-3">
				<DetailsFold
					concludeInput={input}
					problemInput={(part.problemInput ?? {}) as { mode?: unknown; target?: unknown }}
				/>
			</div>
		</div>
	);
}

/** Every field the agent filled in the problem and conclude calls, folded (spec 2026-11-28
 *  coherent UX §5.3). Statement and model solution stay out: they are the visible card. Target
 *  names resolve when it opens. */
export function DetailsFold({
	concludeInput,
	problemInput,
	defaultOpen = false,
}: {
	concludeInput: { outcome?: string; rung?: unknown; missClass?: unknown; retest?: unknown };
	problemInput: { mode?: unknown; target?: unknown };
	defaultOpen?: boolean;
}) {
	const [open, setOpen] = useState(defaultOpen);
	const [names, setNames] = useState<Record<string, string> | null>(null);
	const targets = Array.isArray(problemInput.target)
		? problemInput.target.filter((t): t is string => typeof t === "string")
		: [];
	useEffect(() => {
		if (!open || targets.length === 0 || names) return;
		let alive = true;
		void nodeNameMap().then((m) => {
			if (alive) setNames(m);
		});
		return () => {
			alive = false;
		};
	}, [open, targets.length, names]);

	const mode = typeof problemInput.mode === "string" ? problemInput.mode : "";
	const rung = typeof concludeInput.rung === "string" ? concludeInput.rung : "";
	const miss = typeof concludeInput.missClass === "string" ? concludeInput.missClass : "";
	const retest = typeof concludeInput.retest === "boolean" ? concludeInput.retest : undefined;
	const outcome = typeof concludeInput.outcome === "string" ? concludeInput.outcome : "";
	if (!mode && targets.length === 0 && !rung && !miss && retest === undefined) return null;

	const rows: [string, string][] = [
		["Mode", mode || "—"],
		["Targets", targets.length === 0 ? "untagged" : targets.map((t) => names?.[t] ?? t).join(", ")],
		["Outcome", outcome || "—"],
		["Hint rung", rung || "none"],
		["Miss class", miss || "none"],
		["Retest", retest === undefined ? "—" : retest ? "yes" : "no"],
	];
	return (
		<Fold label={GLOSSARY.details} testId="details" open={open} onToggle={() => setOpen((o) => !o)}>
			<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
				{rows.map(([k, val]) => (
					<div key={k} className="contents">
						<dt className={ROLE.label}>{k}</dt>
						<dd className={`text-xs ${ROLE.numeric}`}>{val}</dd>
					</div>
				))}
			</dl>
		</Fold>
	);
}

export function ThinkingCard({ data }: { data: PracticeThinkingData }) {
	// The unified row (owner rounds, 2026-10-05): one style, one label —
	// 50%-italic quote block on expand. Legacy records' commit flag is
	// deliberately unread (one lane now). A TRANSCRIPT row (owner round,
	// 2026-10-07): full-width band + rail, arriving expanded.
	return <ThinkingBlock testId="thinking-card" label={GLOSSARY.yourAnswer} text={data.text} defaultOpen />;
}
