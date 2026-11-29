import { ArrowRightIcon } from "lucide-react";
import { ROLE } from "@/lib/type-roles";
import { resumeHint, type Resume } from "@/src/core";

/** The way back as the composer's button: where it goes and how many are left (spec learning 2026-11-29 §5.3). */
export function ResumeButton({ resume }: { resume: Resume }) {
	const text = resume.count ? `${resume.label} · ${resume.count}` : resume.label;
	return (
		<button
			type="submit"
			data-testid="next-problem-button"
			aria-label={text}
			className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--result-good)] px-4 font-ui text-xs font-medium uppercase tracking-wide text-white transition-opacity hover:opacity-90"
		>
			{text}
			<ArrowRightIcon className="size-4" />
		</button>
	);
}

/** The same way back as one muted line while he types, so it never disappears. */
export function ResumeHint({ resume }: { resume: Resume }) {
	return (
		<p data-testid="resume-hint" className={`${ROLE.chrome} px-3 pt-2`}>
			{resumeHint(resume)}
		</p>
	);
}
