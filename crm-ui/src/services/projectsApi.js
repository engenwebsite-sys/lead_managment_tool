import { apiRequest } from "./apiClient.js";
import { getListPage, requireVersion } from "./paginationApi.js";

export const PROJECT_STATUSES = ["Not started", "Active", "On hold", "Completed", "Cancelled"];
export const getProjectsPage = (filters) => getListPage("/api/projects", filters);
export const getProject = (id, signal) => apiRequest(`/api/projects/${encodeURIComponent(id)}`, { signal });
export const getProjectAvailability = (signal) => apiRequest("/api/projects/availability", { signal });
export const getProjectOptions = (signal) => apiRequest("/api/projects/options", { signal });
export const getProjectFilters = (signal) => apiRequest("/api/projects/filters", { signal });
export const getProjectUpdates = ({ projectId, ...filters }) => getListPage(`/api/projects/${encodeURIComponent(projectId)}/updates`, filters);
export const getProjectHistory = ({ projectId, ...filters }) => getListPage(`/api/projects/${encodeURIComponent(projectId)}/history`, filters);

export function projectPayload(form) {
  const fields = ["name", "company", "division", "startDate", "status", "inChargeKey", "description", "staffIds"];
  const payload = Object.fromEntries(fields.filter((key) => form[key] !== undefined).map((key) => [key, form[key]]));
  payload.expectedEndDate = form.expectedEndDate || null;
  payload.actualCompletionDate = form.status === "Completed" ? form.actualCompletionDate || null : null;
  return payload;
}
export const createProject = (form) => apiRequest("/api/projects", { method: "POST", body: JSON.stringify({ ...projectPayload(form), linkedLeadId: form.linkedLeadId || null }) });
export const updateProject = (project, form) => apiRequest(`/api/projects/${encodeURIComponent(project.id)}`, { method: "PUT", body: JSON.stringify({ ...projectPayload(form), expectedVersion: requireVersion(project.version) }) });
export const archiveProject = (project, restore = false) => apiRequest(`/api/projects/${encodeURIComponent(project.id)}/${restore ? "restore" : "archive"}`, { method: "POST", body: JSON.stringify({ expectedVersion: requireVersion(project.version) }) });
export const addProjectUpdate = (id, body) => apiRequest(`/api/projects/${encodeURIComponent(id)}/updates`, { method: "POST", body: JSON.stringify({ body }) });
export const editProjectUpdate = (id, note, body) => apiRequest(`/api/projects/${encodeURIComponent(id)}/updates/${encodeURIComponent(note.id)}`, { method: "PUT", body: JSON.stringify({ body, expectedVersion: requireVersion(note.version) }) });
