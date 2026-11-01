"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDownIcon, ChevronRightIcon, GripVerticalIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
	EvidenceList,
	READ_ONLY,
	WrongDot,
	queuedAgo,
	shortDate,
	teachChatFor,
	type DoneTopic,
	type QueueAction,
	type QueueChat,
	type TeachTopic,
} from "@/components/teach-queue";

const ORIGIN_LABEL: Record<string, string> = { you: "added by you", practice: "from practice", weekly: "from weekly" };

const SEARCH_AT = 10;
const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const ghostButton = cn("h-7 rounded-md border border-border px-2.5 font-ui text-xs text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50", focusRing);
const inputClass = cn("h-8 w-full rounded-lg border bg-background px-3 font-prose text-sm placeholder:text-muted-foreground", focusRing);

export interface TeachQueueOverlayProps {
	open: boolean;
	topics: readonly TeachTopic[];
	done: readonly DoneTopic[];
	chats?: readonly QueueChat[];
	/** Local date, ISO. */
	today?: string;
	/** Applies one edit; resolves to an error message or null. Absent means read-only. */
	write?: (action: QueueAction) => Promise<string | null>;
	initialTab?: "queued" | "done";
	onStart: (topic: TeachTopic) => void;
	onContinue: (chatId: string) => void;
	onClose: () => void;
}

/** The full teach backlog: reorder, edit, drop and restore topics. */
export function TeachQueueOverlay(props: TeachQueueOverlayProps) {
	if (!props.open) return null;
	const body = <OverlayBody {...props} />;
	// A portal escapes the panel's backdrop-filter, which would otherwise pin a fixed overlay to the panel.
	return typeof document === "undefined" ? body : createPortal(body, document.body);
}

