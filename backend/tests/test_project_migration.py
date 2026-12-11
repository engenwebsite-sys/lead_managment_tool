import tempfile
import unittest
from datetime import date
from pathlib import Path
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, func, inspect, select
from sqlalchemy.orm import Session
from app.models.user import User
from app.models.lead import Lead
from app.models.project import Project, ProjectChange


class ProjectMigrationTests(unittest.TestCase):
    def test_upgrade_preserves_old_records_and_downgrade_refuses_to_erase_projects(self):
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as temporary:
            engine = create_engine(f"sqlite:///{Path(temporary) / 'projects.db'}")
            config = Config(str(root / "alembic.ini"))
            config.set_main_option("script_location", str(root / "migrations"))
            try:
                with engine.begin() as connection:
                    config.attributes["connection"] = connection
                    command.upgrade(config, "20261209_0026")
                    with Session(bind=connection) as db:
                        user = User(id="legacy-admin", name="Existing Admin", email="legacy@fixture.test", password_hash="fixture-hash", role="Admin", is_owner=True, admin_slot=1)
                        lead = Lead(id="legacy-lead", customer="ABB", division="MMC", description="Original requirement", history=[{"message": "Original evidence"}], version=7)
                        db.add_all([user, lead]); db.flush()
                        db.expire_all()
                        lead = db.get(Lead, "legacy-lead")
                        before = {column.name: getattr(lead, column.name) for column in Lead.__table__.columns}
                        command.upgrade(config, "head")
                        db.expire_all()
                        lead = db.get(Lead, "legacy-lead")
                        self.assertEqual({column.name: getattr(lead, column.name) for column in Lead.__table__.columns}, before)
                        self.assertEqual(db.get(User, "legacy-admin").password_hash, "fixture-hash")
                        item = Project(name="Retain project", company="ABB", division="MMC", start_date=date(2026, 1, 1), created_by="legacy-admin", linked_lead_id=lead.id)
                        db.add(item); db.flush()
                        db.add(ProjectChange(project_id=item.id, message="Retain history", actor="Existing Admin", changes={"body": {"after": "Keep this"}})); db.flush()
                        with self.assertRaisesRegex(RuntimeError, "contains records"):
                            command.downgrade(config, "20261209_0026")
                        self.assertIn("projects", inspect(connection).get_table_names())
                        self.assertEqual(db.scalar(select(func.count()).select_from(Project)), 1)
                        self.assertEqual(db.scalar(select(func.count()).select_from(ProjectChange)), 1)
                        self.assertEqual(db.get(Lead, "legacy-lead").history, [{"message": "Original evidence"}])
            finally:
                engine.dispose()
