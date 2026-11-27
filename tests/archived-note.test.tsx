import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ArchivedNote } from "../components/archived-note.tsx";

describe("ArchivedNote", () => {
	it("says Moved out of Archived once a message is sent in a chat that opened archived", () => {
		const html = renderToStaticMarkup(<ArchivedNote initialArchived sent />);
		assert.match(html, /Moved out of Archived/);
	});
	it("is absent while the archived chat is only open", () => {
		assert.equal(renderToStaticMarkup(<ArchivedNote initialArchived sent={false} />), "");
	});
	it("is absent for a chat that was never archived", () => {
		assert.equal(renderToStaticMarkup(<ArchivedNote initialArchived={false} sent />), "");
	});
});
