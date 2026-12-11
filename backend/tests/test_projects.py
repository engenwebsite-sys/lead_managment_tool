import unittest
from datetime import datetime, timezone
from sqlalchemy import func, select
from app.models.lead import Lead
from app.models.project import Project, ProjectChange, ProjectUpdate
import test_crm_access as fixtures


class ProjectTests(unittest.TestCase):
    setUp = fixtures.CrmAccessTests.setUp
    tearDown = fixtures.CrmAccessTests.tearDown
    lead = fixtures.CrmAccessTests.lead

    def create(self, **fields):
        response = self.client.post("/api/projects", json={"name": "Vision AI", "company": "ABB", "division": "MMC",
            "startDate": "2026-01-01", "expectedEndDate": "2026-02-01", "staffIds": [self.accounts[2].id], **fields})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def edit(self, item, **fields):
        keys = ["name", "company", "division", "startDate", "expectedEndDate", "actualCompletionDate", "status", "inChargeKey", "description", "staffIds"]
        return self.client.put(f"/api/projects/{item['id']}", json={**{key: item[key] for key in keys}, "expectedVersion": item["version"], **fields})

    def test_explicit_staff_grant_and_division_both_required_and_staff_is_read_only(self):
        item = self.create()
        path = "/api/projects/" + item["id"]
        allowed, denied = self.headers[2], self.headers[3]
        self.assertTrue(self.client.get("/api/projects/availability", headers=allowed).json()["canView"])
        self.assertFalse(self.client.get("/api/projects/availability", headers=denied).json()["canView"])
        self.assertEqual(self.client.get("/api/projects", headers=allowed).json()["total"], 1)
        self.assertEqual(self.client.get("/api/projects", params={"q": "ABB"}, headers=denied).json()["total"], 0)
        self.assertEqual(self.client.get(path, headers=denied).status_code, 404)
        self.assertEqual(self.client.get(path + "/history", headers=denied).status_code, 404)
        self.assertEqual(self.client.get(path + "/updates", headers=denied).status_code, 404)
        self.assertEqual(self.client.get(path, headers=allowed).json()["staffIds"], [])
        for method, suffix, body in [("post", "", {"name": "Forged", "startDate": "2026-01-01"}),
            ("put", "/" + item["id"], {"name": "Forged", "startDate": "2026-01-01", "expectedVersion": 1}),
            ("post", "/" + item["id"] + "/archive", {"expectedVersion": 1}),
            ("post", "/" + item["id"] + "/restore", {"expectedVersion": 1}),
            ("post", "/" + item["id"] + "/updates", {"body": "Forged"})]:
            self.assertEqual(getattr(self.client, method)("/api/projects" + suffix, json=body, headers=allowed).status_code, 403)
        self.assertEqual(self.client.get("/api/projects/options", headers=allowed).status_code, 403)
        self.accounts[2].lead_division_access = {"ENGEN": False}
        self.db.commit()
        self.assertEqual(self.client.get(path, headers=allowed).status_code, 404)
        self.assertEqual(self.client.get("/api/projects", headers=allowed).json()["total"], 0)

    def test_linked_leads_are_snapshots_and_allow_multiple_projects_without_mutating_lead(self):
        lead = self.lead("ABB")
        before = {column.name: getattr(self.db.get(Lead, lead["id"]), column.name) for column in Lead.__table__.columns}
        one = self.create(linkedLeadId=lead["id"], company="Ignored client text", division="ENGEN")
        two = self.create(name="Machine Upgrade", linkedLeadId=lead["id"])
        self.assertNotEqual(one["id"], two["id"])
        self.assertNotEqual(one["reference"], two["reference"])
        self.assertEqual((one["company"], one["division"]), ("ABB", "MMC"))
        stored = self.db.get(Lead, lead["id"])
        self.assertEqual({column.name: getattr(stored, column.name) for column in Lead.__table__.columns}, before)
        stored.customer = "Renamed lead"
        stored.deleted_at = datetime.now(timezone.utc)
        self.db.commit()
        self.assertEqual(self.client.get("/api/projects/" + one["id"]).json()["company"], "ABB")
        changed = self.edit(one, company="Project-specific client")
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(self.client.get("/api/projects/" + two["id"]).json()["company"], "ABB")
        self.assertEqual(self.db.get(Lead, lead["id"]).customer, "Renamed lead")

    def test_grants_revocation_stale_saves_and_archive_restore_preserve_records(self):
        item = self.create()
        path = "/api/projects/" + item["id"]
        revised = self.edit(item, staffIds=[]).json()
        self.assertEqual(self.client.get(path, headers=self.headers[2]).status_code, 404)
        self.assertEqual(self.edit(item, name="Stale").status_code, 409)
        restored_access = self.edit(revised, staffIds=[self.accounts[2].id]).json()
        archived = self.client.post(path + "/archive", json={"expectedVersion": restored_access["version"]})
        self.assertEqual(archived.status_code, 200, archived.text)
        self.assertEqual(self.client.get("/api/projects").json()["total"], 0)
        self.assertEqual(self.client.get("/api/projects", params={"archived": True}).json()["total"], 1)
        self.assertEqual(self.client.get("/api/projects", params={"archived": True}, headers=self.headers[2]).json()["total"], 0)
        self.assertEqual(self.client.get(path, headers=self.headers[2]).status_code, 404)
        self.assertEqual(self.client.post(path + "/updates", json={"body": "Blocked"}).status_code, 409)
        self.assertEqual(self.edit(archived.json(), name="Blocked").status_code, 409)
        result = self.client.post(path + "/restore", json={"expectedVersion": archived.json()["version"]})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(self.client.get(path, headers=self.headers[2]).status_code, 200)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(Project)), 1)
        history = self.client.get(path + "/history").json()["items"]
        self.assertTrue(any(event["message"] == "Project archived" for event in history))
        self.assertTrue(any(event["message"] == "Project restored" for event in history))

    def test_progress_corrections_keep_original_text_history_and_cannot_cross_projects(self):
        item, other = self.create(), self.create(name="Other")
        path = "/api/projects/" + item["id"]
        result = self.client.post(path + "/updates", json={"body": "Original blocker"})
        self.assertEqual(result.status_code, 201, result.text)
        note = result.json()
        corrected = self.client.put(path + "/updates/" + note["id"], json={"body": "Corrected blocker", "expectedVersion": 1})
        self.assertEqual(corrected.status_code, 200, corrected.text)
        self.assertEqual(self.client.put(path + "/updates/" + note["id"], json={"body": "Stale", "expectedVersion": 1}).status_code, 409)
        self.assertEqual(self.client.put(path + "/updates/" + note["id"], headers=self.headers[2], json={"body": "Forged", "expectedVersion": 2}).status_code, 403)
        self.assertEqual(self.client.put(f"/api/projects/{other['id']}/updates/{note['id']}", json={"body": "Wrong", "expectedVersion": 2}).status_code, 404)
        events = self.client.get(path + "/history", headers=self.headers[2]).json()["items"]
        correction = next(event for event in events if event["message"] == "Progress update corrected")
        self.assertEqual(correction["changes"]["body"], {"before": "Original blocker", "after": "Corrected blocker"})
        self.assertFalse(any("staffIds" in event["changes"] for event in events))
        self.assertEqual(self.db.scalar(select(func.count()).select_from(ProjectUpdate)), 1)

    def test_dates_in_charge_and_staff_validation_and_closed_project_reopening(self):
        member = self.client.post("/api/team-members", json={"name": "Guru", "divisions": ["MMC"]}).json()
        item = self.create(inChargeKey="member:" + member["id"], staffIds=[])
        self.assertEqual(item["inChargeName"], "Guru")
        self.assertTrue(item["overdue"])
        self.assertEqual(self.client.get("/api/projects", headers=self.headers[2]).json()["total"], 0)
        for fields in [{"expectedEndDate": "2025-12-31"}, {"status": "Completed"}, {"actualCompletionDate": "2026-01-02"},
            {"staffIds": [self.accounts[3].id]}, {"staffIds": [self.accounts[0].id]}, {"inChargeKey": "member:missing"},
            {"company": ""}, {"division": None}]:
            self.assertEqual(self.edit(item, **fields).status_code, 422, fields)
        completed = self.edit(item, status="Completed", actualCompletionDate="2026-01-15")
        self.assertEqual(completed.status_code, 200, completed.text)
        self.assertFalse(completed.json()["overdue"])
        reopened = self.edit(completed.json(), status="Active", actualCompletionDate=None)
        self.assertEqual(reopened.status_code, 200, reopened.text)
        self.assertIsNone(reopened.json()["actualCompletionDate"])

    def test_bounded_pagination_filters_and_invalid_lead_do_not_create_partial_records(self):
        self.create(name="One")
        self.create(name="Two", status="On hold")
        page = self.client.get("/api/projects", params={"pageSize": 1}).json()
        self.assertEqual((page["total"], page["pages"], page["hasMore"]), (2, 2, True))
        self.assertEqual(self.client.get("/api/projects", params={"status": "On hold"}).json()["total"], 1)
        self.assertEqual(self.client.get("/api/projects", params={"q": "%"}).json()["total"], 0)
        self.assertEqual(self.client.get("/api/projects", params={"division": "ENGEN"}, headers=self.headers[2]).json()["total"], 0)
        self.assertEqual(self.client.get("/api/projects", params={"pageSize": 101}).status_code, 422)
        response = self.client.post("/api/projects", json={"name": "Invalid", "linkedLeadId": "missing", "startDate": "2026-01-01"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(Project)), 2)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(ProjectChange)), 2)
