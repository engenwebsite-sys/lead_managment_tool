import { cloneElement, useEffect, useRef, useState } from "react";
import Modal from "../Modal";
import RecordPicker from "../RecordPicker";
import { Button } from "../ui";
import { divisions, divisionLabel } from "../../data/crm";
import { getProjectOptions, PROJECT_STATUSES } from "../../services/projectsApi";

const input = "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-950 focus:border-teal-600 focus:outline-teal-600";
function Field({ name, children, wide = false }) {
  return <label className={`min-w-0 space-y-1.5 text-xs font-semibold ${wide ? "sm:col-span-2" : ""}`}><span className="block">{name}</span>{cloneElement(children, { "aria-label": name })}</label>;
}

export default function ProjectEditor({ project, onClose, onSave }) {
  const [form, setForm] = useState({ name: project?.name || "", company: project?.company || "", division: project?.division || "",
    startDate: project?.startDate || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()),
    expectedEndDate: project?.expectedEndDate || "", actualCompletionDate: project?.actualCompletionDate || "",
    status: project?.status || "Active", inChargeKey: project?.inChargeKey || "", description: project?.description || "", staffIds: project?.staffIds || [], linkedLeadId: project?.linkedLeadId || "" });
  const [source, setSource] = useState("direct");
  const [leadName, setLeadName] = useState("");
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState("");
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    getProjectOptions(controller.signal).then((data) => { if (!controller.signal.aborted) { setOptions(data); setOptionsError(""); } }).catch((err) => { if (!controller.signal.aborted) setOptionsError(err.message); });
    return () => controller.abort();
  }, [retry]);
  function bind(key) { return { value: form[key], onChange: (event) => setForm((prev) => ({ ...prev, [key]: event.target.value })) }; }
  const charges = options?.inCharges.filter((person) => person.divisions.includes(form.division)) || [];
  const staff = options?.staff || [];
  async function save(event) {
    event.preventDefault();
    if (lock.current) return;
    if (!project && source === "lead" && !form.linkedLeadId) { setError("Select a lead to link this project."); return; }
    lock.current = true; setBusy(true); setError("");
    try { await onSave({ ...form, linkedLeadId: source === "lead" ? form.linkedLeadId : null }); }
    catch (err) { setError(err.message); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Modal title={project ? "Edit project" : "Create project"} onClose={busy ? () => {} : onClose}>
    <form onSubmit={save}><fieldset disabled={busy} className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
      {!project && <div className="space-y-3 sm:col-span-2"><fieldset className="flex flex-wrap gap-4 rounded-xl bg-teal-50 p-3 text-xs"><legend className="sr-only">Project source</legend>{[["direct", "Direct project"], ["lead", "From existing lead"]].map(([value, label]) => <label key={value} className="flex items-center gap-2"><input type="radio" name="project-source" checked={source === value} onChange={() => setSource(value)} />{label}</label>)}</fieldset>
        {source === "lead" && <><RecordPicker kind="lead" value={form.linkedLeadId} name={leadName} onChange={(lead) => { setLeadName(`${lead.customer} · ${lead.opportunityName || lead.description || "Lead"}`); setForm((prev) => ({ ...prev, linkedLeadId: lead.id, company: lead.customer, division: lead.division, inChargeKey: "", staffIds: [] })); }} /><p className="text-xs text-slate-600">Company and division are copied at creation. Later lead changes do not change this project.</p></>}
      </div>}
      <Field name="Project name *" wide><input autoFocus required maxLength={200} className={input} {...bind("name")} /></Field>
      <Field name="Company / Client name *"><input required readOnly={!project && source === "lead"} maxLength={120} className={input} {...bind("company")} /></Field>
      <Field name="Division *"><select required disabled={!project && source === "lead"} className={input} {...bind("division")}><option value="">Select division</option>{divisions.map((name) => <option key={name} value={name}>{divisionLabel(name)}</option>)}</select></Field>
      <Field name="Start date *"><input type="date" required className={input} {...bind("startDate")} /></Field>
      <Field name="Expected end date"><input type="date" min={form.startDate} className={input} {...bind("expectedEndDate")} /></Field>
      <Field name="Status *"><select className={input} {...bind("status")}>{PROJECT_STATUSES.map((name) => <option key={name}>{name}</option>)}</select></Field>
      {form.status === "Completed" && <Field name="Actual completion date *"><input type="date" required min={form.startDate} className={input} {...bind("actualCompletionDate")} /></Field>}
      <Field name="Project in-charge"><select className={input} {...bind("inChargeKey")}><option value="">Not assigned</option>{form.inChargeKey && !charges.some((person) => person.id === form.inChargeKey) && <option value={form.inChargeKey}>{project?.inChargeName || "Previously selected in-charge"}</option>}{charges.map((person) => <option value={person.id} key={person.id}>{person.name}{person.kind === "Team member" ? " (team member)" : ""}</option>)}</select></Field>
      <Field name="Description / Scope" wide><textarea rows={3} maxLength={10000} className={input} {...bind("description")} /></Field>
      <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3 sm:col-span-2"><legend className="px-1 text-xs font-semibold">Staff view access</legend><p className="text-xs leading-5 text-slate-600">Select the Staff who may view this project. Division access is also required. In-charge selection does not grant access.</p>
        {!options && !optionsError && <p role="status" className="text-xs">Loading staff...</p>}
        {optionsError && <p role="alert" className="text-xs text-rose-800">{optionsError} <button type="button" className="underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
        <div className="max-h-48 space-y-2 overflow-y-auto">{staff.filter((person) => form.staffIds.includes(person.id) || person.isActive && person.divisions.includes(form.division)).map((person) => {
          const eligible = person.isActive && person.divisions.includes(form.division);
          return <label key={person.id} className="flex items-start gap-2 text-xs leading-5"><input aria-label={`Allow ${person.name} to view project`} type="checkbox" checked={form.staffIds.includes(person.id)} disabled={!eligible && !form.staffIds.includes(person.id)} className="mt-1 accent-teal-800" onChange={(event) => setForm((prev) => ({ ...prev, staffIds: event.target.checked ? [...prev.staffIds, person.id] : prev.staffIds.filter((id) => id !== person.id) }))} /><span>{person.name}{!eligible && <span className="block text-amber-800">Remove access: inactive or outside this division.</span>}</span></label>;
        })}</div>
        {options && !staff.some((person) => person.isActive && person.divisions.includes(form.division)) && <p className="text-xs text-slate-600">No eligible Staff in this division.</p>}
        {form.staffIds.filter((id) => options && !staff.some((person) => person.id === id)).map((id) => <label key={id} className="flex gap-2 text-xs"><input type="checkbox" checked onChange={() => setForm((prev) => ({ ...prev, staffIds: prev.staffIds.filter((value) => value !== id) }))} />Remove unavailable account access</label>)}
      </fieldset>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800 sm:col-span-2">{error}</p>}
      <footer className="flex justify-end gap-2 border-t border-slate-200 pt-4 sm:col-span-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!options}>{busy ? "Saving..." : project ? "Save project" : "Create project"}</Button></footer>
    </fieldset></form>
  </Modal>;
}
