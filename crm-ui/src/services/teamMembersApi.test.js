import assert from "node:assert/strict";
import test from "node:test";
import { createTeamMember, updateTeamMember, getAssigneeDirectory } from "./teamMembersApi.js";
import { createFollowUp, updateFollowUp } from "./followUpsApi.js";

test("name-only members never send login credentials and linking an account is optional", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => { requests.push({ url, body: JSON.parse(options.body) }); return new Response(JSON.stringify({ id: "member" })); });
  const form = { name: " Guru ", email: "", phone: "", divisions: ["MMC"], isActive: true, linkedUserId: "", password: "not-a-login" };
  await createTeamMember(form);
  assert.equal(requests[0].url, "/api/team-members");
  assert.deepEqual(requests[0].body, { name: "Guru", email: "", phone: "", divisions: ["MMC"], isActive: true, linkedUserId: null });
  await updateTeamMember({ id: "member", version: 3 }, { ...form, linkedUserId: "existing-login" });
  assert.equal(requests[1].body.expectedVersion, 3);
  assert.equal(requests[1].body.linkedUserId, "existing-login");
});

test("member assignments clear the previous user target without sending client history or creator", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => { requests.push(JSON.parse(options.body)); return new Response(JSON.stringify({})); });
  const record = { id: "task", version: 2, leadId: "lead", purpose: "Proposal", dueAt: "2030-01-01T00:00:00Z", assignmentChanged: true,
    assigneeMemberId: "member", assigneeUserId: null, createdByUserId: "forged", history: [] };
  await createFollowUp(record);
  assert.equal(requests[0].assigneeMemberId, "member");
  assert.equal(requests[0].assigneeUserId, null);
  assert.equal("createdByUserId" in requests[0], false);
  assert.equal("assignmentChanged" in requests[0], false);
  await updateFollowUp(record);
  assert.equal(requests[1].expectedVersion, 2);
  assert.equal(requests[1].assigneeUserId, null);
  assert.equal("history" in requests[1], false);
});

test("assignee directory rejects malformed responses", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ users: [] })));
  await assert.rejects(getAssigneeDirectory(), /Could not load/);
});
