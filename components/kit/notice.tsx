import { ROLE } from "@/lib/type-roles";

/** Status with a level: only `error` is an alert; every blocking notice can offer a next action. */
export function Notice({ level, text, action }: { level: "info" | "warn" | "error"; text: string; action?: { label: string; onClick: () => void; testId?: string } }) {
	const color = level === "error" ? "var(--error)" : level === "warn" ? "var(--result-help)" : undefined;
	return (
		<div data-testid="notice" data-level={level} {...(level === "error" ? { role: "alert" } : {})} className={`flex flex-wrap items-baseline gap-x-2 ${ROLE.chrome}`} style={color ? { color } : undefined}>
			<span>{text}</span>
			{action && (
				<button type="button" data-own-enter="" data-testid={action.testId} onClick={action.onClick} className="underline underline-offset-2 hover:text-foreground">
					{action.label}
				</button>
			)}
		</div>
	);
}
