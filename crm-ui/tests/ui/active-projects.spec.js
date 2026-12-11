import { expect, test } from "@playwright/test";
import { mockCrm, owner, staff } from "./fixtures.js";

const project = { id: "project-1", reference: "PRJ-TEST001", name: "Vision AI", company: "ABB", division: "MMC", linkedLeadId: null,
  startDate: "2026-01-01", expectedEndDate: "2026-02-01", actualCompletionDate: null, status: "Active", inChargeKey: "member:guru", inChargeName: "Guru",
  description: "Industrial vision deployment", staffIds: [staff.id], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", archivedAt: null, version: 1, overdue: true };

async function setup(page, user = owner, seed = true, grant = true) {
  const errors = await mockCrm(page, {}, { ...user, leadAccess: { MMC: false } });
  let projects = seed ? [{ ...project }] : [];
  const notes = [], history = [], writes = [];
  const paged = (items) => ({ items, total: items.length, page: 1, pageSize: 100, pages: 1, hasMore: false });
  await page.route("**/api/**", async (route) => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    const body = req.method() === "GET" ? null : req.postDataJSON();
    if (path === "/api/projects/availability") return route.fulfill({ json: { canView: grant } });
    if (path === "/api/projects/options") return route.fulfill({ json: { inCharges: [{ id: "member:guru", name: "Guru", kind: "Team member", divisions: ["MMC"], isActive: true }], staff: [{ id: staff.id, name: staff.name, divisions: ["MMC"], isActive: true }] } });
    if (path === "/api/projects/filters") return route.fulfill({ json: [{ id: "member:guru", name: "Guru" }] });
    if (path === "/api/leads") return route.fulfill({ json: paged([{ id: "lead-abb", customer: "ABB", opportunityName: "ABB inquiry", division: "MMC", description: "Existing lead", version: 7 }]) });
    if (path === "/api/projects") {
      if (req.method() === "POST") {
        writes.push({ path, body });
        const item = { ...project, ...body, id: `new-${projects.length}`, reference: `PRJ-NEW${projects.length}`, inChargeName: body.inChargeKey ? "Guru" : "", overdue: false };
        projects.push(item); return route.fulfill({ status: 201, json: item });
      }
      const status = url.searchParams.get("status"), archived = url.searchParams.get("archived") === "true";
      return route.fulfill({ json: paged(projects.filter((item) => Boolean(item.archivedAt) === archived && (!status || item.status === status) && (user.role === "Admin" || grant))) });
    }
    const match = path.match(/^\/api\/projects\/([^/]+)(.*)$/);
    if (!match) return route.fallback();
    let item = projects.find((record) => record.id === match[1]);
    if (!item) return route.fulfill({ status: 404, json: { detail: "Project not found" } });
    const suffix = match[2];
    if (req.method() !== "GET") writes.push({ path, body });
    if (suffix === "/updates" && req.method() === "POST") {
      const note = { id: "note-1", projectId: item.id, body: body.body, author: owner.name, createdAt: "2026-12-11T04:30:00Z", updatedAt: "2026-12-11T04:30:00Z", version: 1 };
      notes.push(note); return route.fulfill({ status: 201, json: note });
    }
    if (suffix.startsWith("/updates/") && req.method() === "PUT") {
      const note = notes[0];
      history.push({ id: "change-1", message: "Progress update corrected", actor: owner.name, createdAt: "2026-12-11T04:31:00Z", changes: { body: { before: note.body, after: body.body } } });
      Object.assign(note, { body: body.body, version: 2 }); return route.fulfill({ json: note });
    }
    if (suffix === "/updates") return route.fulfill({ json: paged(notes) });
    if (suffix === "/history") return route.fulfill({ json: paged(history) });
    if (suffix === "/archive" || suffix === "/restore") item = { ...item, archivedAt: suffix === "/archive" ? "2026-12-11T04:30:00Z" : null, version: item.version + 1 };
    else if (req.method() === "PUT") item = { ...item, ...body, version: item.version + 1 };
    projects = projects.map((record) => record.id === item.id ? item : record);
    return route.fulfill({ json: user.role === "Staff" ? { ...item, staffIds: [] } : item });
  });
  return { errors, writes };
}

