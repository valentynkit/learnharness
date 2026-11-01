"use client";

import { useEffect, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CONFIDENCE_COLORS } from "@/components/confidence-rail";

/** A topic an outside tool queued for teaching (GET /api/teach-queue). */
export interface TeachTopic {
	id: string;
	title: string;
	lane: string;
	/** Oldest first, as queued. */
	evidence: string[];
	confident: boolean;
	/** ISO dates. */
	added?: string;
	expires?: string;
}

/** The chat fields the queue reads to find a topic's open session. */
export interface QueueChat {
	id: string;
	title: string;
	kind: string;
	createdAt: string;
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
		.filter((c) => c.kind === "teach" && c.title.startsWith(prefix) && (!topic.added || c.createdAt.slice(0, 10) >= topic.added))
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

/** The queue and the chats it links to, read once per home visit. */
export function useTeachQueue(): { topics: TeachTopic[]; chats: QueueChat[] } {
	const [state, setState] = useState<{ topics: TeachTopic[]; chats: QueueChat[] }>({ topics: [], chats: [] });
	useEffect(() => {
		let live = true;
		const json = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
		void Promise.all([json("/api/teach-queue"), json("/api/chats")]).then(([q, c]) => {
			if (live) setState({ topics: (q as { topics?: TeachTopic[] }).topics ?? [], chats: (c as { chats?: QueueChat[] }).chats ?? [] });
		});
		return () => {
			live = false;
		};
	}, []);
	return state;
}

function WrongDot({ label }: { label?: string }) {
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
	onStart: (topic: TeachTopic) => void;
	onContinue: (chatId: string) => void;
}

/**
 * The teach queue above the Teach composer: the next topic open with its
 * evidence and a start button, the rest one line each in queue order.
 */
export function TeachQueuePanel({ topics, chats = [], today, initialCollapsed = false, onStart, onContinue }: TeachQueuePanelProps) {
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
	const shownId = openId && topics.some((t) => t.id === openId) ? openId : topics[0]!.id;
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
				<span className="ml-auto shrink-0 tabular-nums">
					{topics.length} of {CAP}
				</span>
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
					{topics.map((t, i) => {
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
												<p className="mt-3 font-ui text-[11px] text-muted-foreground">Why it&apos;s queued</p>
												<ul className="mt-1 space-y-1">
													{[...t.evidence].reverse().map((e, k) => (
														<li key={k} className="font-prose text-[13px] leading-relaxed text-foreground/80">
															{e}
														</li>
													))}
												</ul>
												<div className="mt-3 flex flex-wrap items-center justify-between gap-2">
													<span className="font-ui text-[11px] text-muted-foreground">
														{t.expires ? `Leaves the queue on ${shortDate(t.expires)} unless new evidence comes in` : ""}
													</span>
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
														{chat ? "Continue" : "Start teaching"}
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
		</section>
	);
}
