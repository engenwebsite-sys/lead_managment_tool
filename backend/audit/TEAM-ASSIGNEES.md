# Action assignees without login accounts

The Owner manages **Settings > Users & access > Team members / Assignee names**.
Add the member's name and divisions; email, phone and an existing login link are optional.
Adding a member does not create a login account or password. Other administrators can view the directory.

Edit a Staff login and enable **Add actions** when needed. Under **Allowed action assignees**,
select additional login accounts or team members that this Staff member may assign to.
Staff can always assign to themselves. The action dropdown includes only active, permitted
assignees eligible for the selected lead's division. Grants alone never expand division access.
Changing Staff grants revokes existing sessions; sign in again to use the updated permissions.

An action assigned to a member without a login remains accessible to its creator while the
creator retains access to that division. Existing action Edit/Delete permissions still apply.
Other Staff do not gain access merely because their display name matches the assignee.
Linking a member to an existing login lets that account access the member's actions within
its permitted divisions, without changing action IDs. Deactivating a member removes that
name from new assignment choices while preserving existing assignments and their labels.

Release backend and frontend together after backing up the database. Migration
`20261209_0026` adds the directory, empty Staff grants and nullable action member/creator IDs.
It does not rename, delete or remap existing actions. Legacy assignments retain their previous
access rules; no display-name-based migration is performed.
