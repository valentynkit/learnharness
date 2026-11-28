"use client";

import { useEffect, useRef, useState } from "react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { ReviewReveal } from "@/components/review-reveal";
import { FooterKeys, Notice } from "@/components/kit";
import { ROLE, resultColor } from "@/lib/type-roles";
import { cn } from "@/lib/utils";
import {
	CONFIDENCE_STOPS,
	GLOSSARY,
	DEFAULT_CONFIDENCE_INDEX,
	PAUSE_AFTER_FAILURES,
	conceptReveal,
	conceptsHandoffOf,
	isTypingSurface,
	switchOf,
	type ConceptPose,
	type ConceptResultDetails,
	type TodayBlock,
} from "@/src/core";
import { ConfidenceSlider, keyChip, typingTarget } from "@/components/flash-dock";
import { CONCEPTS_ENABLED } from "@/components/review-progress";
import { conceptCall } from "@/components/use-concepts";

const FLAG_REASONS = [
	{ reason: "unclear", text: "Question unclear" },
	{ reason: "key-wrong", text: "Answer key wrong" },
	{ reason: "misjudged", text: "Grader misjudged me" },
	{ reason: "missed", text: "Fine, I missed" },
] as const;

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
	/** `d`: serve a card of the other deck. */
	onSwitch?(): void;
	conceptsEnabled?: boolean;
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
	const [options, setOptions] = useState<string[] | undefined>(pose.options);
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
	const showOptions = async () => {
		if (options || busy) return;
		const r = await conceptCall({ chatId, toolCallId, action: "options" });
		if (r.ok && Array.isArray(r.json.options)) setOptions(r.json.options as string[]);
		else setError(String(r.json.error ?? "options unavailable"));
	};
	const pickOption = (i: number) => {
		const text = options?.[i];
		if (text) void send({ action: "answer", answer: text, conf: CONFIDENCE_STOPS[confIdx], secs: secs() });
	};
	const askHint = async () => {
		if (hint || busy) return;
		const r = await conceptCall({ chatId, toolCallId, action: "hint" });
		if (r.ok && typeof r.json.hint === "string") setHint(r.json.hint);
		else setError(String(r.json.error ?? "hint unavailable"));
	};
	const stepConf = (d: number) => setConfIdx((i) => Math.max(0, Math.min(CONFIDENCE_STOPS.length - 1, i + d)));

	const surrender = () => void send({ action: "surrender", secs: secs() });
	const state = useRef({ onEnd, pickOption, hasOptions: !!options, askHint, showOptions, canHint: !!pose.hintAvailable, canOptions: !!pose.hasOptions, busy, surrender });
	state.current = { onEnd, pickOption, hasOptions: !!options, askHint, showOptions, canHint: !!pose.hintAvailable, canOptions: !!pose.hasOptions, busy, surrender };
	const optionsBox = useRef<HTMLDivElement | null>(null);
	// Revealed options take the focus, so Enter cannot land on a surrender button.
	useEffect(() => {
		if (options) optionsBox.current?.querySelector<HTMLElement>("button")?.focus();
	}, [options]);
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.altKey && e.code === "KeyH" && !e.metaKey && !e.ctrlKey) {
				e.preventDefault();
				if (state.current.canHint) void state.current.askHint();
				return;
			}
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
			} else if (e.key === "o" && state.current.canOptions && !state.current.hasOptions) {
				e.preventDefault();
				void state.current.showOptions();
			} else if (state.current.busy) {
				// Grading: the answer is in, nothing below changes it.
				return;
			} else if (e.key === "0") {
				e.preventDefault();
				state.current.surrender();
			} else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
				e.preventDefault();
				stepConf(e.key === "ArrowLeft" ? -1 : 1);
			} else if (/^[1-4]$/.test(e.key) && state.current.hasOptions) {
				e.preventDefault();
				state.current.pickOption(Number(e.key) - 1);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	return (
		<div data-testid="concept-dock" className="flex flex-col gap-3 px-4 py-3">
			<div className={ROLE.eyebrow}>{pose.format ? `Concept card · ${pose.format}` : "Concept card"}</div>
			{pose.setup && <div className={ROLE.reading}><ToolContentResponse>{pose.setup}</ToolContentResponse></div>}
			{pose.code && <ToolContentResponse>{`\`\`\`${pose.lang ?? ""}\n${pose.code}\n\`\`\``}</ToolContentResponse>}
			<p data-testid="concept-probe" className={ROLE.reading}>{pose.probe}</p>
			{pose.give && pose.give.length > 0 && (
				<p data-testid="concept-give" className={`${ROLE.label} text-sm`}>{GLOSSARY.give}: {pose.give.join(" · ")}</p>
			)}
			{hint && <p data-testid="concept-hint-text" className={ROLE.reading}>Hint: {hint}</p>}
			{options ? (
				<div ref={optionsBox} className="flex flex-col gap-2" data-testid="concept-options">
					{options.map((o, i) => (
						<button key={i} type="button" data-testid="concept-option" disabled={busy} onClick={() => pickOption(i)} className={`flex items-baseline gap-2 rounded-lg border bg-background px-3 py-2 text-left hover:bg-muted ${ROLE.reading}`}>
							<span className={keyChip}>{i + 1}</span>
							{o}
						</button>
					))}
				</div>
			) : (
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
						} else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
							e.preventDefault();
							stepConf(e.key === "ArrowLeft" ? -1 : 1);
						}
					}}
					className={`min-h-24 w-full resize-y rounded-lg border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring ${ROLE.hisWords}`}
				/>
			)}
			<ConfidenceSlider idx={confIdx} onChange={setConfIdx} disabled={busy} />
			<div className="flex items-center justify-between">
				<span className="flex gap-4">
					{pose.hasOptions && !options ? (
						<button key="show-options" type="button" data-testid="concept-show-options" disabled={busy} onClick={() => void showOptions()} className="font-ui text-xs text-muted-foreground hover:text-foreground">
							{GLOSSARY.showOptions} <span className={keyChip}>o</span>
						</button>
					) : (
						<button key="show-key" type="button" data-testid="concept-no-idea" disabled={busy} onClick={surrender} className="font-ui text-xs text-muted-foreground hover:text-foreground">
							{GLOSSARY.dontKnow} <span className={keyChip}>0</span>
						</button>
					)}
					{pose.hintAvailable && !hint && (
						<button type="button" data-testid="concept-hint" disabled={busy} onClick={() => void askHint()} className="font-ui text-xs text-muted-foreground hover:text-foreground">
							Hint <span className={keyChip}>Alt+H</span>
						</button>
					)}
				</span>
				{busy ? <span className={ROLE.chrome}>Checking…</span> : <FooterKeys keys={options ? [{ k: `1-${options.length}`, label: "choose" }] : [{ k: "Enter", label: "check" }]} />}
			</div>
			{error && <Notice level="error" text={error} />}
			<div className="flex justify-end font-ui text-xs text-muted-foreground">
				<button type="button" data-testid="concept-end" onClick={onEnd} className="hover:text-foreground">
					<span className={keyChip}>q</span> stop
				</button>
			</div>
		</div>
	);
}

