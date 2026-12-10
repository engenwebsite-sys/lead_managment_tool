import unittest
from datetime import datetime, timedelta, timezone
from sqlalchemy import func, select
from app.models.user import User, UserAuditEvent
from app.models.follow_up import FollowUp
from app.models.team_member import TeamMember
from auth_helpers import TEST_PASSWORD
import test_crm_access as crm_fixtures


class TeamMemberTests(unittest.TestCase):
    setUp = crm_fixtures.CrmAccessTests.setUp
    tearDown = crm_fixtures.CrmAccessTests.tearDown
    lead = crm_fixtures.CrmAccessTests.lead
    assign = crm_fixtures.CrmAccessTests.assign

    def member(self, name="Guru", **changes):
        result = self.client.post("/api/team-members", json={"name": name, "divisions": ["MMC"], **changes})
        self.assertEqual(result.status_code, 201, result.text)
        return result.json()

    def login(self, number=2):
        result = self.client.post("/api/auth/login", json={"email": self.accounts[number].email, "password": TEST_PASSWORD})
        self.assertEqual(result.status_code, 200, result.text)
        return {"Authorization": "Bearer " + result.json()["accessToken"]}

    def grant(self, keys, version=1, **changes):
        result = self.client.put(f"/api/users/{self.accounts[2].id}", json={"expectedVersion": version, "actionAssignees": keys, **changes})
        self.assertEqual(result.status_code, 200, result.text)
        return self.login()

    def create_action(self, lead, headers=None, **changes):
        return self.client.post("/api/follow-ups", headers=headers or self.headers[0], json={"leadId": lead["id"], "purpose": "Prepare proposal",
            "dueAt": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat(), **changes})

    def test_name_only_directory_does_not_create_logins_and_is_owner_managed(self):
        before = self.db.scalar(select(func.count()).select_from(User))
        member = self.member(email="guru@example.test", phone="1234567890")
        self.assertIsNone(member["linkedUserId"])
        self.assertEqual(self.db.scalar(select(func.count()).select_from(User)), before)
        self.assertEqual(self.client.get("/api/team-members", headers=self.headers[1]).status_code, 200)
        self.assertEqual(self.client.get("/api/team-members", headers=self.headers[2]).status_code, 403)
        self.assertEqual(self.client.get("/api/team-members/assignees", headers=self.headers[2]).status_code, 403)
        self.assertEqual(self.client.post("/api/team-members", headers=self.headers[1], json={"name": "Blocked", "divisions": ["MMC"]}).status_code, 403)
        self.assertEqual(self.client.post("/api/team-members", json={"name": "Bad email", "email": "invalid", "divisions": ["MMC"]}).status_code, 422)
        self.assertEqual(self.client.post("/api/team-members", json={"name": "No division", "divisions": []}).status_code, 422)
        self.assertEqual(self.client.post("/api/team-members", json={"name": "No access", "divisions": ["MMC"], "linkedUserId": self.accounts[3].id}).status_code, 422)
        duplicate = self.member()
        self.assertNotEqual(duplicate["id"], member["id"])
        page = self.client.get("/api/team-members", params={"q": "guru@", "pageSize": 1}).json()
        self.assertEqual(page["total"], 1)
        self.assertEqual(page["items"][0]["id"], member["id"])
        self.assertTrue(self.db.scalar(select(UserAuditEvent.id).where(UserAuditEvent.action == "Team member created")))

    def test_staff_delegation_uses_granted_id_and_creator_can_track_name_only_work(self):
        self.accounts[3].lead_division_access = {"MMC": False}
        self.db.commit()
        lead = self.lead()
        self.assign("leads", lead, 3)
        member = self.member()
        duplicate = self.member()
        key = "member:" + member["id"]
        denied = self.create_action(lead, self.headers[2], assigneeMemberId=member["id"])
        self.assertEqual(denied.status_code, 403)
        headers = self.grant([key], canEditFollowUps=True)
        self.assertEqual(self.client.get("/api/auth/me", headers=self.headers[2]).status_code, 401)
        options = self.client.get("/api/follow-ups/assignees", params={"leadId": lead["id"]}, headers=headers).json()
        self.assertEqual({item["id"] for item in options}, {self.accounts[2].id, key})
        self.assertEqual(self.create_action(lead, headers, assigneeMemberId=duplicate["id"], assignedTo=member["name"]).status_code, 403)
        self.assertEqual(self.create_action(lead, headers, assigneeMemberId=member["id"], assigneeUserId=self.accounts[2].id).status_code, 422)
        created = self.create_action(lead, headers, assigneeMemberId=member["id"], assignedTo="Forged display name")
        self.assertEqual(created.status_code, 201, created.text)
        task = created.json()
        self.assertEqual(task["assignedTo"], "Guru")
        self.assertEqual(task["createdByUserId"], self.accounts[2].id)
        self.assertIsNone(task["assigneeUserId"])
        self.assertEqual(task["assigneeMemberId"], member["id"])
        path = f"/api/follow-ups/{task['id']}"
        self.assertEqual(self.client.get(path, headers=headers).status_code, 200)
        self.assertEqual(self.client.get(path, headers=self.headers[3]).status_code, 404)
        self.assertEqual(self.client.get(path).status_code, 200)
        self.assertEqual(self.client.get("/api/follow-ups", params={"assignedTo": "Guru"}, headers=headers).json()[0]["id"], task["id"])
        self.assertEqual(self.client.get("/api/workspace/metrics", params={"assignedTo": "Guru"}, headers=headers).json()["followUps"]["All"], 1)
        report = self.client.get("/api/reports/follow-ups", headers=headers).json()
        self.assertEqual(report["rows"][0]["assignedTo"], "Guru")
        updated = self.client.put(f"/api/team-members/{member['id']}", json={"name": "Guru updated", "divisions": ["MMC"], "isActive": False, "expectedVersion": 1})
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(self.create_action(lead, headers, assigneeMemberId=member["id"]).status_code, 422)
        self.assertEqual(self.client.get(path, headers=headers).json()["assignedTo"], "Guru")
        corrected = self.client.put(path, headers=headers, json={"expectedVersion": 1, "notes": "Still tracked", "assigneeMemberId": member["id"]})
        self.assertEqual(corrected.status_code, 200, corrected.text)
        self.assertEqual(self.client.put(f"/api/team-members/{member['id']}", json={"name": "Stale", "divisions": ["MMC"], "expectedVersion": 1}).status_code, 409)

    def test_link_existing_login_preserves_assignments_and_respects_division_scope(self):
        self.accounts[3].lead_division_access = {"MMC": False}
        self.db.commit()
        lead = self.lead()
        member = self.member()
        created = self.create_action(lead, assigneeMemberId=member["id"])
        self.assertEqual(created.status_code, 201, created.text)
        task = created.json()
        path = f"/api/follow-ups/{task['id']}"
        self.assertEqual(self.client.get(path, headers=self.headers[3]).status_code, 404)
        result = self.client.put(f"/api/team-members/{member['id']}", json={"name": "Guru", "divisions": ["MMC"], "linkedUserId": self.accounts[3].id, "expectedVersion": 1})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(self.client.get(path, headers=self.headers[3]).status_code, 200)
        self.assertEqual(self.db.get(FollowUp, task["id"]).assignee_member_id, member["id"])
        self.assertIsNone(self.db.get(FollowUp, task["id"]).assignee_user_id)
        rows = self.client.get("/api/follow-ups", params={"assigneeUserId": self.accounts[3].id}).json()
        self.assertEqual([row["id"] for row in rows], [task["id"]])
        self.accounts[3].lead_division_access = {"ENGEN": False}
        self.db.commit()
        self.assertEqual(self.client.get(path, headers=self.headers[3]).status_code, 404)

    def test_delegation_cannot_bypass_divisions_revocation_or_edit_permissions(self):
        lead = self.lead()
        other = self.member("Other division", divisions=["ENGEN"])
        headers = self.grant(["member:" + other["id"]])
        self.assertEqual(self.create_action(lead, headers, assigneeMemberId=other["id"]).status_code, 422)
        self.accounts[3].lead_division_access = {"MMC": False}
        self.db.commit()
        headers = self.grant([self.accounts[3].id], version=2)
        result = self.create_action(lead, headers, assigneeUserId=self.accounts[3].id)
        self.assertEqual(result.status_code, 201, result.text)
        task = result.json()
        self.assertEqual(self.client.put(f"/api/follow-ups/{task['id']}", headers=headers, json={"expectedVersion": 1, "assigneeMemberId": None}).status_code, 403)
        self.assertEqual(self.db.get(FollowUp, task["id"]).assignee_user_id, self.accounts[3].id)
        revoked = self.grant([], version=3)
        self.assertEqual(self.client.get("/api/auth/me", headers=headers).status_code, 401)
        self.assertEqual(self.create_action(lead, revoked, assigneeUserId=self.accounts[3].id).status_code, 403)
        self.assertEqual(self.client.get(f"/api/follow-ups/{task['id']}", headers=revoked).status_code, 200)
        invalid = self.client.put(f"/api/users/{self.accounts[2].id}", json={"expectedVersion": 4, "actionAssignees": ["member:missing"]})
        self.assertEqual(invalid.status_code, 422)

    def test_legacy_assignment_is_not_reinterpreted_as_a_name_only_member(self):
        lead = self.lead()
        self.assign("leads", lead)
        legacy = self.create_action(lead).json()
        self.member(self.accounts[2].name)
        row = self.client.get(f"/api/follow-ups/{legacy['id']}", headers=self.headers[2])
        self.assertEqual(row.status_code, 200, row.text)
        self.assertIsNone(row.json()["assigneeMemberId"])
        self.assertIsNone(row.json()["assigneeUserId"])
        self.assertEqual(row.json()["assignedTo"], self.accounts[2].name)
