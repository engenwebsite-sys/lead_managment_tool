import assert from "node:assert/strict";
import { test } from "node:test";
import { projectPayload, createProject, updateProject, archiveProject, editProjectUpdate } from "./projectsApi.js";

test("project DTO excludes identity/history and clears dates when reopening", () => {
  const payload = projectPayload({ id: "forged", name: "Vision", company: "ABB", division: "MMC", status: "Active", startDate: "2026-01-01", actualCompletionDate: "2026-01-10", staffIds: ["staff"], history: ["forged"], version: 5 });
  assert.equal(payload.id, undefined);
  assert.equal(payload.history, undefined);
  assert.equal(payload.version, undefined);
  assert.equal(payload.actualCompletionDate, null);
  assert.equal(payload.expectedEndDate, null);
  assert.deepEqual(payload.staffIds, ["staff"]);
});

test("project mutations preserve the opened version and use archive instead of deletion", async () => {
  const original = globalThis.fetch;
  const writes = [];
  globalThis.fetch = async (url, options) => { writes.push({ url: String(url), method: options.method, body: JSON.parse(options.body) }); return new Response(JSON.stringify({ id: "p1" }), { status: 200, headers: { "Content-Type": "application/json" } }); };
  try {
    await createProject({ name: "Vision", status: "Active", linkedLeadId: "lead" });
    await updateProject({ id: "p1", version: 3 }, { name: "Revised", version: 99, status: "Active" });
    await archiveProject({ id: "p1", version: 4 });
    await archiveProject({ id: "p1", version: 5 }, true);
    await editProjectUpdate("p1", { id: "u1", version: 2 }, "Corrected notes");
    assert.equal(writes[0].body.linkedLeadId, "lead");
    assert.equal(writes[1].body.expectedVersion, 3);
    assert.equal(writes[2].method, "POST");
    assert.match(writes[2].url, /\/p1\/archive$/);
    assert.match(writes[3].url, /\/p1\/restore$/);
    assert.deepEqual(writes[4].body, { body: "Corrected notes", expectedVersion: 2 });
    assert.throws(() => updateProject({ id: "p1" }, { name: "Missing version" }), /Reload/);
  } finally { globalThis.fetch = original; }
});
