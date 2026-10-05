"""Append-only structured facts with relational provenance, separate from workflow tables."""

from datetime import datetime
from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, declared_attr
from sqlalchemy import Column, Table
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


for name, columns in (
    ("fos_membership", ("id", "facility_id")),
    ("fos_visit", ("id", "patient_id", "facility_id")),
    ("fos_encounter", ("id", "patient_id", "facility_id")),
):
    Table(
        name,
        Base.metadata,
        *(Column(c, String(64), primary_key=c == "id") for c in columns),
        UniqueConstraint(*columns),
    )


class ChartColumns:
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    performer_id: Mapped[str] = mapped_column(String(64), nullable=False)
    performer_role: Mapped[str] = mapped_column(String(32), nullable=False)
    performer_name: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    source_detail: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    @classmethod
    def context_constraints(cls):
        return (
            CheckConstraint("version = 1"),
            UniqueConstraint("id", "patient_id", "facility_id"),
            ForeignKeyConstraint(
                ["visit_id", "patient_id", "facility_id"],
                ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
            ),
            ForeignKeyConstraint(
                ["performer_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
            ),
            CheckConstraint("performer_role IN ('nurse', 'clinician')"),
            CheckConstraint("source IN ('patient', 'caregiver', 'document', 'clinician')"),
        )


class FactColumns(ChartColumns):
    root_id: Mapped[str] = mapped_column(String(64), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    certainty: Mapped[str] = mapped_column(String(32), nullable=False)
    effective_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    amends_id: Mapped[str | None] = mapped_column(String(64))
    correction_reason: Mapped[str] = mapped_column(Text, nullable=False)
    code_system: Mapped[str | None] = mapped_column(Text)
    code: Mapped[str | None] = mapped_column(Text)
    code_version: Mapped[str | None] = mapped_column(Text)

    @declared_attr.directive
    def __table_args__(cls):
        name = cls.__tablename__
        extra = ()
        if name == "fos_condition":
            extra = (
                ForeignKeyConstraint(
                    ["encounter_id", "patient_id", "facility_id"],
                    ["fos_encounter.id", "fos_encounter.patient_id", "fos_encounter.facility_id"],
                ),
                CheckConstraint(
                    "(classification = 'problem' AND encounter_id IS NULL) OR (classification = 'encounter_diagnosis' AND encounter_id IS NOT NULL)"
                ),
            )
        return (
            cls.context_constraints()
            + (
                Index("ix_" + name + "_heads", "facility_id", "patient_id", "id"),
                UniqueConstraint("amends_id"),
                UniqueConstraint("root_id", "revision"),
                ForeignKeyConstraint(
                    ["amends_id", "patient_id", "facility_id"],
                    [name + ".id", name + ".patient_id", name + ".facility_id"],
                ),
                ForeignKeyConstraint(
                    ["root_id", "patient_id", "facility_id"],
                    [name + ".id", name + ".patient_id", name + ".facility_id"],
                ),
                CheckConstraint(
                    "(revision = 1 AND root_id = id AND amends_id IS NULL AND correction_reason = '') OR (revision > 1 AND amends_id IS NOT NULL AND length(correction_reason) > 0)"
                ),
                CheckConstraint("certainty IN ('unconfirmed', 'confirmed', 'refuted')"),
                CheckConstraint("status != 'entered_in_error' OR amends_id IS NOT NULL"),
                CheckConstraint(
                    "(code_system IS NULL AND code IS NULL AND code_version IS NULL) OR (code_system IS NOT NULL AND code IS NOT NULL AND code_version IS NOT NULL)"
                ),
                CheckConstraint(cls.status_check),
            )
            + extra
        )


class AllergyRow(FactColumns, Base):
    __tablename__ = "fos_allergy"
    status_check = "status IN ('active', 'inactive', 'resolved', 'entered_in_error')"
    reaction: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(32), nullable=False)


class MedicationRow(FactColumns, Base):
    __tablename__ = "fos_medication"
    status_check = "status IN ('taking', 'not_taking', 'stopped', 'unknown', 'entered_in_error')"
    dose: Mapped[str] = mapped_column(Text, nullable=False)
    route: Mapped[str] = mapped_column(Text, nullable=False)
    frequency: Mapped[str] = mapped_column(Text, nullable=False)


class HistoryRow(FactColumns, Base):
    __tablename__ = "fos_history"
    status_check = "status IN ('active', 'resolved', 'entered_in_error')"
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False)


class ConditionRow(FactColumns, Base):
    __tablename__ = "fos_condition"
    status_check = "status IN ('active', 'inactive', 'resolved', 'entered_in_error')"
    classification: Mapped[str] = mapped_column(String(32), nullable=False)
    encounter_id: Mapped[str | None] = mapped_column(String(64))


class ChartReviewRow(ChartColumns, Base):
    __tablename__ = "fos_chart_review"
    section: Mapped[str] = mapped_column(String(32), nullable=False)
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    facts_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    fact_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    __table_args__ = (
        *ChartColumns.context_constraints(),
        Index(
            "ix_fos_chart_review_latest",
            "facility_id",
            "patient_id",
            "visit_id",
            "section",
            "recorded_at",
        ),
        CheckConstraint("section IN ('allergy', 'medication', 'history', 'condition')"),
        CheckConstraint("decision IN ('reviewed', 'none_reported', 'unable_to_review')"),
    )


CHART_MODELS = {
    cls.__tablename__.removeprefix("fos_"): cls
    for cls in (AllergyRow, MedicationRow, HistoryRow, ConditionRow, ChartReviewRow)
}
