import { apiRequest } from "./apiClient.js";
import { getListPage, requireVersion } from "./paginationApi.js";

export const getTeamMembersPage = (filters) => getListPage("/api/team-members", filters);
export async function getAssigneeDirectory() {
  const result = await apiRequest("/api/team-members/assignees");
  if (!Array.isArray(result) || result.some((item) => !item.id || !item.name || !Array.isArray(item.divisions))) throw new Error("Could not load the assignee directory.");
  return result;
}
function payload(form) {
  return { name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), divisions: form.divisions,
    isActive: form.isActive, linkedUserId: form.linkedUserId || null };
}
export const createTeamMember = (form) => apiRequest("/api/team-members", { method: "POST", body: JSON.stringify(payload(form)) });
export const updateTeamMember = (member, form) => apiRequest(`/api/team-members/${encodeURIComponent(member.id)}`, {
  method: "PUT", body: JSON.stringify({ ...payload(form), expectedVersion: requireVersion(member.version) }),
});
