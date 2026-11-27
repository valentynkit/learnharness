"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
	CONFIDENCE_STOPS,
	DEFAULT_CONFIDENCE_INDEX,
	PAUSE_AFTER_FAILURES,
	RATING_NAMES,
	conceptsHandoffOf,
	isConfidentError,
	isTypingSurface,
	type ConceptPose,
	type ConceptResultDetails,
	type TodayBlock,
} from "@/src/core";
import { ConfidenceSlider, keyChip, label, typingTarget } from "@/components/flash-dock";
import { conceptCall } from "@/components/use-concepts";

export interface ConceptDockProps {
	chatId: string;
	pending: { toolCallId: string; pose: ConceptPose; posedAt: number } | null;
	revealed: { toolCallId: string; details: ConceptResultDetails } | null;
	onNext(): void;
	onEnd(): void;
	onToday?(today: TodayBlock): void;
	review?: boolean;
	today?: TodayBlock | null;
	/** Enter at the end-of-plan line: finish the Review. */
	onHandoff?(): void;
}

const draftKey = (id: string) => `lh.conceptDraft.${id}`;
function readDraft(id: string): string {
	try {
		return globalThis.localStorage?.getItem(draftKey(id)) ?? "";
	} catch {
		return "";
	}
}
function writeDraft(id: string, text: string): void {
	try {
		if (text) globalThis.localStorage?.setItem(draftKey(id), text);
		else globalThis.localStorage?.removeItem(draftKey(id));
	} catch {
		// no storage: the draft just lives in the box
	}
}

/** The dock for a concept card: the pending card, or its reveal. */
export function ConceptDock(props: ConceptDockProps) {
	if (props.pending) return <PendingConcept key={props.pending.toolCallId} {...props} pending={props.pending} />;
	if (props.revealed) return <ConceptReveal key={props.revealed.toolCallId} {...props} revealed={props.revealed} />;
	return null;
}

