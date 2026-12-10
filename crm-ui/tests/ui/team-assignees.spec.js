import { expect, test } from "@playwright/test";
import { followUp, mockCrm, owner, staff } from "./fixtures.js";

async function setup(page, user = owner, seedMember = false) {
  const errors = await mockCrm(page, {}, user);
  let account = { ...staff, version: 3, leadAccess: { MMC: false }, canCreateFollowUps: true, actionAssignees: [] };
  const members = seedMember ? [{ id: "name-only", name: "Guru", email: "", phone: "", divisions: ["MMC"], linkedUserId: null, isActive: true, version: 1 }] : [];
  const actions = [], writes = [];
  const lead = { id: "lead-old", customer: "Old customer", opportunityName: "Billing", description: "Billing proposal", division: "MMC", assigneeUserId: owner.id,
    version: 2, status: "New", priority: "Medium", leadSource: "Direct Enquiry", referredBy: null, history: [] };
  await page.route("**/api/**", async (route) => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    const list = (items) => ({ items, total: items.length, page: 1, pageSize: Number(url.searchParams.get("pageSize") || 100), pages: 1, hasMore: false });
    const memberOptions = members.map((member) => ({ id: `member:${member.id}`, name: member.name, kind: "Team member", isActive: true, divisions: member.divisions }));
    if (path === "/api/users") return route.fulfill({ json: { users: [owner, account], canManageUsers: true, adminCount: 1, adminLimit: 2, scope: "All accounts" } });
    if (path === `/api/users/${staff.id}` && req.method() === "PUT") {
      const body = req.postDataJSON(); writes.push({ path, body }); account = { ...account, ...body, version: 4 }; return route.fulfill({ json: account });
    }
    if (path === "/api/team-members/assignees") return route.fulfill({ json: [{ id: staff.id, name: staff.name, kind: "Login account", divisions: ["MMC"], isActive: true }, ...memberOptions] });
    if (path === "/api/team-members") {
      if (req.method() === "POST") {
        const body = req.postDataJSON(); writes.push({ path, body });
        const member = { ...body, id: "name-only", version: 1 }; members.push(member); return route.fulfill({ status: 201, json: member });
      }
      return route.fulfill({ json: list(members) });
    }
    if (path === "/api/leads") return route.fulfill({ json: list([lead]) });
    if (path === `/api/leads/${lead.id}`) return route.fulfill({ json: lead });
    if (path === "/api/follow-ups/assignees") return route.fulfill({ json: [{ id: user.id, name: user.name, kind: "Login account", divisions: ["MMC"], isActive: true }, ...memberOptions.filter((item) => user.role === "Admin" || user.actionAssignees?.includes(item.id))] });
    if (path === "/api/follow-ups") {
      if (req.method() === "POST") {
        const body = req.postDataJSON(); writes.push({ path, body });
        const record = { ...followUp, ...body, id: "delegated-task", customer: lead.customer, assignedTo: "Guru", createdByUserId: user.id };
        actions.push(record); return route.fulfill({ status: 201, json: record });
      }
      return route.fulfill({ json: list(actions) });
    }
    return route.fallback();
  });
  return { errors, writes };
}

async function openUsers(page) {
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Open navigation", exact: true });
  if (page.viewportSize().width < 1024) {
    await expect(menu).toBeVisible();
    await menu.click();
  }
  await page.locator('aside[aria-label="Workspace navigation"]').getByRole("button", { name: "Settings", exact: true }).click();
  if (page.viewportSize().width < 1024) await page.getByRole("combobox", { name: "Settings section", exact: true }).selectOption({ label: "Users & access" });
  else await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Users & access", exact: true }).click();
}

test("Owner adds a member without a login and grants its name to Staff", async ({ page }) => {
  const { errors, writes } = await setup(page);
  await openUsers(page);
  await page.getByRole("button", { name: "Add team member", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add team member", exact: true });
  await form.getByLabel("Name *", { exact: true }).fill("Guru");
  await form.getByRole("checkbox", { name: "MMC", exact: true }).check();
  await expect(form.getByRole("combobox", { name: "Link existing login (optional)", exact: true })).toHaveValue("");
  await form.getByRole("button", { name: "Save member", exact: true }).click();
  await expect(page.getByText("Team member saved.", { exact: true })).toBeVisible();
  expect(writes[0].path).toBe("/api/team-members");
  expect(writes[0].body.linkedUserId).toBeNull();
  expect(writes[0].body.email).toBe("");
  expect(writes[0].body.password).toBeUndefined();
  await page.getByRole("button", { name: `Edit ${staff.name}`, exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit login account", exact: true });
  await editor.getByRole("checkbox", { name: "Allow assignment to Guru (Team member)", exact: true }).check();
  await editor.getByRole("button", { name: "Save account", exact: true }).click();
  await expect(page.getByText("Login account updated.", { exact: true })).toBeVisible();
  expect(writes[1].body.actionAssignees).toEqual(["member:name-only"]);
  expect(errors).toEqual([]);
});

test("Staff selects a permitted non-login member from Assigned to and can track the action", async ({ page }) => {
  const user = { ...staff, leadAccess: { MMC: false }, canCreateFollowUps: true, actionAssignees: ["member:name-only"] };
  const { errors, writes } = await setup(page, user, true);
  await page.goto("/");
  await page.getByRole("button", { name: "Leads", exact: true }).click();
  await page.getByRole("button", { name: "Old customer", exact: true }).filter({ visible: true }).click();
  await page.getByRole("dialog", { name: "Billing", exact: true }).getByRole("button", { name: "Add action", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Schedule action", exact: true });
  await form.getByLabel("Purpose *", { exact: true }).fill("Prepare technical proposal");
  await form.getByRole("combobox", { name: "Assigned to", exact: true }).selectOption("member:name-only");
  await form.getByRole("button", { name: "Save action", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Billing", exact: true }).getByText("Prepare technical proposal", { exact: true })).toBeVisible();
  expect(writes[0].body.assigneeMemberId).toBe("name-only");
  expect(writes[0].body.assigneeUserId).toBeNull();
  expect(errors).toEqual([]);
});

test("ungranted member names are absent from Staff dropdown", async ({ page }) => {
  await setup(page, { ...staff, leadAccess: { MMC: false }, canCreateFollowUps: true, actionAssignees: [] }, true);
  await page.goto("/");
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("button", { name: "Add action", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Schedule action", exact: true });
  await form.getByRole("button", { name: "Select lead profile", exact: true }).click();
  await form.getByRole("button", { name: /Old customer.*MMC/ }).click();
  await expect(form.getByRole("combobox", { name: "Assigned to", exact: true }).getByRole("option", { name: "Guru (team member)", exact: true })).toHaveCount(0);
});

test("member form fits mobile and keeps login optional", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { errors } = await setup(page);
  await openUsers(page);
  await page.getByRole("button", { name: "Add team member", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Add team member", exact: true });
  await expect(form).toBeVisible();
  expect(await form.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await expect(form.getByRole("combobox", { name: "Link existing login (optional)", exact: true })).toHaveValue("");
  await page.screenshot({ path: test.info().outputPath("team-member-mobile.png") });
  expect(errors).toEqual([]);
});
