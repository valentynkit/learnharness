"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { titleFromPrompt } from "@/src/core";
import { CONFIDENCE_COLORS } from "@/components/confidence-rail";
import { TeachQueueOverlay } from "@/components/teach-queue-overlay";

/** One line of evidence behind a queued topic. */
export interface TeachEvidence {
	text: string;
	/** ISO date. */
	at?: string;
	/** The chat the evidence came from. */
	session?: string;
}

/** A topic an outside tool queued for teaching (GET /api/teach-queue). */
export interface TeachTopic {
	id: string;
	title: string;
	lane: string;
	/** Oldest first, as queued. */
	evidence: TeachEvidence[];
	confident: boolean;
	goal?: string;
	/** practice, weekly or you. */
	origin?: string;
	/** Newest evidence is older than 28 days. */
	stale?: boolean;
	/** ISO dates. */
	added?: string;
	newest?: string;
}

/** A topic that left the queue by a decision. */
export interface DoneTopic {
	id: string;
	title: string;
	how: "taught" | "dropped" | "merged";
	reason?: string;
	/** ISO date. */
	at?: string;
	into?: string;
}

/** One edit the POST route accepts. */
export type QueueAction =
	| { action: "move"; id: string; to: number }
	| { action: "edit"; id: string; title?: string; goal?: string }
	| { action: "drop"; id: string; reason?: string }
	| { action: "restore"; id: string };

/** The read-only sentinel `write` returns when the app was not started with a queue command. */
export const READ_ONLY = "read-only";


/** The chat fields the queue reads to find a topic's open session. */
export interface QueueChat {
	id: string;
	title: string;
	kind: string;
	createdAt: string;
	topicId?: string;
}

const COLLAPSED_KEY = "lh-teach-queue-collapsed";
const CAP = 5;
const WRONG_DOT = CONFIDENCE_COLORS[0]!;

/** The opening message a queued topic starts its Teaching session with. */
export function teachOpening(topic: Pick<TeachTopic, "id" | "title">): string {
	return `teach ${topic.id}: ${topic.title}`;
}