function PendingConcept({ chatId, pending, onEnd, onToday }: ConceptDockProps & { pending: NonNullable<ConceptDockProps["pending"]> }) {
	const { toolCallId, pose } = pending;
	const textRef = useRef<HTMLTextAreaElement | null>(null);
	const boxNode = useRef<HTMLTextAreaElement | null>(null);
	const [confIdx, setConfIdx] = useState(DEFAULT_CONFIDENCE_INDEX);
	const [hint, setHint] = useState(pose.hint ?? "");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const locked = useRef(false);
	const draftDone = useRef(false);
	// Answer time runs from the pose message, so a reload does not shorten it.
	const secs = () => Math.min(3600, Math.max(0, Math.round((Date.now() - pending.posedAt) / 1000)));

	useEffect(() => {
		const box = textRef.current;
		if (box && !box.value) box.value = readDraft(toolCallId);
	}, [toolCallId]);
	useEffect(
		() => () => {
			if (!draftDone.current) writeDraft(toolCallId, boxNode.current?.value ?? "");
		},
		[toolCallId],
	);

	const send = async (body: Record<string, unknown>) => {
		if (locked.current) return;
		locked.current = true;
		setBusy(true);
		setError("");
		const r = await conceptCall({ chatId, toolCallId, ...body });
		if (!r.ok) {
			setError(String(r.json.error ?? "could not save"));
			setBusy(false);
			locked.current = false;
			return;
		}
		draftDone.current = true;
		writeDraft(toolCallId, "");
		if (r.json.today) onToday?.(r.json.today as TodayBlock);
		// The record carries the result; the dock swaps when it arrives.
	};
	const submit = () => {
		const answer = (textRef.current?.value ?? "").trim();
		if (!answer) return;
		void send({ action: "answer", answer, conf: CONFIDENCE_STOPS[confIdx], secs: secs() });
	};
	const askHint = async () => {
		if (hint || busy) return;
		const r = await conceptCall({ chatId, toolCallId, action: "hint" });
		if (r.ok && typeof r.json.hint === "string") setHint(r.json.hint);
		else setError(String(r.json.error ?? "hint unavailable"));
	};
	const stepConf = (d: number) => setConfIdx((i) => Math.max(0, Math.min(CONFIDENCE_STOPS.length - 1, i + d)));

	const state = useRef({ onEnd });
	state.current = { onEnd };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			// Esc only leaves the answer box; q stops the deck.
			if (e.key === "Escape") {
				if (isTypingSurface(e)) (e.target as HTMLElement).blur?.();
				return;
			}
			if (typingTarget(e)) return;
			if (e.key === "q") {
				e.preventDefault();
				state.current.onEnd();
			} else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
				e.preventDefault();
				stepConf(e.key === "ArrowLeft" ? -1 : 1);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	return (
		<div data-testid="concept-dock" className="flex flex-col gap-3 px-4 py-3">
			<div className={label}>Concept</div>
			<p data-testid="concept-probe" className="font-prose text-sm">{pose.probe}</p>
			{hint && <p data-testid="concept-hint-text" className="font-prose text-sm italic text-muted-foreground">Hint: {hint}</p>}
			<textarea
				autoFocus
				ref={(el) => {
					textRef.current = el;
					if (el) boxNode.current = el;
				}}
				disabled={busy}
				rows={4}
				placeholder="Answer in your words. Enter checks, Shift+Enter new line, Alt+H hint, Alt+arrows confidence"
				data-testid="concept-answer"
				onChange={(e) => writeDraft(toolCallId, e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter" && !e.shiftKey) {
						e.preventDefault();
						submit();
					} else if (e.altKey && e.code === "KeyH") {
						e.preventDefault();
						if (pose.hintAvailable) void askHint();
					} else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
						e.preventDefault();
						stepConf(e.key === "ArrowLeft" ? -1 : 1);
					}
				}}
				className="min-h-24 w-full resize-y rounded-lg border bg-background px-3 py-2 font-prose text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
			/>
			<ConfidenceSlider idx={confIdx} onChange={setConfIdx} />
			<div className="flex items-center justify-between">
				<span className="flex gap-4">
					<button type="button" data-testid="concept-no-idea" disabled={busy} onClick={() => void send({ action: "surrender", secs: secs() })} className="font-ui text-xs text-muted-foreground hover:text-foreground">
						No idea, show key
					</button>
					{pose.hintAvailable && !hint && (
						<button type="button" data-testid="concept-hint" disabled={busy} onClick={() => void askHint()} className="font-ui text-xs text-muted-foreground hover:text-foreground">
							Hint <span className={keyChip}>Alt+H</span>
						</button>
					)}
				</span>
				<span className="font-ui text-xs text-muted-foreground">{busy ? "Checking…" : <><span className={keyChip}>Enter</span> check</>}</span>
			</div>
			{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
			<div className="flex justify-end font-ui text-xs text-muted-foreground">
				<button type="button" data-testid="concept-end" onClick={onEnd} className="hover:text-foreground">
					<span className={keyChip}>q</span> stop
				</button>
			</div>
		</div>
	);
}

