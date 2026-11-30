import { expect, test } from "@playwright/test";
import { followUp, mockCrm, owner, staff } from "./fixtures.js";

async function oldLeadFixture(page, canCreate) {
  const user = { ...staff, leadAccess: { nemilink: false }, canCreateFollowUps: canCreate };
  const errors = await mockCrm(page, {}, user);
  const lead = { id: "old-aswini", customer: "Aswini", division: "nemilink", description: "Additional machine implementation",
    status: "New", priority: "Medium", contact: "", leadSource: "Direct Enquiry", referredBy: null,
    assigneeUserId: owner.id, version: 2, opportunityName: "", history: [] };
  const actions = [];
  const writes = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request(), url = new URL(request.url());
    const list = (items) => ({ items, total: items.length, page: 1, pages: 1, hasMore: false, pageSize: Number(url.searchParams.get("pageSize") || 100) });
    if (url.pathname === "/api/leads") return route.fulfill({ json: list([lead]) });
    if (url.pathname === `/api/leads/${lead.id}`) return route.fulfill({ json: lead });
    if (url.pathname === "/api/follow-ups") {
      if (request.method() === "POST") {
        const body = request.postDataJSON(); writes.push(body);
        const record = { ...followUp, ...body, id: "new-own-action", customer: lead.customer, division: lead.division, assignedTo: user.name, assigneeUserId: user.id };
        actions.push(record);
        return route.fulfill({ status: 201, json: record });
      }
      return route.fulfill({ json: list(actions) });
    }
    return route.fallback();
  });
  return { lead, errors, writes };
}

test("Owner can independently enable Add actions for a view-only Staff account", async ({ page }) => {
  const errors = await mockCrm(page);
  let account = { ...staff, version: 3, leadAccess: { MMC: false }, canCreateFollowUps: false };
  let saved;
  await page.route("**/api/users", (route) => route.fulfill({ json: { users: [owner, account], canManageUsers: true, adminCount: 1, adminLimit: 2, scope: "All accounts" } }));
  await page.route(`**/api/users/${staff.id}`, (route) => {
    saved = route.request().postDataJSON();
    account = { ...account, ...saved, version: 4 };
    return route.fulfill({ json: account });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Users & access", exact: true }).click();
  await page.getByRole("button", { name: `Edit ${staff.name}`, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit login account", exact: true });
  await expect(dialog.getByRole("checkbox", { name: "Add actions", exact: true })).not.toBeChecked();
  await dialog.getByRole("checkbox", { name: "Add actions", exact: true }).check();
  await dialog.getByRole("button", { name: "Save account", exact: true }).click();
  await expect(page.getByText("Login account updated.", { exact: true })).toBeVisible();
  expect(saved.canCreateFollowUps).toBe(true);
  expect(saved.leadAccess).toEqual({ MMC: false });
  expect(saved.canEditFollowUps).toBe(false);
  expect(saved.canDeleteFollowUps).toBe(false);
  expect(saved.expectedVersion).toBe(3);
  expect(errors).toEqual([]);
});

test("enabled Staff can add an action to an old Admin-owned lead with no existing accessible actions", async ({ page }) => {
  const { lead, errors, writes } = await oldLeadFixture(page, true);
  await page.goto("/");
  await page.getByRole("button", { name: "Leads", exact: true }).click();
  await page.getByRole("button", { name: "Aswini", exact: true }).filter({ visible: true }).click();
  let dialog = page.getByRole("dialog", { name: "Aswini", exact: true });
  await expect(dialog.getByText("No actions in this view.", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Add action", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Schedule action", exact: true });
  await dialog.getByLabel("Purpose *").fill("Arrange client discussion");
  await dialog.getByRole("button", { name: "Save action", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Aswini", exact: true }).getByText("Arrange client discussion", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].leadId).toBe(lead.id);
  expect(lead.assigneeUserId).toBe(owner.id);
  expect(errors).toEqual([]);
});

test("disabled Staff cannot add actions in either lead details or the Actions page", async ({ page }) => {
  const { errors, writes } = await oldLeadFixture(page, false);
  await page.goto("/");
  await page.getByRole("button", { name: "Leads", exact: true }).click();
  await page.getByRole("button", { name: "Aswini", exact: true }).filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Aswini", exact: true });
  await expect(dialog.getByRole("button", { name: "Add action", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Actions", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add action", exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(0);
  expect(errors).toEqual([]);
});

test("Staff can complete an assigned action without permission to schedule the next action", async ({ page }) => {
  const errors = await mockCrm(page, {}, { ...staff, leadAccess: { MMC: false }, canCreateFollowUps: false });
  await page.goto("/");
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("row").filter({ hasText: followUp.purpose }).getByRole("button", { name: /^Complete / }).click();
  const dialog = page.getByRole("dialog", { name: "Complete action", exact: true });
  await expect(dialog.getByLabel("Next action — optional")).toHaveCount(0);
  await expect(dialog.getByLabel("Discussion notes *")).toBeEditable();
  await expect(dialog.getByRole("button", { name: "Complete action", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
