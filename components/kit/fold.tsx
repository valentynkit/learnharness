"use client";

import { useState, type ReactNode } from "react";
import { ROLE } from "@/lib/type-roles";
import { KEY_CHIP } from "./key-hint";

/** Fold state: controlled when `open` is given; otherwise it follows `defaultOpen` until he
 *  toggles, then his state wins. `onToggle` only reports the click. */
export function useFoldState({ defaultOpen = false, open, onToggle }: { defaultOpen?: boolean; open?: boolean; onToggle?: () => void }) {
	const [toggled, setToggled] = useState<boolean | null>(null);
	const shown = open ?? toggled ?? defaultOpen;
	const toggle = () => {
		if (open === undefined) setToggled(!shown);
		onToggle?.();
	};
	return { shown, toggle };
}

function Trigger({ label, shown, hint, onClick, foldId }: { label: string; shown: boolean; hint?: string; onClick: () => void; foldId?: string }) {
	return (
		<button type="button" aria-expanded={shown} data-fold-id={foldId} onClick={onClick} className={`${ROLE.label} transition-colors hover:text-foreground`}>
			{shown ? "▾" : "▸"} {label}
			{hint && <span className={`ml-1.5 ${KEY_CHIP}`}>{hint}</span>}
		</button>
	);
}

/** The one fold toggle: `▸ Label` / `▾ Label`. */
export function Fold({
	label,
	defaultOpen,
	open,
	onToggle,
	hint,
	testId = "fold",
	children,
}: {
	label: string;
	defaultOpen?: boolean;
	open?: boolean;
	onToggle?: () => void;
	hint?: string;
	testId?: string;
	children: ReactNode;
}) {
	const { shown, toggle } = useFoldState({ defaultOpen, open, onToggle });
	return (
		<div data-testid={testId}>
			<Trigger label={label} shown={shown} hint={hint} onClick={toggle} />
			{shown && <div className="mt-1.5">{children}</div>}
		</div>
	);
}

export interface FoldRowItem {
	id: string;
	label: string;
	hint?: string;
	defaultOpen?: boolean;
	open?: boolean;
	onToggle?: () => void;
	children: ReactNode;
}

/** Several folds whose triggers share one row; the open bodies follow below, in item order. */
export function FoldRow({ items }: { items: FoldRowItem[] }) {
	const [toggled, setToggled] = useState<Record<string, boolean>>({});
	const states = items.map((it) => {
		const shown = it.open ?? toggled[it.id] ?? it.defaultOpen ?? false;
		const toggle = () => {
			if (it.open === undefined) setToggled((t) => ({ ...t, [it.id]: !shown }));
			it.onToggle?.();
		};
		return { it, shown, toggle };
	});
	return (
		<div data-testid="fold-row">
			<div className="flex flex-wrap gap-x-4 gap-y-1">
				{states.map(({ it, shown, toggle }) => (
					<Trigger key={it.id} foldId={it.id} label={it.label} shown={shown} hint={it.hint} onClick={toggle} />
				))}
			</div>
			{states.filter((s) => s.shown).map(({ it }) => (
				<div key={it.id} className="mt-1.5">
					{it.children}
				</div>
			))}
		</div>
	);
}
