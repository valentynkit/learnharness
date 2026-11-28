"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ReviewReveal } from "@/components/review-reveal";
import { FooterKeys, Notice } from "@/components/kit";
import { ROLE } from "@/lib/type-roles";
import { cn } from "@/lib/utils";
import { GLOSSARY, CONFIDENCE_STOPS, DEFAULT_CONFIDENCE_INDEX, flashReveal, handoffOf, enterSwitchesOf, isTypingSurface, switchOf, type FlashItem, type FlashResultDetails, type TodayBlock } from "@/src/core";
import { CONFIDENCE_COLORS, confidenceRailStyle } from "@/components/confidence-rail";
import { CONCEPTS_ENABLED, ReviewHandoff } from "@/components/review-progress";

export interface FlashDockProps {
	chatId: string;
	/** `posedAt`: the pose message's timestamp; answer time runs from it. */
	pending: { toolCallId: string; item: FlashItem; posedAt?: number } | null;
	revealed: { toolCallId: string; details: FlashResultDetails } | null;
	onNext(): void;
	onAsk(ask: "explain" | "similar" | "code"): void;
	/** `q`: stop for now. */
	onEnd(): void;
	/** The day's numbers an answer returns (Review chats). */
	onToday?(today: TodayBlock): void;
	/** A Review chat: the reveal shows the hand-off when Problems leaves its plan. */
	review?: boolean;
	today?: TodayBlock | null;
	conceptsEnabled?: boolean;
	/** Enter at the hand-off: start the next deck, or finish the Review. */
	onHandoff?(): void;
	/** `d`: serve a card of the other deck. */
	onSwitch?(): void;
	/** The next card is being fetched. */
	loadingNext?: boolean;
}

const JUDGE_OUT = "grader unavailable";
const draftKey = (toolCallId: string) => `lh.flashDraft.${toolCallId}`;

function readDraft(toolCallId: string): string {
	try {
		return globalThis.localStorage?.getItem(draftKey(toolCallId)) ?? "";
	} catch {
		return "";
	}
}

