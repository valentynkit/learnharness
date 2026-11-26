"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { CONFIDENCE_STOPS, DEFAULT_CONFIDENCE_INDEX, isTypingSurface, type FlashItem, type FlashResultDetails } from "@/src/core";
import { CONFIDENCE_COLORS, confidenceRailStyle } from "@/components/confidence-rail";

export interface FlashDockProps {
	chatId: string;
	pending: { toolCallId: string; item: FlashItem } | null;
	revealed: { toolCallId: string; details: FlashResultDetails } | null;
	onNext(): void;
	onAsk(ask: "explain" | "similar" | "code"): void;
	onEnd(): void;
}

const JUDGE_OUT = "judge unavailable";
const keyChip = "rounded border border-border px-1 font-mono text-[11px] text-foreground";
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
function typingTarget(e: KeyboardEvent): boolean {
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

function ConfidenceSlider({ idx, onChange, disabled }: { idx: number; onChange(i: number): void; disabled?: boolean }) {
	return (
		<div className="flex items-center gap-3">
			<span className={cn(label, disabled && "opacity-50")}>Confidence</span>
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
					aria-label="Confidence"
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

function PendingCard({ chatId, pending, onNext, onEnd }: FlashDockProps & { pending: NonNullable<FlashDockProps["pending"]> }) {
	const { toolCallId, item } = pending;
	const [fallback, setFallback] = useState<Settled | null>(null);
	const optionsOpen = !item.recall || fallback !== null;
	const textRef = useRef<HTMLTextAreaElement>(null);
	const [confIdx, setConfIdx] = useState(DEFAULT_CONFIDENCE_INDEX);
	const [picks, setPicks] = useState<number[]>([]);
	const [dontKnow, setDontKnow] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const locked = useRef(false);
	const t0 = useRef(Date.now());
	const stepStart = useRef(Date.now());
	const secsSince = (t: number) => Math.min(3600, Math.round((Date.now() - t) / 1000));

	const answer = useCallback(
		async (extra: Record<string, unknown>) => {
			setBusy(true);
			setError("");
			const r = await post({ chatId, action: "answer", toolCallId, ...extra });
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
		[chatId, toolCallId, onNext],
	);

	const submitRecall = async (skip: boolean) => {
		const said = (textRef.current?.value ?? "").trim();
		if (locked.current || (!skip && !said)) return;
		locked.current = true;
		setBusy(true);
		setError("");
		const secs = secsSince(t0.current);
		const conf = CONFIDENCE_STOPS[confIdx]!;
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
			if (e.key === "Escape") {
				e.preventDefault();
				state.current.onEnd();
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
			if (!s.optionsOpen) return;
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
			<div className={label}>Flash</div>
			<p className="font-prose text-sm">{item.gist}</p>
			<p className="font-prose text-sm text-muted-foreground">{item.phrasing}</p>
			{item.recall && !fallback && (
				<>
					<textarea
						autoFocus
						ref={textRef}
						disabled={busy}
						rows={4}
						placeholder="Explain it in your words. Enter checks, Shift+Enter new line, Alt+arrows confidence"
						data-testid="flash-recall-input"
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.shiftKey) {
								e.preventDefault();
								void submitRecall(false);
							} else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
								e.preventDefault();
								stepConf(e.key === "ArrowLeft" ? -1 : 1);
							}
						}}
						className="min-h-24 w-full resize-y rounded-lg border bg-background px-3 py-2 font-prose text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
					/>
					<ConfidenceSlider idx={confIdx} onChange={setConfIdx} />
					<div className="flex items-center justify-between">
						<button type="button" data-testid="flash-no-idea" disabled={busy} onClick={() => void submitRecall(true)} className="font-ui text-xs text-muted-foreground hover:text-foreground">
							No idea, show options
						</button>
						<span className="font-ui text-xs text-muted-foreground">{busy ? "Checking…" : <><span className={keyChip}>Enter</span> check</>}</span>
					</div>
				</>
			)}
			{fallback?.said && <p className="font-prose text-sm italic text-muted-foreground">You said: {fallback.said}</p>}
			{fallback?.recallWhy === JUDGE_OUT && (
				<p data-testid="flash-judge-out" className="font-ui text-xs text-muted-foreground">
					Judge out, so your typed answer is not graded. Pick an option: this counts as a choice-only review.
				</p>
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
									className={cn("flex items-start gap-2 rounded-lg border px-3 py-1.5 text-left font-prose text-sm transition-colors hover:bg-accent", on && "border-foreground bg-accent")}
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
							className={cn("flex items-start gap-2 rounded-lg border px-3 py-1.5 text-left font-prose text-sm text-muted-foreground transition-colors hover:bg-accent", dontKnow && "border-foreground bg-accent")}
						>
							<span className={keyChip}>0</span>
							<span>Don't know</span>
						</button>
					</div>
					<ConfidenceSlider idx={confIdx} onChange={setConfIdx} disabled={dontKnow} />
					<div className="flex justify-end font-ui text-xs text-muted-foreground">
						<span className={keyChip}>Enter</span>&nbsp;submit
					</div>
				</>
			)}
			{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
			<div className="flex justify-end font-ui text-xs text-muted-foreground">
				<button type="button" data-testid="flash-end" onClick={onEnd} className="hover:text-foreground">
					<span className={keyChip}>q</span> end
				</button>
			</div>
		</div>
	);
}

function Reveal({ chatId, revealed, onNext, onAsk, onEnd }: FlashDockProps & { revealed: NonNullable<FlashDockProps["revealed"]> }) {
	const { toolCallId, details } = revealed;
	const { item, answer } = details;
	const [noting, setNoting] = useState(false);
	const [note, setNote] = useState("");
	const [flagged, setFlagged] = useState(!!details.flagged);
	const [error, setError] = useState("");
	const hideExplain = !!answer?.fade && !!answer?.correct;
	const miss = !!answer && !answer.correct;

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

	const fns = useRef({ onNext, onAsk, onEnd, hideExplain, miss, noting });
	fns.current = { onNext, onAsk, onEnd, hideExplain, miss, noting };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || isTypingSurface(e)) return;
			const f = fns.current;
			if (e.key === "Enter") f.onNext();
			else if (e.key === "e" && !f.hideExplain) f.onAsk("explain");
			else if (e.key === "s" && f.miss) f.onAsk("similar");
			else if (e.key === "c") f.onAsk("code");
			else if (e.key === "b") setNoting(true);
			else if (e.key === "q") f.onEnd();
			else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	if (!answer) return null;
	const picked = details.dontKnow ? "Don't know" : item.options.filter((o) => details.picks.includes(o.n)).map((o) => o.text).join("; ");
	return (
		<div data-testid="flash-reveal" className="flex flex-col gap-2 px-4 py-3">
			<div className="flex items-baseline gap-2">
				<span className={cn("text-base font-semibold", answer.correct ? "text-emerald-500" : "text-destructive")}>{answer.correct ? "✓" : "✗"}</span>
				{picked && <span className="font-prose text-sm text-muted-foreground">You: {picked}</span>}
			</div>
			<p className="font-prose text-sm">Key: {answer.key.join("; ")}</p>
			{miss && answer.rebuttal && <p className="font-prose text-sm text-muted-foreground">{answer.rebuttal}</p>}
			<p className="font-prose text-sm">{answer.why}</p>
			{details.said && (
				<p className="font-prose text-sm italic text-muted-foreground">
					You said: {details.said}
					{details.recall ? ` (${details.recall}${details.recallWhy ? `: ${details.recallWhy}` : ""})` : ""}
				</p>
			)}
			<p className={label}>{answer.title}</p>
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
			{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
			<div className="flex flex-wrap gap-x-4 gap-y-1 font-ui text-xs text-muted-foreground" data-testid="flash-footer">
				<span><span className={keyChip}>Enter</span> next</span>
				{!hideExplain && <span><span className={keyChip}>e</span> explain</span>}
				{miss && <span><span className={keyChip}>s</span> similar</span>}
				<span><span className={keyChip}>c</span> code</span>
				<span><span className={keyChip}>b</span> {flagged ? "flagged" : "flag"}</span>
				<span><span className={keyChip}>q</span> end</span>
			</div>
		</div>
	);
}
