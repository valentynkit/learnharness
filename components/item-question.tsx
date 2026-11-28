"use client";

import type { ReactNode } from "react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { ROLE } from "@/lib/type-roles";
import { GLOSSARY } from "@/src/core";

/** The question layout every graded item shares, quiz checks and concept cards alike (spec
 *  2026-11-28 coherent UX §5.5): eyebrow, an optional row under it, setup, code, the question,
 *  details, and the Give line. */
export function ItemQuestion({
	eyebrow,
	header,
	setup,
	code,
	lang,
	question,
	details,
	give,
	questionTestId,
}: {
	eyebrow: ReactNode;
	header?: ReactNode;
	setup?: string;
	code?: string;
	lang?: string;
	question: string;
	details?: string;
	give?: string[];
	questionTestId?: string;
}) {
	return (
		<div data-testid="item-question" className="flex flex-col gap-3">
			<div>
				<div className={ROLE.eyebrow}>{eyebrow}</div>
				{header && <div className="mt-1">{header}</div>}
			</div>
			{setup && (
				<div className={ROLE.reading}>
					<ToolContentResponse>{setup}</ToolContentResponse>
				</div>
			)}
			{code && <ToolContentResponse>{`\`\`\`${lang ?? ""}\n${code}\n\`\`\``}</ToolContentResponse>}
			<div data-testid={questionTestId} className={ROLE.reading}>
				<ToolContentResponse>{question}</ToolContentResponse>
			</div>
			{details && (
				<div className={ROLE.reading}>
					<ToolContentResponse>{details}</ToolContentResponse>
				</div>
			)}
			{give && give.length > 0 && (
				<p data-testid="concept-give" className={`${ROLE.label} text-sm`}>
					{GLOSSARY.give}: {give.join(" · ")}
				</p>
			)}
		</div>
	);
}