function writeDraft(toolCallId: string, text: string): void {
	try {
		if (text) globalThis.localStorage?.setItem(draftKey(toolCallId), text);
		else globalThis.localStorage?.removeItem(draftKey(toolCallId));
	} catch {
		// no storage: the draft just lives in the box
	}
}
export const keyChip = "rounded border border-border px-1 font-mono text-[11px] text-foreground";
const label = "font-ui text-xs font-medium uppercase tracking-wide text-muted-foreground";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; json: Record<string, unknown> }> {
	try {
		const res = await fetch("/api/flash", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		return { ok: res.ok, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
	} catch {
		return { ok: false, json: { error: "network error" } };
	}
}

/** A text field that keeps its own keys; a focused slider does not (arrows and digits stay the dock's). */
export function typingTarget(e: KeyboardEvent): boolean {
	if (!isTypingSurface(e)) return false;
	const t = e.target as HTMLInputElement;
	return !(t.tagName === "INPUT" && t.type === "range");
}

/** The dock for a flash card: the pending card, or its reveal. */
export function FlashDock(props: FlashDockProps) {
	if (props.pending) return <PendingCard key={props.pending.toolCallId} {...props} pending={props.pending} />;
	if (props.revealed) return <Reveal key={props.revealed.toolCallId} {...props} revealed={props.revealed} />;
	return null;
}

export function ConfidenceSlider({ idx, onChange, disabled }: { idx: number; onChange(i: number): void; disabled?: boolean }) {
	return (
		<div className="flex items-center gap-3">
			<span className={cn(label, disabled && "opacity-50")}>{GLOSSARY.confidence}</span>
			<div className={cn("relative h-4 min-w-0 flex-1", disabled && "opacity-40")}>
				<div
					aria-hidden
					className="pointer-events-none absolute top-1/2 left-2 right-2 h-1.5 -translate-y-1/2 rounded-full border border-border"
					style={confidenceRailStyle(CONFIDENCE_STOPS[idx]!)}
				/>
				<input
					type="range"
					min={0}
					max={100}
					step={1}
					value={CONFIDENCE_STOPS[idx]}
					disabled={disabled}
					aria-label={GLOSSARY.confidence}
					data-testid="confidence-slider"
					onChange={(e) => {
						const v = Number(e.target.value);
						let best = 0;
						for (let i = 1; i < CONFIDENCE_STOPS.length; i++) {
							if (Math.abs(CONFIDENCE_STOPS[i]! - v) < Math.abs(CONFIDENCE_STOPS[best]! - v)) best = i;
						}
						onChange(best);
					}}
					style={{ color: CONFIDENCE_COLORS[idx] }}
					className={cn(
						"absolute inset-0 h-4 w-full cursor-pointer appearance-none bg-transparent outline-none",
						"[&::-webkit-slider-runnable-track]:h-4 [&::-webkit-slider-runnable-track]:bg-transparent",
						"[&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-current",
						"[&::-moz-range-track]:h-4 [&::-moz-range-track]:bg-transparent",
						"[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-current",
					)}
				/>
			</div>
			<span data-testid="confidence-value" className="w-9 shrink-0 text-right font-mono text-sm tabular-nums">
				{disabled ? "—" : `${CONFIDENCE_STOPS[idx]}%`}
			</span>
		</div>
	);
}

interface Settled {
	said?: string;
	recall: string;
	recallWhy?: string;
	confRecall: number;
}

function PendingCard({ chatId, pending, onNext, onEnd, onToday }: FlashDockProps & { pending: NonNullable<FlashDockProps["pending"]> }) {
	const { toolCallId, item } = pending;
	const [fallback, setFallback] = useState<Settled | null>(null);
	const optionsOpen = !item.recall || fallback !== null;
	const textRef = useRef<HTMLTextAreaElement>(null);
	// React clears textRef before an unmount's effect cleanup runs; this keeps the node for it.
	const boxNode = useRef<HTMLTextAreaElement | null>(null);
	const [confIdx, setConfIdx] = useState(DEFAULT_CONFIDENCE_INDEX);
	const [picks, setPicks] = useState<number[]>([]);
	const [dontKnow, setDontKnow] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const locked = useRef(false);
	const t0 = useRef(pending.posedAt ?? Date.now());
	const stepStart = useRef(pending.posedAt ?? Date.now());
	const secsSince = (t: number) => Math.min(3600, Math.round((Date.now() - t) / 1000));

	const answer = useCallback(
		async (extra: Record<string, unknown>) => {
			setBusy(true);
			setError("");
			const r = await post({ chatId, action: "answer", toolCallId, ...extra });
			if (r.ok && r.json.today) onToday?.(r.json.today as TodayBlock);
			if (r.ok && r.json.stale) {
				// The card changed under us; the route closed it, so ask for a fresh one.
				onNext();
				return;
			}
			if (!r.ok) {
				setError(String(r.json.error ?? "could not save"));
				setBusy(false);
				locked.current = false;
			}
		},
		[chatId, toolCallId, onNext, onToday],
	);

	// The typed answer is kept per card until it is submitted; unmounting saves it for a reload.
	const draftDone = useRef(false);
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

	const submitRecall = async (skip: boolean) => {
		const said = (textRef.current?.value ?? "").trim();
		if (locked.current || (!skip && !said)) return;
		locked.current = true;
		setBusy(true);
		setError("");
		const secs = secsSince(t0.current);
		const conf = CONFIDENCE_STOPS[confIdx]!;
		if (skip) {
			draftDone.current = true;
			writeDraft(toolCallId, "");
		}
		let verdict: { recall: string; why?: string; fallback?: boolean; stale?: boolean } = { recall: "none" };
		if (!skip) {
			const r = await post({ chatId, action: "recall", toolCallId, said });
			if (!r.ok) {
				setError(String(r.json.error ?? "could not grade"));
				setBusy(false);
				locked.current = false;
				return;
			}
			verdict = r.json as typeof verdict;
			draftDone.current = true;
			writeDraft(toolCallId, "");
			if (verdict.stale) {
				onNext();
				return;
			}
		}
		const why = verdict.fallback ? JUDGE_OUT : verdict.why;
		if (verdict.recall === "right") {
			await answer({ picks: [], dontKnow: false, conf, secs, said, recall: "right", ...(why ? { recallWhy: why } : {}) });
			return;
		}
		setFallback({ ...(said ? { said } : {}), recall: verdict.recall, ...(why ? { recallWhy: why } : {}), confRecall: conf });
		setConfIdx(DEFAULT_CONFIDENCE_INDEX);
		stepStart.current = Date.now();
		setBusy(false);
		locked.current = false;
	};

	const submitChoice = () => {
		if (locked.current || (picks.length === 0 && !dontKnow)) return;
		locked.current = true;
		void answer({
			picks: dontKnow ? [] : picks,
			dontKnow,
			conf: dontKnow ? 0 : CONFIDENCE_STOPS[confIdx],
			secs: secsSince(stepStart.current),
			...(fallback ? { said: fallback.said, recall: fallback.recall, recallWhy: fallback.recallWhy, confRecall: fallback.confRecall } : {}),
		});
	};

	const stepConf = (d: number) => setConfIdx((i) => Math.max(0, Math.min(CONFIDENCE_STOPS.length - 1, i + d)));

	const toggle = (n: number) => {
		setDontKnow(false);
		setPicks((p) => (item.multi ? (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]) : [n]));
	};

	const state = useRef({ toggle, submitChoice, item, optionsOpen, onEnd });
	state.current = { toggle, submitChoice, item, optionsOpen, onEnd };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			// Esc only leaves the answer box; q stops the deck.
			if (e.key === "Escape") {
				if (isTypingSurface(e)) (e.target as HTMLElement).blur?.();
				return;
			}
			if (typingTarget(e)) return;
			const s = state.current;
			if (e.key === "q") {
				e.preventDefault();
				s.onEnd();
				return;
			}
			if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
				e.preventDefault();
				stepConf(e.key === "ArrowLeft" ? -1 : 1);
				return;
			}
			if (!s.optionsOpen) {
				// Esc left the recall box: Enter brings the caret back, it never checks from outside.
				// A focused button or an open dialog keeps its own Enter.
				const t = e.target as Element | null;
				if (e.key === "Enter" && textRef.current && !t?.closest?.("button, [role=dialog], [role=menu]")) {
					e.preventDefault();
					textRef.current.focus();
				}
				return;
			}
			if (e.key === "Enter") {
				e.preventDefault();
				s.submitChoice();
			} else if (e.key === "0") {
				e.preventDefault();
				setDontKnow((d) => !d);
				setPicks([]);
			} else if (/^[1-9]$/.test(e.key)) {
				const n = Number(e.key);
				if (!s.item.options.some((o) => o.n === n)) return;
				e.preventDefault();
				s.toggle(n);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	return (
		<div data-testid="flash-dock" className="flex flex-col gap-3 px-4 py-3">
			<div className={ROLE.eyebrow}>Problem card</div>
			<p className={ROLE.reading}>{item.gist}</p>
			<p className={ROLE.reading}>{item.phrasing}</p>
			{item.recall && !fallback && (
				<>
					<textarea
						autoFocus
						ref={(el) => {
							textRef.current = el;
							if (el) boxNode.current = el;
						}}
						disabled={busy}
						rows={4}
						placeholder="Explain it in your words. Enter checks, Shift+Enter new line, Alt+arrows confidence"
						data-testid="flash-recall-input"
						onChange={(e) => writeDraft(toolCallId, e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.shiftKey) {
								e.preventDefault();
								void submitRecall(false);
							} else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
								e.preventDefault();
								stepConf(e.key === "ArrowLeft" ? -1 : 1);
							}
						}}
						className={`min-h-24 w-full resize-y rounded-lg border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring ${ROLE.hisWords}`}
					/>
					<ConfidenceSlider idx={confIdx} onChange={setConfIdx} />
					<div className="flex items-center justify-between">
						<button type="button" data-testid="flash-no-idea" disabled={busy} onClick={() => void submitRecall(true)} className="font-ui text-xs text-muted-foreground hover:text-foreground">
							{GLOSSARY.showOptions}
						</button>
						{busy ? <span className={ROLE.chrome}>Checking…</span> : <FooterKeys keys={[{ k: "Enter", label: "check" }, { k: "Alt+←/→", label: GLOSSARY.confidence.toLowerCase() }]} />}
					</div>
				</>
			)}
			{fallback?.said && (
				<div>
					<div className={ROLE.label}>{GLOSSARY.yourAnswer}</div>
					<p className={`whitespace-pre-wrap ${ROLE.hisWords}`}>{fallback.said}</p>
				</div>
			)}
			{fallback?.recallWhy === JUDGE_OUT && (
				<div data-testid="flash-judge-out">
					<Notice level="info" text="Grader unavailable, so your typed answer is not graded. Pick an option: this counts as a choice-only review." />
				</div>
			)}
			{optionsOpen && (
				<>
					<div role={item.multi ? "group" : "radiogroup"} className="flex flex-col gap-1.5">
						{item.options.map((o) => {
							const on = picks.includes(o.n);
							return (
								<button
									key={o.n}
									type="button"
									role={item.multi ? "checkbox" : "radio"}
									aria-checked={on}
									data-testid={`flash-option-${o.n}`}
									onClick={() => toggle(o.n)}
									className={cn("flex items-start gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors hover:bg-accent", ROLE.reading, on && "border-foreground bg-accent")}
								>
									<span className={keyChip}>{o.n}</span>
									<span>{o.text}</span>
								</button>
							);
						})}
						<button
							type="button"
							role={item.multi ? "checkbox" : "radio"}
							aria-checked={dontKnow}
							data-testid="flash-option-0"
							onClick={() => {
								setDontKnow((d) => !d);
								setPicks([]);
							}}
							className={cn("flex items-start gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors hover:bg-accent", ROLE.reading, "text-muted-foreground", dontKnow && "border-foreground bg-accent")}
						>
							<span className={keyChip}>0</span>
							<span>{GLOSSARY.dontKnow}</span>
						</button>
					</div>
					<ConfidenceSlider idx={confIdx} onChange={setConfIdx} disabled={dontKnow} />
					<div className="flex justify-end">
						<FooterKeys keys={[{ k: `1-${item.options.length}`, label: "pick" }, { k: "0", label: GLOSSARY.dontKnow }, { k: "Enter", label: GLOSSARY.submit }]} />
					</div>
				</>
			)}
			{error && <Notice level="error" text={error} />}
			<div className="flex justify-end font-ui text-xs text-muted-foreground">
				<button type="button" data-testid="flash-end" onClick={onEnd} className="hover:text-foreground">
					<span className={keyChip}>q</span> stop
				</button>
			</div>
		</div>
	);
}