function ConceptReveal({ chatId, revealed, onNext, onEnd, onToday, review, today, onHandoff, onSwitch, conceptsEnabled = CONCEPTS_ENABLED }: ConceptDockProps & { revealed: NonNullable<ConceptDockProps["revealed"]> }) {
	const { toolCallId, details } = revealed;
	const g = details.graded;
	const [flagging, setFlagging] = useState(false);
	const [voided, setVoided] = useState(!!details.voided);
	const [noteOpen, setNoteOpen] = useState(false);
	const hasNote = !!conceptReveal(details)?.note;
	const [flagged, setFlagged] = useState(!!details.flagged);
	const [error, setError] = useState("");
	const retryable = !g && details.failures > 0 && details.failures < PAUSE_AFTER_FAILURES;
	const handoff = review && today ? conceptsHandoffOf(today) : null;
	const pastPlan = !!review && !!today && today.concepts.state !== "in_plan" && today.concepts.state !== "empty" && today.concepts.left > 0;

	const sw = review && today && onSwitch ? switchOf(today, "concepts", conceptsEnabled) : null;

	const retry = async () => {
		setError("");
		const r = await conceptCall({ chatId, toolCallId, action: "retry" });
		if (r.ok && r.json.today) onToday?.(r.json.today as TodayBlock);
		if (!r.ok) setError(String(r.json.error ?? "could not retry"));
		else if (r.json.failed && r.json.error) setError(`Review unavailable: ${String(r.json.error)}`);
	};
	const flag = async (reason: string) => {
		const r = await conceptCall({ chatId, toolCallId, action: "flag", reason });
		if (!r.ok) {
			setError(String(r.json.error ?? "could not flag"));
			return;
		}
		setFlagged(true);
		setVoided(!!r.json.voided);
		setFlagging(false);
	};

	const fns = useRef({ onNext, onEnd, onHandoff, handoff: !!handoff, pastPlan, retryable, graded: !!g, retry, hasNote, flagging, flag, flagged, onSwitch, sw: !!sw });
	fns.current = { onNext, onEnd, onHandoff, handoff: !!handoff, pastPlan, retryable, graded: !!g, retry, hasNote, flagging, flag, flagged, onSwitch, sw: !!sw };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || isTypingSurface(e)) return;
			const f = fns.current;
			if (f.flagging) {
				if (e.key === "Escape") setFlagging(false);
				else if (/^[1-4]$/.test(e.key)) void f.flag(FLAG_REASONS[Number(e.key) - 1]!.reason);
				else return;
				e.preventDefault();
				return;
			}
			if (e.key === "Enter") (f.handoff && f.onHandoff ? f.onHandoff : f.onNext)();
			else if (e.key === "k" && f.pastPlan) f.onNext();
			else if (e.key === "d" && f.sw && f.onSwitch) f.onSwitch();
			else if (e.key === "r" && f.retryable) void f.retry();
			else if (e.key === "b" && f.graded && !f.flagged) setFlagging(true);
			else if (e.key === "n" && f.hasNote) setNoteOpen((v) => !v);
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
				<div>
					<div className={ROLE.label}>{GLOSSARY.yourAnswer}</div>
					<p className={`whitespace-pre-wrap ${ROLE.hisWords}`}>{details.surrendered ? GLOSSARY.dontKnow : details.answer}</p>
				</div>
				<div data-testid="concept-grader-out">
					{retryable ? (
						<Notice level="warn" text="Grader unavailable." action={{ label: "Retry", onClick: () => void retry() }} />
					) : (
						<Notice level="info" text="Grader unavailable; this answer stays ungraded. Enter moves on." />
					)}
				</div>
				{error && <Notice level="error" text={error} />}
				<div data-testid="concept-footer">
					<FooterKeys keys={[{ k: "r", label: "retry", show: retryable }, { k: "Enter", label: "next" }, { k: "q", label: "stop" }]} />
				</div>
			</div>
		);
	}
	const conceptModel = conceptReveal(details);
	return (
		<div data-testid="concept-reveal" className="flex flex-col gap-2 px-4 py-3">
			{conceptModel && <ReviewReveal model={conceptModel} noteOpen={noteOpen} onToggleNote={() => setNoteOpen((v) => !v)} />}
			{flagging && (
				<div data-testid="flag-reasons" className="flex flex-wrap gap-2">
					{FLAG_REASONS.map((f, i) => (
						<button key={f.reason} type="button" data-testid="flag-reason" onClick={() => void flag(f.reason)} className="flex items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1 font-ui text-sm hover:bg-muted">
							<span className={keyChip}>{i + 1}</span>
							{f.text}
						</button>
					))}
				</div>
			)}
			{voided && <p data-testid="concept-voided" className="font-ui text-sm text-muted-foreground">Not counted: this review does not count toward your schedule.</p>}
			{error && <Notice level="error" text={error} />}
			{handoff && (
				<div data-testid="concepts-handoff" className="flex flex-col gap-0.5 font-ui text-xs text-muted-foreground">
					<div>
						<span className="text-foreground">Concept cards</span> {handoff.done} done in {handoff.minutes} min ·{" "}
						<span style={{ color: resultColor("good") }}>{handoff.recalled} from memory</span> · <span style={{ color: resultColor("help") }}>{handoff.helped} with help</span> ·{" "}
						<span style={{ color: resultColor("miss") }}>{handoff.missed} missed</span>
					</div>
					<div className="text-right">Enter finish{handoff.more ? " · k more concept cards" : ""} · q stop</div>
				</div>
			)}
			<div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-ui text-xs text-muted-foreground" data-testid="concept-footer">
				<FooterKeys keys={[{ k: "Enter", label: "next", show: !handoff }, { k: "b", label: flagged ? "flagged" : "flag" }, { k: "n", label: "note", show: hasNote }]} />
				{sw && (
					<button type="button" data-testid="concept-switch" onClick={onSwitch} className="hover:text-foreground">
						<span className={keyChip}>d</span> {sw.name} · {sw.left} left
					</button>
				)}
				{!handoff && <FooterKeys keys={[{ k: "q", label: "stop" }]} />}
			</div>
		</div>
	);
}
