"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ReviewReveal } from "@/components/review-reveal";
import { ConfidenceControl, FooterKeys, Key, Notice } from "@/components/kit";
import { ROLE } from "@/lib/type-roles";
import { cn } from "@/lib/utils";
import { GLOSSARY, JUDGE_OUT, CONFIDENCE_STOPS, DEFAULT_CONFIDENCE_INDEX, dockKey, flashReveal, handoffOf, enterSwitchesOf, isTypingSurface, switchOf, type FlashItem, type FlashResultDetails, type TodayBlock } from "@/src/core";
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
			const k = dockKey(e);
			if (k === null) return;
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			// Esc only leaves the answer box; q stops the deck.
			if (k === "Escape") {
				if (isTypingSurface(e)) (e.target as HTMLElement).blur?.();
				return;
			}
			if (typingTarget(e)) return;
			const s = state.current;
			if (k === "q") {
				e.preventDefault();
				s.onEnd();
				return;
			}
			if (k === "ArrowLeft" || k === "ArrowRight") {
				e.preventDefault();
				stepConf(k === "ArrowLeft" ? -1 : 1);
				return;
			}
			if (!s.optionsOpen) {
				// Esc left the recall box: Enter brings the caret back, it never checks from outside.
				// A focused button or an open dialog keeps its own Enter.
				const t = e.target as Element | null;
				if (k === "Enter" && textRef.current && !t?.closest?.("button, [role=dialog], [role=menu]")) {
					e.preventDefault();
					textRef.current.focus();
				}
				return;
			}
			if (k === "Enter") {
				e.preventDefault();
				s.submitChoice();
			} else if (k === "0") {
				e.preventDefault();
				setDontKnow((d) => !d);
				setPicks([]);
			} else if (/^[1-9]$/.test(k)) {
				const n = Number(k);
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
						placeholder="Explain it in your words."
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
					<ConfidenceControl idx={confIdx} onChange={setConfIdx} />
					<div className="flex items-center justify-between">
						<button type="button" data-testid="flash-no-idea" disabled={busy} onClick={() => void submitRecall(true)} className="font-ui text-xs text-muted-foreground hover:text-foreground">
							{GLOSSARY.showOptions}
						</button>
						{busy ? <span className={ROLE.chrome}>Checking…</span> : <FooterKeys keys={[{ k: "Enter", label: "check" }, { k: "Shift+Enter", label: GLOSSARY.newline }, { k: "Alt+←/→", label: GLOSSARY.confidence.toLowerCase() }]} />}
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
									<Key k={o.n} />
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
							<Key k="0" />
							<span>{GLOSSARY.dontKnow}</span>
						</button>
					</div>
					<ConfidenceControl idx={confIdx} onChange={setConfIdx} disabled={dontKnow} />
					<div className="flex justify-end">
						<FooterKeys keys={[{ k: `1-${item.options.length}`, label: "pick" }, { k: "0", label: GLOSSARY.dontKnow }, { k: "Enter", label: GLOSSARY.submit }]} />
					</div>
				</>
			)}
			{error && <Notice level="error" text={error} />}
			<div className="flex justify-end font-ui text-xs text-muted-foreground">
				<button type="button" data-testid="flash-end" onClick={onEnd} className="hover:text-foreground">
					<Key k="q" /> stop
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
			const k = dockKey(e);
			if (k === null) return;
			if (e.metaKey || e.ctrlKey || e.altKey || isTypingSurface(e)) return;
			const f = fns.current;
			if (k === "Enter") (f.handoff && f.onHandoff ? f.onHandoff : f.enterSwitch && f.onSwitch ? f.onSwitch : f.onNext)();
			else if (k === "k" && f.pastPlan) f.onNext();
			else if (k === "d" && f.sw && f.onSwitch) f.onSwitch();
			else if (k === "e" && !f.hideExplain) f.onAsk("explain");
			else if (k === "s" && f.miss) f.onAsk("similar");
			else if (k === "c") f.onAsk("code");
			else if (k === "b") setNoting(true);
			else if (k === "n" && f.hasNote) setNoteOpen((v) => !v);
			else if (k === "q") f.onEnd();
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
						<Key k="d" /> {sw.name} · {sw.left} left
					</button>
				)}
				{!handoff && <FooterKeys keys={[{ k: "q", label: "stop" }]} />}
			</div>
		</div>
	);
}