function Reveal({ chatId, revealed, onNext, onAsk, onEnd, review, today, conceptsEnabled = CONCEPTS_ENABLED, onHandoff, onSwitch, loadingNext }: FlashDockProps & { revealed: NonNullable<FlashDockProps["revealed"]> }) {
	const { toolCallId, details } = revealed;
	const { item, answer } = details;
	const [noting, setNoting] = useState(false);
	const [note, setNote] = useState("");
	const [flagged, setFlagged] = useState(!!details.flagged);
	const [error, setError] = useState("");
	const [noteOpen, setNoteOpen] = useState(false);
	const hasNote = !!answer?.correct && !!details.note;
	const hideExplain = !!answer?.fade && !!answer?.correct;
	const miss = !!answer && !answer.correct;
	const handoff = !!review && !!today && handoffOf(today, conceptsEnabled) !== null;
	// k asks for more problems once the plan is reached; before that Enter already does.
	const pastPlan = !!review && !!today && today.problems.state !== "in_plan" && today.problems.state !== "empty" && today.problems.left > 0;

	const sw = review && today && onSwitch ? switchOf(today, "problems", conceptsEnabled) : null;
	const enterSwitch = !!review && !!today && !!onSwitch && enterSwitchesOf(today, conceptsEnabled);

	const saveNote = async () => {
		const n = note.trim();
		if (!n) return;
		const r = await post({ chatId, action: "flag", toolCallId, note: n });
		if (!r.ok) {
			setError(String(r.json.error ?? "could not flag"));
			return;
		}
		setFlagged(true);
		setNoting(false);
	};

	const fns = useRef({ onNext, onAsk, onEnd, onHandoff, hideExplain, miss, noting, handoff, pastPlan, hasNote, onSwitch, sw: !!sw, enterSwitch });
	fns.current = { onNext, onAsk, onEnd, onHandoff, hideExplain, miss, noting, handoff, pastPlan, hasNote, onSwitch, sw: !!sw, enterSwitch };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || isTypingSurface(e)) return;
			const f = fns.current;
			if (e.key === "Enter") (f.handoff && f.onHandoff ? f.onHandoff : f.enterSwitch && f.onSwitch ? f.onSwitch : f.onNext)();
			else if (e.key === "k" && f.pastPlan) f.onNext();
			else if (e.key === "d" && f.sw && f.onSwitch) f.onSwitch();
			else if (e.key === "e" && !f.hideExplain) f.onAsk("explain");
			else if (e.key === "s" && f.miss) f.onAsk("similar");
			else if (e.key === "c") f.onAsk("code");
			else if (e.key === "b") setNoting(true);
			else if (e.key === "n" && f.hasNote) setNoteOpen((v) => !v);
			else if (e.key === "q") f.onEnd();
			else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	if (!answer) return null;
	const revealModel = flashReveal(details);
	return (
		<div data-testid="flash-reveal" className="flex flex-col gap-2 px-4 py-3">
			{revealModel && <ReviewReveal model={revealModel} noteOpen={noteOpen} onToggleNote={() => setNoteOpen((v) => !v)} />}
			{noting && (
				<input
					autoFocus
					value={note}
					placeholder="What is wrong with this card? Enter saves"
					data-testid="flash-note-input"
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
			{error && <Notice level="error" text={error} />}
			{handoff && today && <ReviewHandoff today={today} conceptsEnabled={conceptsEnabled} />}
			{loadingNext && <p data-testid="flash-next-status" className="font-ui text-xs text-muted-foreground">Loading next…</p>}
			<div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-ui text-xs text-muted-foreground" data-testid="flash-footer">
				<FooterKeys
					keys={[
						{ k: "Enter", label: "next", show: !handoff },
						{ k: "e", label: "explain", show: !hideExplain },
						{ k: "s", label: "similar", show: miss },
						{ k: "c", label: "code" },
						{ k: "b", label: flagged ? "flagged" : "flag" },
						{ k: "n", label: "note", show: hasNote },
					]}
				/>
				{sw && (
					<button type="button" data-testid="flash-switch" onClick={onSwitch} className="hover:text-foreground">
						<span className={keyChip}>d</span> {sw.name} · {sw.left} left
					</button>
				)}
				{!handoff && <FooterKeys keys={[{ k: "q", label: "stop" }]} />}
			</div>
		</div>
	);
}