function ConceptReveal({ chatId, revealed, onNext, onEnd, onToday, review, today, onHandoff }: ConceptDockProps & { revealed: NonNullable<ConceptDockProps["revealed"]> }) {
	const { toolCallId, details } = revealed;
	const g = details.graded;
	const [noting, setNoting] = useState(false);
	const [note, setNote] = useState("");
	const [flagged, setFlagged] = useState(!!details.flagged);
	const [error, setError] = useState("");
	const retryable = !g && details.failures > 0 && details.failures < PAUSE_AFTER_FAILURES;
	const handoff = review && today ? conceptsHandoffOf(today) : null;
	const pastPlan = !!review && !!today && today.concepts.state !== "in_plan" && today.concepts.state !== "empty" && today.concepts.left > 0;

	const retry = async () => {
		setError("");
		const r = await conceptCall({ chatId, toolCallId, action: "retry" });
		if (r.ok && r.json.today) onToday?.(r.json.today as TodayBlock);
		if (!r.ok) setError(String(r.json.error ?? "could not retry"));
		else if (r.json.failed && r.json.error) setError(`Review unavailable: ${String(r.json.error)}`);
	};
	const saveNote = async () => {
		const n = note.trim();
		if (!n) return;
		const r = await conceptCall({ chatId, toolCallId, action: "flag", note: n });
		if (!r.ok) {
			setError(String(r.json.error ?? "could not flag"));
			return;
		}
		setFlagged(true);
		setNoting(false);
	};

	const fns = useRef({ onNext, onEnd, onHandoff, handoff: !!handoff, pastPlan, retryable, graded: !!g, retry });
	fns.current = { onNext, onEnd, onHandoff, handoff: !!handoff, pastPlan, retryable, graded: !!g, retry };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || isTypingSurface(e)) return;
			const f = fns.current;
			if (e.key === "Enter") (f.handoff && f.onHandoff ? f.onHandoff : f.onNext)();
			else if (e.key === "k" && f.pastPlan) f.onNext();
			else if (e.key === "r" && f.retryable) void f.retry();
			else if (e.key === "b" && f.graded) setNoting(true);
			else if (e.key === "q") f.onEnd();
			else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	if (!g) {
		return (
			<div data-testid="concept-reveal" className="flex flex-col gap-2 px-4 py-3">
				<p className="font-prose text-sm italic text-muted-foreground">{details.surrendered ? "No idea" : `You said: ${details.answer}`}</p>
				<p data-testid="concept-grader-out" className="font-ui text-sm text-muted-foreground">
					grader unavailable{retryable ? " · r retry" : ""}
				</p>
				{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
				<div className="flex flex-wrap gap-x-4 gap-y-1 font-ui text-xs text-muted-foreground" data-testid="concept-footer">
					{retryable && <span><span className={keyChip}>r</span> retry</span>}
					<span><span className={keyChip}>Enter</span> next</span>
					<span><span className={keyChip}>q</span> stop</span>
				</div>
			</div>
		);
	}
	const confident = isConfidentError(details);
	return (
		<div data-testid="concept-reveal" className="flex flex-col gap-2 px-4 py-3">
			<p className="font-prose text-sm italic text-muted-foreground">{details.surrendered ? "No idea" : `You said: ${details.answer}`}</p>
			<p data-testid="concept-target" className="font-prose text-sm">Key: {g.target}</p>
			{g.key !== g.target && (
				<details className="font-prose text-sm text-muted-foreground">
					<summary className="cursor-pointer font-ui text-xs">Full key</summary>
					{g.key}
				</details>
			)}
			{g.feedback && <p data-testid="concept-feedback" className="font-prose text-sm">{g.feedback}</p>}
			<p data-testid="concept-rating" className={cn("font-ui text-sm", confident && "text-destructive")}>
				{RATING_NAMES[g.rating] ?? `Rating ${g.rating}`}
				{confident ? ` · confident error · you said ${details.conf}` : ""}
			</p>
			<p className={label}>{g.title}</p>
			{noting && (
				<input
					autoFocus
					value={note}
					placeholder="What is wrong with this grade? Enter saves"
					data-testid="concept-note-input"
					onChange={(e) => setNote(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							void saveNote();
						} else if (e.key === "Escape") setNoting(false);
					}}
					className="h-8 w-full rounded-lg border bg-background px-3 font-prose text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
				/>
			)}
			{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
			{handoff && (
				<div data-testid="concepts-handoff" className="flex flex-col gap-0.5 font-ui text-xs text-muted-foreground">
					<div>
						<span className="text-foreground">Concept cards</span> {handoff.done} done in {handoff.minutes} min ·{" "}
						<span className="text-[var(--res-good)]">{handoff.recalled} from memory</span> · <span className="text-[var(--res-help)]">{handoff.helped} with help</span> ·{" "}
						<span className="text-[var(--res-miss)]">{handoff.missed} missed</span>
					</div>
					<div className="text-right">Enter finish{handoff.more ? " · k more concept cards" : ""} · q stop</div>
				</div>
			)}
			<div className="flex flex-wrap gap-x-4 gap-y-1 font-ui text-xs text-muted-foreground" data-testid="concept-footer">
				{!handoff && <span><span className={keyChip}>Enter</span> next</span>}
				<span><span className={keyChip}>b</span> {flagged ? "flagged" : "flag"}</span>
				{!handoff && <span><span className={keyChip}>q</span> stop</span>}
			</div>
		</div>
	);
}