function OverlayBody({ topics, done, chats = [], today = "", write, initialTab = "queued", onStart, onContinue, onClose }: TeachQueueOverlayProps) {
	const [tab, setTab] = useState(initialTab);
	const [query, setQuery] = useState("");
	const [expanded, setExpanded] = useState<string | null>(null);
	const [editing, setEditing] = useState<{ id: string; title: string; goal: string } | null>(null);
	const [dropping, setDropping] = useState<{ id: string; reason: string } | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [readOnly, setReadOnly] = useState(!write);
	const [staleOpen, setStaleOpen] = useState(false);
	const [dragId, setDragId] = useState<string | null>(null);
	const [overId, setOverId] = useState<string | null>(null);
	const dialogRef = useRef<HTMLDivElement>(null);
	const refocus = useRef<string | null>(null);

	useEffect(() => {
		dialogRef.current?.focus();
	}, []);

	// A moved row keeps keyboard focus after the list re-renders.
	useEffect(() => {
		if (!refocus.current) return;
		dialogRef.current?.querySelector<HTMLElement>(`[data-row-toggle="${refocus.current}"]`)?.focus();
		refocus.current = null;
	}, [topics]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			e.preventDefault();
			e.stopPropagation();
			if (editing) setEditing(null);
			else if (dropping) setDropping(null);
			else onClose();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [editing, dropping, onClose]);

	const trapTab = (e: ReactKeyboardEvent) => {
		if (e.key !== "Tab" || !dialogRef.current) return;
		const items = [...dialogRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, a[href], [tabindex='0']")];
		const first = items[0];
		const last = items[items.length - 1];
		if (!first || !last) return;
		if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
			e.preventDefault();
			last.focus();
		} else if (!e.shiftKey && document.activeElement === last) {
			e.preventDefault();
			first.focus();
		}
	};

	const run = async (action: QueueAction): Promise<boolean> => {
		if (!write || busy) return false;
		setBusy(true);
		setError("");
		const err = await write(action);
		setBusy(false);
		if (err === READ_ONLY) {
			setReadOnly(true);
			return false;
		}
		if (err) {
			setError(err);
			return false;
		}
		return true;
	};

	const filtering = query.trim() !== "";
	const needle = query.trim().toLowerCase();
	const matching = filtering ? topics.filter((t) => t.title.toLowerCase().includes(needle)) : topics;
	const live = matching.filter((t) => !t.stale);
	const stale = matching.filter((t) => t.stale);
	const staleShown = staleOpen || (filtering && stale.length > 0);
	const editable = !readOnly && !!write;

	const moveTo = (id: string, to: number) => {
		if (to < 1 || to > topics.length) return;
		refocus.current = id;
		void run({ action: "move", id, to });
	};

	const onRowKey = (e: ReactKeyboardEvent, id: string) => {
		if (!editable || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
		e.preventDefault();
		// One step within the group the row sits in, so an invisible neighbour is never jumped to.
		const group = topics.find((t) => t.id === id)?.stale ? topics.filter((t) => t.stale) : topics.filter((t) => !t.stale);
		const neighbour = group[group.findIndex((t) => t.id === id) + (e.key === "ArrowUp" ? -1 : 1)];
		if (neighbour) moveTo(id, topics.indexOf(neighbour) + 1);
	};

	const tabButton = (id: "queued" | "done", label: string) => (
		<button
			key={id}
			type="button"
			role="tab"
			aria-selected={tab === id}
			onClick={() => setTab(id)}
			className={cn("h-8 rounded-md px-3 font-ui text-xs transition-colors", tab === id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground", focusRing)}
		>
			{label}
		</button>
	);

	const renderRow = (t: TeachTopic) => {
			const index = topics.indexOf(t);
			const open = expanded === t.id;
			const chat = teachChatFor(t, chats);
			const isEditing = editing?.id === t.id;
			const isDropping = dropping?.id === t.id;
			return (
				<li
					key={t.id}
					data-testid="teach-backlog-row"
					onDragOver={(e) => {
						if (!dragId) return;
						e.preventDefault();
						setOverId(t.id);
					}}
					onDrop={(e) => {
						e.preventDefault();
						if (dragId && dragId !== t.id) moveTo(dragId, index + 1);
						setDragId(null);
						setOverId(null);
					}}
					className={cn("border-border/60 not-first:border-t", overId === t.id && dragId !== t.id && "bg-accent/60", dragId === t.id && "opacity-50")}
				>
					<div className="flex items-center gap-2 px-3 py-2">
						{editable && !filtering ? (
							<span
								draggable={!busy}
								onDragStart={(e) => {
									e.dataTransfer.effectAllowed = "move";
									setDragId(t.id);
								}}
								onDragEnd={() => {
									setDragId(null);
									setOverId(null);
								}}
								title="Drag to reorder"
								aria-hidden="true"
								className="flex size-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground"
							>
								<GripVerticalIcon className="size-3.5" />
							</span>
						) : (
							<span className="size-5 shrink-0" />
						)}
						<button
							type="button"
							data-row-toggle={t.id}
							aria-expanded={open}
							onClick={() => setExpanded(open ? null : t.id)}
							onKeyDown={(e) => onRowKey(e, t.id)}
							aria-keyshortcuts={editable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
							className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-md py-1 text-left", focusRing)}
						>
							<span className="w-5 shrink-0 font-ui text-xs tabular-nums text-muted-foreground">{index + 1}</span>
							<span className="min-w-0 flex-1 truncate font-prose text-sm text-foreground/90">{t.title}</span>
							{chat && <span className="shrink-0 font-ui text-[11px] text-muted-foreground">in progress</span>}
							{t.origin && <span className="hidden shrink-0 font-ui text-[11px] text-muted-foreground sm:inline">{ORIGIN_LABEL[t.origin] ?? t.origin}</span>}
							{t.confident && <WrongDot />}
							{open ? <ChevronDownIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" /> : <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />}
						</button>
					</div>

					{open && (
						<div className="space-y-3 pb-3.5 pl-[3.25rem] pr-4">
							{isEditing ? (
								<form
									className="space-y-2"
									onSubmit={(e) => {
										e.preventDefault();
										const title = editing.title.trim();
										if (!title) return;
										void run({ action: "edit", id: t.id, title, goal: editing.goal.trim() }).then((ok) => ok && setEditing(null));
									}}
								>
									<input
										value={editing.title}
										onChange={(e) => setEditing({ ...editing, title: e.target.value })}
										aria-label="Title"
										maxLength={300}
										autoFocus
										className={inputClass}
									/>
									<input
										value={editing.goal}
										onChange={(e) => setEditing({ ...editing, goal: e.target.value })}
										aria-label="Goal"
										placeholder="Goal: what you can do after it"
										maxLength={300}
										className={inputClass}
									/>
									<div className="flex gap-2">
										<button type="submit" disabled={busy || !editing.title.trim()} className={cn(ghostButton, "bg-primary text-primary-foreground hover:bg-primary hover:opacity-90")}>
											Save
										</button>
										<button type="button" disabled={busy} onClick={() => setEditing(null)} className={ghostButton}>
											Cancel
										</button>
									</div>
								</form>
							) : (
								<>
									{t.goal && <p className="font-prose text-[13px] leading-snug text-foreground/80">{t.goal}</p>}
									<div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-ui text-[11px] text-muted-foreground">
										{t.confident && <WrongDot label="Wrong at high confidence" />}
										{t.stale && <span>no new evidence for 4 weeks</span>}
										{t.lane && <span>{t.lane}</span>}
										{t.added && <span title={t.added}>{queuedAgo(t.added, today || t.added) ?? ""} ({shortDate(t.added)})</span>}
									</div>
									<div>
										<p className="font-ui text-[11px] text-muted-foreground">Why it&apos;s queued</p>
										<EvidenceList evidence={t.evidence} className="mt-1" />
									</div>
								</>
							)}

							{isDropping && (
								<form
									className="flex flex-wrap items-center gap-2"
									onSubmit={(e) => {
										e.preventDefault();
										const reason = dropping.reason.trim();
										void run({ action: "drop", id: t.id, ...(reason ? { reason } : {}) }).then((ok) => ok && setDropping(null));
									}}
								>
									<input
										value={dropping.reason}
										onChange={(e) => setDropping({ ...dropping, reason: e.target.value })}
										aria-label="Reason for dropping (optional)"
										placeholder="Reason (optional)"
										maxLength={300}
										autoFocus
										className={cn(inputClass, "min-w-40 flex-1")}
									/>
									<button type="submit" disabled={busy} className={ghostButton}>
										Confirm drop
									</button>
									<button type="button" disabled={busy} onClick={() => setDropping(null)} className={ghostButton}>
										Cancel
									</button>
								</form>
							)}

							{!isEditing && !isDropping && (
								<div className="flex flex-wrap items-center gap-2">
									<button
										type="button"
										onClick={() => {
											onClose();
											if (chat) onContinue(chat.id);
											else onStart(t);
										}}
										className={cn("h-7 rounded-md px-2.5 font-ui text-xs transition-opacity", chat ? "border border-border text-foreground hover:bg-accent" : "bg-primary text-primary-foreground hover:opacity-90", focusRing)}
									>
										{chat ? "Continue" : "Start learning"}
									</button>
									{editable && (
										<>
											<button type="button" disabled={busy || index === 0} onClick={() => moveTo(t.id, 1)} className={ghostButton}>
												Move to top
											</button>
											<button type="button" disabled={busy} onClick={() => setEditing({ id: t.id, title: t.title, goal: t.goal ?? "" })} className={ghostButton}>
												Edit
											</button>
											<button type="button" disabled={busy} onClick={() => setDropping({ id: t.id, reason: "" })} className={ghostButton}>
												Drop
											</button>
										</>
									)}
								</div>
							)}
						</div>
					)}
				</li>
			);
	};

	return (
		<div
			ref={dialogRef}
			role="dialog"
			aria-modal="true"
			aria-label="Learn queue"
			tabIndex={-1}
			data-testid="teach-queue-overlay"
			onKeyDown={trapTab}
			className="fixed inset-0 z-50 flex flex-col bg-background/90 outline-none backdrop-blur-sm"
		>
			<div className="flex items-center gap-3 border-b border-border/60 px-4 py-2">
				<h2 className="font-ui text-sm font-normal text-foreground">Learn queue</h2>
				<div role="tablist" className="flex gap-1">
					{tabButton("queued", `Queued (${topics.length})`)}
					{tabButton("done", `Done (${done.length})`)}
				</div>
				{tab === "queued" && topics.length > SEARCH_AT && (
					<input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search titles"
						aria-label="Search titles"
						spellCheck={false}
						className={cn(inputClass, "ml-auto max-w-56")}
					/>
				)}
				<button
					type="button"
					onClick={onClose}
					aria-label="Close the backlog"
					className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-card/80 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", topics.length <= SEARCH_AT || tab !== "queued" ? "ml-auto" : "", focusRing)}
				>
					<XIcon className="size-4" />
				</button>
			</div>

			{readOnly && <p className="px-4 pt-2 font-ui text-[11px] text-muted-foreground">Editing needs the app started with learn app</p>}
			{error && (
				<p role="alert" className="px-4 pt-2 font-ui text-xs text-red-400">
					{error}
				</p>
			)}

			<div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
				{tab === "queued" ? (
					matching.length === 0 ? (
						<p className="font-prose text-sm text-muted-foreground">{filtering ? "No topic matches." : "Nothing queued."}</p>
					) : (
						<div className="mx-auto max-w-3xl space-y-3">
							{live.length > 0 && <ol className="overflow-hidden rounded-xl border bg-card/85">{live.map(renderRow)}</ol>}
							{stale.length > 0 && (
								<div>
									<button
										type="button"
										aria-expanded={staleShown}
										onClick={() => setStaleOpen(!staleOpen)}
										className={cn("flex items-center gap-1.5 rounded-md px-1 py-1 font-ui text-xs text-muted-foreground hover:text-foreground", focusRing)}
									>
										{staleShown ? <ChevronDownIcon aria-hidden="true" className="size-3.5" /> : <ChevronRightIcon aria-hidden="true" className="size-3.5" />}
										Stale (no new evidence for 4 weeks) · {stale.length}
									</button>
									{staleShown && <ol className="mt-1 overflow-hidden rounded-xl border bg-card/85">{stale.map(renderRow)}</ol>}
								</div>
							)}
						</div>
					)
				) : done.length === 0 ? (
					<p className="font-prose text-sm text-muted-foreground">Nothing closed yet.</p>
				) : (
					<ol className="mx-auto max-w-3xl overflow-hidden rounded-xl border bg-card/85">
						{done.map((d, i) => (
							<li key={`${d.id}-${i}`} data-testid="teach-backlog-done" className="flex items-start gap-3 border-border/60 px-4 py-2.5 not-first:border-t">
								<div className="min-w-0 flex-1">
									<p className="font-prose text-sm text-foreground/90">{d.title}</p>
									<p className="mt-0.5 font-ui text-[11px] text-muted-foreground">
										{d.how}
										{d.how === "merged" && d.into ? ` into ${d.into}` : ""}
										{d.at ? ` · ${shortDate(d.at)}` : ""}
										{d.reason ? ` · ${d.reason}` : ""}
									</p>
								</div>
								{editable && d.how === "dropped" && (
									<button type="button" disabled={busy} onClick={() => void run({ action: "restore", id: d.id })} className={cn(ghostButton, "shrink-0")}>
										Restore
									</button>
								)}
							</li>
						))}
					</ol>
				)}
			</div>
		</div>
	);
}
