import { useEffect, useRef, useState } from "react";
import { Plus, Pencil } from "lucide-react";
import Modal from "../Modal";
import Pagination from "../Pagination";
import { Button, Card, CardHeading, IconButton } from "../ui";
import useServerPage from "../../hooks/useServerPage";
import { divisions, divisionLabel } from "../../data/crm";
import { getUsers } from "../../services/usersApi";
import { createTeamMember, getTeamMembersPage, updateTeamMember } from "../../services/teamMembersApi";

const inputClass = "mt-1.5 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950";
function MemberForm({ member, onClose, onSave }) {
  const [form, setForm] = useState({ name: member?.name || "", email: member?.email || "", phone: member?.phone || "",
    divisions: member?.divisions || [], linkedUserId: member?.linkedUserId || "", isActive: member?.isActive ?? true });
  const [users, setUsers] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    getUsers().then((result) => { if (active) setUsers(result.users); }).catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, []);
  function bind(field) { return { value: form[field], onChange: (event) => setForm((previous) => ({ ...previous, [field]: event.target.value })) }; }
  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    if (!form.name.trim() || !form.divisions.length) { setError("Enter a name and select at least one division."); return; }
    lock.current = true; setBusy(true); setError("");
    try { await onSave(form); } catch (err) { setError(err.message); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Modal title={member ? "Edit team member" : "Add team member"} onClose={busy ? () => {} : onClose}>
    <form onSubmit={submit}><fieldset disabled={busy} className="space-y-4 p-4 sm:p-5">
      <p className="text-xs text-slate-600">Add a name for action assignments. A login account is optional.</p>
      <label className="block text-xs font-semibold">Name *<input required maxLength={100} className={inputClass} {...bind("name")} /></label>
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-semibold">Email (optional)<input type="email" maxLength={254} className={inputClass} {...bind("email")} /></label><label className="text-xs font-semibold">Phone (optional)<input type="tel" maxLength={40} className={inputClass} {...bind("phone")} /></label></div>
      <fieldset><legend className="mb-2 text-xs font-semibold">Divisions *</legend><div className="grid grid-cols-2 gap-2">{divisions.map((name) => <label key={name} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.divisions.includes(name)} onChange={(event) => setForm((previous) => ({ ...previous, divisions: event.target.checked ? [...previous.divisions, name] : previous.divisions.filter((value) => value !== name) }))} />{divisionLabel(name)}</label>)}</div></fieldset>
      <label className="block text-xs font-semibold">Link existing login (optional)<select aria-label="Link existing login (optional)" className={inputClass} {...bind("linkedUserId")}>
        <option value="">No login required</option>
        {form.linkedUserId && !users.some((user) => user.id === form.linkedUserId) && <option value={form.linkedUserId}>Current linked account</option>}
        {users.filter((user) => user.isActive || user.id === form.linkedUserId).map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}
      </select></label>
      {loadError && <p role="alert" className="text-xs text-rose-800">Login list: {loadError}. You can still add a member without a login.</p>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isActive} onChange={(event) => setForm((previous) => ({ ...previous, isActive: event.target.checked }))} />Member active</label>
      {error && <p role="alert" className="text-xs text-rose-800">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-slate-200 pt-4"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">{busy ? "Saving..." : "Save member"}</Button></div>
    </fieldset></form>
  </Modal>;
}

export default function TeamMembers({ currentUser }) {
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState("");
  const pagination = useServerPage(getTeamMembersPage, { q: search });
  async function save(form) {
    if (editor.member) await updateTeamMember(editor.member, form); else await createTeamMember(form);
    setEditor(null); setNotice("Team member saved."); pagination.refresh();
  }
  return <Card><CardHeading title="Team members / Assignee names" description="Manage names for assignments, with or without a login.">
    {currentUser.isOwner && <Button onClick={() => setEditor({ member: null })}><Plus size={16} />Add team member</Button>}
  </CardHeading><div className="space-y-3 px-4 pb-4 sm:px-5">
    <label className="block text-xs font-semibold">Search team members<input maxLength={120} className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
    {notice && <p role="status" className="text-xs text-teal-900">{notice}</p>}
    {pagination.error && <p role="alert" className="text-xs text-rose-800">{pagination.error} <button type="button" onClick={pagination.refresh}>Retry</button></p>}
    {pagination.loading && <p role="status" className="text-xs">Loading team members...</p>}
    {pagination.rows.map((member) => <article key={member.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3">
      <div className="min-w-0 text-xs leading-6"><strong className="block break-words text-sm">{member.name}</strong><p className="break-words">{member.divisions.map(divisionLabel).join(", ")}</p><p className="break-all">{[member.email, member.phone].filter(Boolean).join(" · ")}</p><p>{member.isActive ? "Active" : "Inactive"} · {member.linkedUserId ? "Linked login" : "No login"}</p></div>
      {currentUser.isOwner && <IconButton aria-label={`Edit team member ${member.name}`} onClick={() => setEditor({ member })}><Pencil size={16} /></IconButton>}
    </article>)}
    {!pagination.loading && !pagination.error && !pagination.total && <p className="text-xs text-slate-600">No team members added yet. Existing login accounts remain available as assignees.</p>}
    <Pagination pagination={pagination} />
  </div>{editor && <MemberForm member={editor.member} onClose={() => setEditor(null)} onSave={save} />}</Card>;
}
