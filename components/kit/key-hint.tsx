import { ROLE } from "@/lib/type-roles";

export const KEY_CHIP = "rounded border border-border px-1 font-mono text-[11px] text-foreground";

/** One key and what it does. */
export function KeyHint({ k, label }: { k: string; label: string }) {
	return (
		<span>
			<span className={KEY_CHIP}>{k}</span> {label}
		</span>
	);
}

/** The one footer row every dock shows its keys in. */
export function FooterKeys({ keys }: { keys: { k: string; label: string; show?: boolean }[] }) {
	return (
		<div data-testid="footer-keys" className={`flex flex-wrap gap-x-4 gap-y-1 ${ROLE.chrome}`}>
			{keys.filter((x) => x.show !== false).map((x) => (
				<KeyHint key={`${x.k}-${x.label}`} k={x.k} label={x.label} />
			))}
		</div>
	);
}
