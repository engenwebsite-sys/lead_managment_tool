import { useEffect, useRef, useState } from "react";
import { Archive, Pencil, RotateCcw } from "lucide-react";
import Modal from "../Modal";
import Pagination from "../Pagination";
import { Button, EmptyState } from "../ui";
import useServerPage from "../../hooks/useServerPage";
import { projectDate } from "../../lib/projects";
import { divisionLabel } from "../../data/crm";
import { addProjectUpdate, archiveProject, editProjectUpdate, getProject, getProjectHistory, getProjectUpdates } from "../../services/projectsApi";

function timestamp(value) {
  return value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(/Z$|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`)) : "—";
}
export function ProjectBadge({ project }) {
  const colors = { Active: "bg-teal-50 text-teal-900", "Not started": "bg-slate-100 text-slate-700", "On hold": "bg-amber-50 text-amber-900", Completed: "bg-emerald-50 text-emerald-900", Cancelled: "bg-rose-50 text-rose-900" };
  return <span className={`inline-flex rounded-md px-2 py-1 text-[11px] font-semibold ${project.archivedAt ? "bg-slate-100 text-slate-600" : colors[project.status]}`}>{project.archivedAt ? "Archived" : project.status}</span>;
}

const labels = { name: "Project name", company: "Company", division: "Division", status: "Status", startDate: "Start date", expectedEndDate: "Expected end date", actualCompletionDate: "Completion date", description: "Scope", inChargeName: "In-charge", staffIds: "Staff view access", body: "Progress update", archivedAt: "Archive date" };
function display(value, key) {
  if (key === "staffIds") return `${value?.length || 0} staff member(s)`;
  if (value === null || value === undefined || value === "") return "Not set";
  return String(value);
}

function ProgressEditor({ note, onSave, onClose }) {
  const [body, setBody] = useState(note?.body || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  async function save(event) {
    event.preventDefault();
    if (lock.current || !body.trim()) return;
    lock.current = true; setBusy(true); setError("");
    try { await onSave(body.trim()); }
    catch (err) { setError(err.message); }
    finally { lock.current = false; setBusy(false); }
  }
  const title = note ? "Edit progress update" : "Add progress update";
  return <Modal title={title} ariaLabel={title} onClose={busy ? () => {} : onClose}>
    <form className="space-y-4 p-4" onSubmit={save}>
      <label className="block space-y-2 text-xs font-semibold">
        <span>Progress / Blockers / Remarks *</span>
        <textarea aria-label="Progress / Blockers / Remarks *" autoFocus required disabled={busy} rows={6} maxLength={10000} value={body} onChange={(event) => setBody(event.target.value)} className="w-full rounded-lg border border-slate-300 p-3 text-sm font-normal" />
      </label>
      {error && <p role="alert" className="text-xs text-rose-800">{error}</p>}
      <div className="flex justify-end gap-2"><Button disabled={busy} variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={busy || !body.trim()} type="submit">{busy ? "Saving..." : "Save update"}</Button></div>
    </form>
  </Modal>;
}

export default function ProjectDetails({ id, isAdmin, revision, onChanged, onEdit, onClose }) {
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [tab, setTab] = useState("Overview");
  const [progressEditor, setProgressEditor] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const requestKey = `${id}:${revision}:${retry}`;
  useEffect(() => {
    const controller = new AbortController();
    getProject(id, controller.signal).then((project) => { if (!controller.signal.aborted) setResult({ key: requestKey, project }); }).catch((err) => { if (!controller.signal.aborted) setResult({ key: requestKey, error: err.message }); });
    return () => controller.abort();
  }, [id, requestKey]);
  const current = result?.key === requestKey ? result : null;
  const project = current?.project;
  const updates = useServerPage(getProjectUpdates, { projectId: id }, revision, { enabled: Boolean(project) && tab === "Updates" });
  const history = useServerPage(getProjectHistory, { projectId: id }, revision, { enabled: Boolean(project) && tab === "History" });
  async function saveProgress(body) {
    if (progressEditor.note) await editProjectUpdate(id, progressEditor.note, body); else await addProjectUpdate(id, body);
    setProgressEditor(null); onChanged();
  }
  async function archive() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await archiveProject(project, Boolean(project.archivedAt)); setConfirm(false); onChanged(); }
    catch (err) { setError(err.message); }
    finally { lock.current = false; setBusy(false); }
  }
  if (progressEditor) return <ProgressEditor note={progressEditor.note} onClose={() => setProgressEditor(null)} onSave={saveProgress} />;
  if (confirm && project) {
    const title = project.archivedAt ? "Restore project?" : "Archive project?";
    return <Modal title={title} ariaLabel={title} onClose={busy ? () => {} : () => setConfirm(false)}>
      <div className="space-y-4 p-4"><p className="text-sm leading-6">{project.archivedAt ? "Restore this project to the register. Existing Staff grants and division access will apply again." : "Hide this project from Staff and the normal register. All project details, progress updates and history will be retained."}</p>
        {error && <p role="alert" className="text-xs text-rose-800">{error}</p>}
        <div className="flex justify-end gap-2"><Button disabled={busy} variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button><Button disabled={busy} onClick={archive}>{busy ? "Saving..." : project.archivedAt ? "Confirm restore" : "Confirm archive"}</Button></div>
      </div>
    </Modal>;
  }
  return <Modal title={project?.name || "Project details"} ariaLabel={project?.name || "Project details"} onClose={busy ? () => {} : onClose}>
    <div className="space-y-4 p-4 sm:p-5">
      {!current && <p role="status" className="text-sm">Loading project...</p>}
      {current?.error && <p role="alert" className="text-sm text-rose-800">{current.error} <button className="underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
      {project && <>
        <div className="rounded-xl border border-teal-100 bg-teal-50/70 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="text-[10px] font-semibold tracking-widest text-teal-800">{project.reference}</p><h3 className="mt-1 break-words text-base font-bold">{project.company}</h3><p className="mt-1 text-xs text-slate-700">{divisionLabel(project.division)} · {project.inChargeName || "In-charge not assigned"}</p></div><ProjectBadge project={project} /></div>{project.overdue && <p className="mt-3 text-xs font-semibold text-rose-800">Overdue · Expected {projectDate(project.expectedEndDate)}</p>}</div>
        {isAdmin && <div className="flex flex-wrap gap-2">{!project.archivedAt && <><Button variant="secondary" onClick={() => onEdit(project)}><Pencil size={15} />Edit project</Button><Button onClick={() => { setTab("Updates"); setProgressEditor({ note: null }); }}>Add progress update</Button></>}<Button variant="secondary" onClick={() => setConfirm(true)}>{project.archivedAt ? <RotateCcw size={15} /> : <Archive size={15} />}{project.archivedAt ? "Restore project" : "Archive project"}</Button></div>}
        {!isAdmin && <p className="text-xs text-slate-600">View only · Your administrator manages this project.</p>}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3" role="tablist" aria-label="Project details tabs">{["Overview", "Updates", "History"].map((name) => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${tab === name ? "bg-teal-900 text-white" : "bg-slate-100 text-slate-700"}`}>{name}</button>)}</div>
        <div role="tabpanel" aria-label={tab}>
          {tab === "Overview" && <><dl className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">{[["Start date", projectDate(project.startDate)], ["Expected end date", projectDate(project.expectedEndDate)], ["Actual completion date", projectDate(project.actualCompletionDate)], ["Status", project.status], ["In-charge", project.inChargeName || "Not assigned"], ["Created", timestamp(project.createdAt)], ["Last updated", timestamp(project.updatedAt)]].map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 break-words font-semibold text-slate-900">{value}</dd></div>)}</dl><h4 className="mt-5 text-xs font-semibold text-slate-500">Description / Scope</h4><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{project.description || "No scope added yet."}</p>{project.linkedLeadId && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">Created from a linked lead. Company and division are maintained independently here.</p>}{isAdmin && <p className="mt-4 text-xs text-slate-600">Staff view access: {project.staffIds.length} account(s). Manage names in Edit project.</p>}</>}
          {tab === "Updates" && <div className="space-y-3">{updates.loading && <p role="status" className="text-xs">Loading updates...</p>}{updates.error && <p role="alert" className="text-xs text-rose-800">{updates.error} <button onClick={updates.refresh} className="underline">Retry</button></p>}{updates.rows.map((note) => <article key={note.id} className="rounded-xl border border-slate-200 p-3"><div className="flex items-start justify-between gap-3"><p className="text-[11px] leading-5 text-slate-500">{note.author} · {timestamp(note.createdAt)}{note.version > 1 && <span className="block">Edited · {timestamp(note.updatedAt)} · Previous text retained in history</span>}</p>{isAdmin && !project.archivedAt && <Button variant="secondary" onClick={() => setProgressEditor({ note })}>Edit update</Button>}</div><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6">{note.body}</p></article>)}{!updates.loading && !updates.error && !updates.total && <EmptyState title="No progress updates yet" description="Project progress and blockers will appear here." />}<Pagination pagination={updates} /></div>}
          {tab === "History" && <div className="space-y-3">{history.loading && <p role="status" className="text-xs">Loading history...</p>}{history.error && <p role="alert" className="text-xs text-rose-800">{history.error} <button onClick={history.refresh} className="underline">Retry</button></p>}{history.rows.map((change) => <article key={change.id} className="border-l-2 border-teal-200 pl-3"><h4 className="text-xs font-bold">{change.message}</h4><p className="mt-1 text-[11px] text-slate-500">{change.actor} · {timestamp(change.createdAt)}</p><dl className="mt-2 space-y-2">{Object.entries(change.changes).filter(([key]) => labels[key]).map(([key, val]) => <div key={key} className="rounded-lg bg-slate-50 p-2 text-xs"><dt className="font-semibold">{labels[key]}</dt><dd className="mt-1 whitespace-pre-wrap break-words leading-5 text-slate-600">{display(val.before, key)} → {display(val.after, key)}</dd></div>)}</dl></article>)}<Pagination pagination={history} /></div>}
        </div>
      </>}
    </div>
  </Modal>;
}
