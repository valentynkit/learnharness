"use client";

import { useState, type ReactNode } from "react";
import { ROLE } from "@/lib/type-roles";
import { KEY_CHIP } from "./key-hint";

/** The one fold toggle: `▸ Label` / `▾ Label`. Controlled when `open` is given; his toggle wins otherwise. */
export function Fold({
	label,
	defaultOpen = false,
	open,
	onToggle,
	hint,
	children,
}: {
	label: string;
	defaultOpen?: boolean;
	open?: boolean;
	onToggle?: () => void;
	hint?: string;
	children: ReactNode;
}) {
	const [own, setOwn] = useState(defaultOpen);
	const shown = open ?? own;
	const toggle = onToggle ?? (() => setOwn((v) => !v));
	return (
		<div data-testid="fold">
			<button type="button" aria-expanded={shown} onClick={toggle} className={`${ROLE.label} transition-colors hover:text-foreground`}>
				{shown ? "▾" : "▸"} {label}
				{hint && <span className={`ml-1.5 ${KEY_CHIP}`}>{hint}</span>}
			</button>
			{shown && <div className="mt-1.5">{children}</div>}
		</div>
	);
}
