import { useEffect, useState } from "react";
import { BriefcaseBusiness, Plus, RefreshCw, Search } from "lucide-react";
import { Button, Card, CardHeading, EmptyState } from "../components/ui";
import Pagination from "../components/Pagination";
import ProjectEditor from "../components/projects/ProjectEditor";
import ProjectDetails, { ProjectBadge } from "../components/projects/ProjectDetails";
import { projectDate } from "../lib/projects";
import useServerPage from "../hooks/useServerPage";
import { divisionLabel } from "../data/crm";
import { viewLeadDivisions } from "../lib/permissions";
import { createProject, getProjectFilters, getProjectsPage, PROJECT_STATUSES, updateProject } from "../services/projectsApi";

const select = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 focus:outline-teal-600";

export default function ActiveProjects({ user }) {
  const isAdmin = user.role === "Admin";
  const [filters, setFilters] = useState({ q: "", status: "Active", division: "", inChargeKey: "", archived: false });
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(null);
  const [selected, setSelected] = useState(null);
  const [notice, setNotice] = useState("");
  const [options, setOptions] = useState([]);
  const [optionsError, setOptionsError] = useState("");
  const pagination = useServerPage(getProjectsPage, filters, revision);
  function changed() { setRevision((value) => value + 1); }
  useEffect(() => {
    const focus = () => setRevision((value) => value + 1);
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    getProjectFilters(controller.signal).then((data) => { if (!controller.signal.aborted) { setOptions(data); setOptionsError(""); } }).catch((error) => { if (!controller.signal.aborted) setOptionsError(error.message); });
    return () => controller.abort();
  }, [revision]);
  function filter(key, value) { setFilters((prev) => ({ ...prev, [key]: value })); }
  async function save(form) {
    const project = editor.project ? await updateProject(editor.project, form) : await createProject(form);
    setEditor(null); setSelected(project.id); setNotice("Project saved."); changed();
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-teal-950 p-5 text-white"><div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-lime-200">Delivery workspace</p><h2 className="mt-2 text-lg font-semibold">From opportunity to delivery</h2><p className="mt-2 max-w-lg text-xs leading-5 text-teal-100">Track project schedules, ownership and progress in one place.{!isAdmin && " Only projects shared with you are visible."}</p></div>{isAdmin && <Button onClick={() => setEditor({ project: null })} className="border-lime-200 bg-lime-200 text-teal-950 hover:border-lime-100 hover:bg-lime-100"><Plus size={16} />Create project</Button>}</div>
    {notice && <p role="status" className="text-xs text-teal-900">{notice}</p>}
    <Card><CardHeading title="Project register" description={`${pagination.total} matching project(s) · ${isAdmin ? "Administrator workspace" : "View only"}`}><Button variant="secondary" onClick={changed}><RefreshCw size={14} />Refresh projects</Button></CardHeading>
      <div className="grid gap-3 border-y border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="relative min-w-0"><Search size={15} className="absolute left-3 top-3 text-slate-500" /><span className="sr-only">Search projects</span><input value={filters.q} maxLength={120} onChange={(event) => filter("q", event.target.value)} placeholder="Project, company or reference..." className={`${select} w-full pl-9`} /></label>
        <select aria-label="Project status" value={filters.status} onChange={(event) => filter("status", event.target.value)} className={select}><option value="">All statuses</option>{PROJECT_STATUSES.map((name) => <option key={name}>{name}</option>)}</select>
        <select aria-label="Project division" value={filters.division} onChange={(event) => filter("division", event.target.value)} className={select}><option value="">All {isAdmin ? "divisions" : "assigned divisions"}</option>{viewLeadDivisions(user).map((name) => <option key={name} value={name}>{divisionLabel(name)}</option>)}</select>
        <select aria-label="Project in-charge filter" className={select} value={filters.inChargeKey} onChange={(event) => filter("inChargeKey", event.target.value)}><option value="">All in-charges</option>{options.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2 xl:col-span-4">{isAdmin && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={filters.archived} onChange={(event) => setFilters((prev) => ({ ...prev, archived: event.target.checked, status: "" }))} />Archived projects only</label>}<button className="text-xs font-semibold text-teal-800 underline" onClick={() => setFilters({ q: "", status: "", division: "", inChargeKey: "", archived: false })}>Clear filters</button></div>
        {optionsError && <p role="alert" className="text-xs text-rose-800 sm:col-span-2 xl:col-span-4">In-charge filters: {optionsError} <button className="underline" onClick={changed}>Retry</button></p>}
      </div>
      {pagination.loading && <p role="status" className="p-4 text-xs text-slate-600">Loading projects...</p>}
      {pagination.error && <p role="alert" className="p-4 text-xs text-rose-800">{pagination.error} <button className="underline" onClick={pagination.refresh}>Retry</button></p>}
      {!pagination.loading && !pagination.error && !pagination.total && <EmptyState icon={BriefcaseBusiness} title="No projects in this view" description={isAdmin ? "Create a project or adjust the filters to find existing work." : "Try another status or ask your administrator to share a project in your division."} />}
      {pagination.rows.length > 0 && <><div className="hidden overflow-x-auto md:block"><table className="w-full text-left text-xs"><thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr>{["Project / Company", "Division", "In-charge", "Start", "Expected end", "Status"].map((name) => <th key={name} className="px-4 py-3 font-semibold">{name}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{pagination.rows.map((project) => <tr key={project.id} className="cursor-pointer hover:bg-teal-50/50" onClick={() => setSelected(project.id)}><td className="max-w-xs px-4 py-4"><button onClick={(event) => { event.stopPropagation(); setSelected(project.id); }} className="break-words text-left text-sm font-semibold text-teal-900 underline decoration-teal-200 underline-offset-4">{project.name}</button><p className="mt-1 break-words text-slate-600">{project.company}</p><p className="mt-1 text-[10px] text-slate-400">{project.reference}</p></td><td className="px-4 py-4">{divisionLabel(project.division)}</td><td className="max-w-40 break-words px-4 py-4">{project.inChargeName || "Not assigned"}</td><td className="whitespace-nowrap px-4 py-4">{projectDate(project.startDate)}</td><td className="whitespace-nowrap px-4 py-4">{projectDate(project.expectedEndDate)}{project.overdue && <span className="mt-1 block text-[10px] font-semibold text-rose-700">Overdue</span>}</td><td className="px-4 py-4"><ProjectBadge project={project} /></td></tr>)}</tbody></table></div>
      <div className="space-y-3 p-3 md:hidden">{pagination.rows.map((project) => <button key={project.id} onClick={() => setSelected(project.id)} className="w-full rounded-xl border border-slate-200 p-4 text-left hover:bg-teal-50"><div className="flex items-start justify-between gap-2"><strong className="min-w-0 break-words text-sm text-teal-900">{project.name}</strong><ProjectBadge project={project} /></div><p className="mt-2 break-words text-xs text-slate-700">{project.company} · {divisionLabel(project.division)}</p><p className="mt-2 text-[11px] text-slate-500">{project.inChargeName || "In-charge not assigned"}</p><div className="mt-3 flex flex-wrap justify-between gap-2 text-[11px]"><span>Start: {projectDate(project.startDate)}</span><span className={project.overdue ? "font-semibold text-rose-700" : "text-slate-600"}>{project.overdue ? "Overdue · " : "Due: "}{projectDate(project.expectedEndDate)}</span></div></button>)}</div></>}
      <div className="px-4 pb-4"><Pagination pagination={pagination} /></div>
    </Card>
    {selected && !editor && <ProjectDetails id={selected} isAdmin={isAdmin} revision={revision} onChanged={changed} onClose={() => setSelected(null)} onEdit={(project) => setEditor({ project })} />}
    {editor && <ProjectEditor project={editor.project} onClose={() => setEditor(null)} onSave={save} />}
  </div>;
}