async function openProjects(page) {
  await page.goto("/");
  if (page.viewportSize().width < 1024) await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page.locator('aside[aria-label="Workspace navigation"]').getByRole("button", { name: "Active Projects", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Project register", exact: true })).toBeVisible();
}

test("Admin creates a direct project with a non-login in-charge and selected Staff access", async ({ page }) => {
  const { errors, writes } = await setup(page, owner, false);
  await openProjects(page);
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Create project", exact: true });
  await form.getByLabel("Project name *", { exact: true }).fill("Machine Upgrade");
  await form.getByLabel("Company / Client name *", { exact: true }).fill("ABB");
  await form.getByLabel("Division *", { exact: true }).selectOption("MMC");
  await form.getByLabel("Project in-charge", { exact: true }).selectOption("member:guru");
  await form.getByRole("checkbox", { name: `Allow ${staff.name} to view project`, exact: true }).check();
  await form.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Machine Upgrade", exact: true })).toBeVisible();
  expect(writes[0].body.linkedLeadId).toBeNull();
  expect(writes[0].body.staffIds).toEqual([staff.id]);
  expect(writes[0].body.inChargeKey).toBe("member:guru");
  expect(errors).toEqual([]);
});

test("Admin links an existing lead, then corrects progress and archives/restores without deletion", async ({ page }) => {
  const { errors, writes } = await setup(page);
  await openProjects(page);
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Create project", exact: true });
  await form.getByRole("radio", { name: "From existing lead", exact: true }).check();
  await form.getByRole("button", { name: "Select lead profile", exact: true }).click();
  await form.getByRole("button", { name: /ABB inquiry/ }).click();
  await expect(form.getByLabel("Company / Client name *", { exact: true })).toHaveValue("ABB");
  await expect(form.getByLabel("Division *", { exact: true })).toHaveValue("MMC");
  await form.getByLabel("Project name *", { exact: true }).fill("Second ABB project");
  await form.getByRole("button", { name: "Create project", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Second ABB project", exact: true });
  await details.getByRole("button", { name: "Add progress update", exact: true }).click();
  let note = page.getByRole("dialog", { name: "Add progress update", exact: true });
  await note.getByLabel("Progress / Blockers / Remarks *", { exact: true }).fill("Awaiting hardware");
  await note.getByRole("button", { name: "Save update", exact: true }).click();
  await expect(details.getByText("Awaiting hardware", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Edit update", exact: true }).click();
  note = page.getByRole("dialog", { name: "Edit progress update", exact: true });
  await note.getByLabel("Progress / Blockers / Remarks *", { exact: true }).fill("Hardware received");
  await note.getByRole("button", { name: "Save update", exact: true }).click();
  await details.getByRole("tab", { name: "History", exact: true }).click();
  await expect(details.getByText("Awaiting hardware → Hardware received", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Archive project", exact: true }).click();
  await page.getByRole("dialog", { name: "Archive project?", exact: true }).getByRole("button", { name: "Confirm archive", exact: true }).click();
  await details.getByRole("button", { name: "Restore project", exact: true }).click();
  await page.getByRole("dialog", { name: "Restore project?", exact: true }).getByRole("button", { name: "Confirm restore", exact: true }).click();
  await expect(details.getByRole("button", { name: "Edit project", exact: true })).toBeVisible();
  expect(writes[0].body.linkedLeadId).toBe("lead-abb");
  expect(writes.some((write) => write.path.endsWith("/archive"))).toBe(true);
  expect(writes.some((write) => write.path.endsWith("/restore"))).toBe(true);
  expect(errors).toEqual([]);
});

test("Staff can read shared projects on mobile and cannot see management actions", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { errors, writes } = await setup(page, staff);
  await openProjects(page);
  await expect(page.getByRole("button", { name: "Create project", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Vision AI.*Active/ }).click();
  const details = page.getByRole("dialog", { name: "Vision AI", exact: true });
  await expect(details.getByText("View only · Your administrator manages this project.", { exact: true })).toBeVisible();
  await expect(details.getByRole("button", { name: "Edit project", exact: true })).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Archive project", exact: true })).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Add progress update", exact: true })).toHaveCount(0);
  await details.getByRole("tab", { name: "Updates", exact: true }).click();
  await expect(details.getByText("No progress updates yet", { exact: true })).toBeVisible();
  expect(await details.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath("staff-project-mobile.png") });
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Staff without a project grant has no Active Projects navigation", async ({ page }) => {
  const { errors } = await setup(page, staff, true, false);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Workspace overview", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Active Projects", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Admin project form fits a narrow screen and exposes end-date and access controls", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { errors } = await setup(page);
  await openProjects(page);
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Create project", exact: true });
  await form.getByLabel("Division *", { exact: true }).selectOption("MMC");
  await form.getByLabel("Status *", { exact: true }).selectOption("Completed");
  await expect(form.getByLabel("Actual completion date *", { exact: true })).toBeVisible();
  await expect(form.getByRole("checkbox", { name: `Allow ${staff.name} to view project`, exact: true })).toBeVisible();
  expect(await form.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath("admin-project-form-mobile.png") });
  expect(errors).toEqual([]);
});
