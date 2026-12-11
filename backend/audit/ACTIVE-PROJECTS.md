# Active Projects

Administrators manage the separate Active Projects section. Staff see the section
only when an unarchived project is explicitly shared with them **and** they have
access to its division. Every list/detail/update/history/filter API applies the
same rule; Staff have no create/edit/progress/archive/restore capabilities.

Projects may be entered directly or created from a lead. A linked lead's company
and division are copied once at creation; the original lead is never modified.
Projects keep their snapshot when a lead changes or is archived. Multiple projects
may link to the same company/lead. Administrators can subsequently edit project
details independently. In-charge names may use login accounts or non-login team
members; selecting an in-charge does not grant Staff access.

The register defaults to Active status and supports status, division, in-charge,
search and archive filters with server pagination. Expected dates before today
are overdue only for unfinished, unarchived projects. Completed projects require
an actual completion date; reopening clears that date. Archive/restore retains
project data and viewers. No hard-delete endpoint is provided.

Progress updates and corrections record author/date and retain previous text in
paginated change history. Detail/access changes use optimistic versions; stale
saves fail with 409. Archived projects must be restored before editing or adding
updates. Staff do not receive the viewer-account list or its history IDs.

Migration `20261211_0027` only creates projects, project_viewers, project_updates
and project_changes. It does not backfill, delete or rewrite existing CRM tables.
Downgrading an empty project installation is supported; a downgrade with project
records is refused before dropping any table to prevent accidental data loss.
Back up the database before any future deployment. This feature was prepared
locally; no AWS changes or deployment are part of this implementation.