/** The newest Teaching chat started for this topic since it was queued. */
export function teachChatFor(topic: TeachTopic, chats: readonly QueueChat[]): QueueChat | undefined {
	const prefix = `teach ${topic.id}:`;
	return chats
		// The server stores the title as titleFromPrompt makes it (whitespace folded, cut at 72).
		// A chat that knows its topic matches by id; older chats by title or the old id prefix.
		.filter((c) => c.kind === "teach" && (c.topicId ? c.topicId === topic.id : c.title === titleFromPrompt(topic.title) || c.title.startsWith(prefix)) && (!topic.added || c.createdAt.slice(0, 10) >= topic.added))
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/** "queued today", "queued yesterday", "queued 4 days ago". */
export function queuedAgo(added: string | undefined, today: string): string | null {
	if (!added) return null;
	const days = Math.round((Date.parse(today) - Date.parse(added)) / 86_400_000);
	if (days <= 0) return "queued today";
	if (days === 1) return "queued yesterday";
	return `queued ${days} days ago`;
}

/** "Nov 29" for an ISO date, independent of the viewer's time zone. */
export function shortDate(iso: string): string {
	return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function localToday(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The queue and the chats it links to, read once per home visit; `write` applies one edit and returns an error message or null. */
export function useTeachQueue() {
	const [state, setState] = useState<{ topics: TeachTopic[]; done: DoneTopic[]; chats: QueueChat[] }>({ topics: [], done: [], chats: [] });
	const [readOnly, setReadOnly] = useState(false);
	const live = useRef(true);
	const reload = useCallback(async () => {
		const json = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
		const [q, c] = await Promise.all([json("/api/teach-queue"), json("/api/chats")]);
		if (!live.current) return;
		const queue = q as { topics?: TeachTopic[]; done?: DoneTopic[] };
		setState({ topics: queue.topics ?? [], done: queue.done ?? [], chats: (c as { chats?: QueueChat[] }).chats ?? [] });
	}, []);
	useEffect(() => {
		live.current = true;
		void reload();
		return () => {
			live.current = false;
		};
	}, [reload]);
	const write = useCallback(async (action: QueueAction): Promise<string | null> => {
		try {
			const res = await fetch("/api/teach-queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
			const body = (await res.json().catch(() => ({}))) as { topics?: TeachTopic[]; done?: DoneTopic[]; error?: string };
			if (res.status === 501) {
				setReadOnly(true);
				return READ_ONLY;
			}
			if (!res.ok) return body.error || "Could not save the change.";
			if (live.current) setState((s) => ({ ...s, topics: body.topics ?? [], done: body.done ?? [] }));
			return null;
		} catch {
			return "Could not reach the app.";
		}
	}, []);
	return { ...state, readOnly, reload, write };
}

/** Evidence lines, newest first; a line with a session links to its chat. */
export function EvidenceList({ evidence, className }: { evidence: readonly TeachEvidence[]; className?: string }) {
	return (
		<ul className={cn("space-y-1", className)}>
			{[...evidence].reverse().map((e, k) => (
				<li key={k} className="font-prose text-[13px] leading-relaxed text-foreground/80">
					{e.session ? (
						<Link
							href={`/chat/${e.session}`}
							className="rounded-sm underline decoration-border underline-offset-2 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
						>
							{e.text}
						</Link>
					) : (
						e.text
					)}
					{e.at && <span className="ml-2 font-ui text-[11px] text-muted-foreground">{shortDate(e.at)}</span>}
				</li>
			))}
		</ul>
	);
}

export function WrongDot({ label }: { label?: string }) {
	return (
		<span className="inline-flex items-center gap-1.5">
			<span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: WRONG_DOT }} />
			{label ? <span>{label}</span> : <span className="sr-only">Wrong at high confidence</span>}
		</span>
	);
}

export interface TeachQueuePanelProps {
	topics: TeachTopic[];
	chats?: readonly QueueChat[];
	/** Local date, ISO; injectable for tests. */
	today?: string;
	initialCollapsed?: boolean;
	/** Closed topics for the full view's Done tab. */
	done?: readonly DoneTopic[];
	/** Applies one edit; resolves to an error message or null. Absent means read-only. */
	write?: (action: QueueAction) => Promise<string | null>;
	readOnly?: boolean;
	/** Render the full view open (tests). */
	initialOverlayOpen?: boolean;
	onStart: (topic: TeachTopic) => void;
	onContinue: (chatId: string) => void;
}

/**
 * The teach queue above the Teach composer: the next topic open with its
 * evidence and a start button, the rest one line each in queue order.
 */
export function TeachQueuePanel({ topics, chats = [], today, initialCollapsed = false, done = [], write, readOnly = false, initialOverlayOpen = false, onStart, onContinue }: TeachQueuePanelProps) {
	const [overlayOpen, setOverlayOpen] = useState(initialOverlayOpen);
	const viewAllRef = useRef<HTMLButtonElement>(null);
	const [collapsed, setCollapsed] = useState(initialCollapsed);
	const [openId, setOpenId] = useState<string | null>(null);
	const [day, setDay] = useState(today ?? "");
	useEffect(() => {
		if (!today) setDay(localToday());
		try {
			if (localStorage.getItem(COLLAPSED_KEY) === "1") setCollapsed(true);
		} catch {}
	}, [today]);
	if (topics.length === 0) return null;

	const toggle = () => {
		const next = !collapsed;
		setCollapsed(next);
		try {
			localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
		} catch {}
	};
	const shown = topics.slice(0, CAP);
	const shownId = openId && shown.some((t) => t.id === openId) ? openId : topics[0]!.id;
	const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

	return (
		<section
			aria-label="Up next to learn"
			data-testid="teach-queue"
			className="mb-2 overflow-hidden rounded-xl border bg-card/85 shadow-lg backdrop-blur"
		>
			<div className={cn("flex items-center gap-2 py-1.5 pl-4 pr-2 font-ui text-xs text-muted-foreground", !collapsed && "border-b border-border/60")}>
				<h2 className="shrink-0 font-normal text-foreground/90">Up next to learn</h2>
				{collapsed && (
					<span className="min-w-0 truncate" data-testid="teach-queue-peek">
						{topics[0]!.title}
					</span>
				)}
				<button
					ref={viewAllRef}
					type="button"
					data-testid="teach-queue-view-all"
					onClick={() => setOverlayOpen(true)}
					className={cn("ml-auto h-6 shrink-0 rounded-md px-2 underline decoration-border underline-offset-2 transition-colors hover:bg-accent hover:text-foreground", focusRing)}
				>
					View all
				</button>
				<button
					type="button"
					onClick={toggle}
					aria-expanded={!collapsed}
					aria-label={collapsed ? "Show the queue" : "Hide the queue"}
					className={cn("flex size-6 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-foreground", focusRing)}
				>
					{collapsed ? <ChevronUpIcon className="size-3.5" /> : <ChevronDownIcon className="size-3.5" />}
				</button>
			</div>

			{!collapsed && (
				<ol className="max-h-[45vh] overflow-y-auto">
					{shown.map((t, i) => {
						const chat = teachChatFor(t, chats);
						const open = t.id === shownId;
						const count = t.evidence.length;
						return (
							<li key={t.id} data-testid="teach-queue-topic" data-open={open} className={cn(i > 0 && "border-t border-border/60")}>
								{open ? (
									<div className="px-4 pb-3.5 pt-3">
										<div className="flex gap-3">
											<span className="w-4 shrink-0 pt-px font-ui text-xs tabular-nums text-muted-foreground">{i + 1}</span>
											<div className="min-w-0 flex-1">
												<h3 className="font-prose text-[15px] font-medium leading-snug text-foreground">{t.title}</h3>
												<div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-ui text-[11px] text-muted-foreground">
													{t.confident && <WrongDot label="Wrong at high confidence" />}
													{count > 1 && <span>{count} times</span>}
													{t.lane && <span>{t.lane}</span>}
													{queuedAgo(t.added, day) && <span>{queuedAgo(t.added, day)}</span>}
												</div>
												{t.goal && <p className="mt-1.5 font-prose text-[13px] leading-snug text-foreground/80">{t.goal}</p>}
												<p className="mt-3 font-ui text-[11px] text-muted-foreground">Why it&apos;s queued</p>
												<EvidenceList evidence={t.evidence} className="mt-1" />
												<div className="mt-3 flex flex-wrap items-center justify-end gap-2">
													<button
														type="button"
														data-testid="teach-queue-start"
														onClick={() => (chat ? onContinue(chat.id) : onStart(t))}
														className={cn(
															"h-8 shrink-0 rounded-[10px] px-3.5 font-ui text-xs transition-opacity",
															chat ? "border border-border text-foreground hover:bg-accent" : "bg-primary text-primary-foreground hover:opacity-90",
															focusRing,
														)}
													>
														{chat ? "Continue" : "Start learning"}
													</button>
												</div>
											</div>
										</div>
									</div>
								) : (
									<button
										type="button"
										onClick={() => setOpenId(t.id)}
										aria-expanded={false}
										className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-accent/60", focusRing)}
									>
										<span className="w-4 shrink-0 font-ui text-xs tabular-nums text-muted-foreground">{i + 1}</span>
										<span className="min-w-0 flex-1 truncate font-prose text-sm text-foreground/90">{t.title}</span>
										{chat && <span className="shrink-0 font-ui text-[11px] text-muted-foreground">in progress</span>}
										{count > 1 && <span className="shrink-0 font-ui text-[11px] text-muted-foreground">{count} times</span>}
										{t.confident && <WrongDot />}
										<ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
									</button>
								)}
							</li>
						);
					})}
				</ol>
			)}
			<TeachQueueOverlay
				open={overlayOpen}
				topics={topics}
				done={done}
				chats={chats}
				today={day}
				write={readOnly ? undefined : write}
				onStart={onStart}
				onContinue={onContinue}
				onClose={() => {
					setOverlayOpen(false);
					viewAllRef.current?.focus();
				}}
			/>
		</section>
	);
}
