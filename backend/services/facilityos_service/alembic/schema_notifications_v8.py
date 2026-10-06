"""Frozen notification schema."""

from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Table,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


EXISTING = {"fos_membership": ("id", "facility_id")}
for name, columns in EXISTING.items():
    Table(
        name,
        Base.metadata,
        *(Column(c, String(64), primary_key=c == "id") for c in columns),
        UniqueConstraint(*columns),
    )


class NotificationRow(Base):
    __tablename__ = "fos_notification"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    recipient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    service: Mapped[str] = mapped_column(String(64), nullable=False)
    reference_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    reference_id: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["recipient_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        # A retried timer or command never notifies the same member twice for one thing.
        UniqueConstraint("recipient_id", "category", "reference_id"),
        Index("ix_fos_notification_inbox", "facility_id", "recipient_id", "created_at", "id"),
    )
