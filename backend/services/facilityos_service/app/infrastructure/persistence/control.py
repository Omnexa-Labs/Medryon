from datetime import datetime

from shared.erasure import install_erasure_fence
from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class ControlBase(DeclarativeBase):
    pass


class ContextGrant(ControlBase):
    __tablename__ = "fos_context_grant"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    subject: Mapped[str] = mapped_column(String(64), index=True)
    authority_id: Mapped[str] = mapped_column(String(64))
    epoch: Mapped[int] = mapped_column(Integer)
    facility_id: Mapped[str] = mapped_column(String(64))
    membership_id: Mapped[str] = mapped_column(String(64))
    label: Mapped[str] = mapped_column(String(160))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    __table_args__ = (UniqueConstraint("subject", "authority_id", "membership_id"),)


class FacilityContext(ControlBase):
    __tablename__ = "fos_facility_context"
    handle_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    grant_id: Mapped[str] = mapped_column(String(64))
    subject: Mapped[str] = mapped_column(String(64))
    session_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)


class LinkAttempt(ControlBase):
    """Attempts by one account to confirm a link code, counted before the code is looked up."""

    __tablename__ = "fos_link_attempt"
    subject: Mapped[str] = mapped_column(String(64), primary_key=True)
    attempts: Mapped[int] = mapped_column(Integer)
    window_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


# Durable erasure fence of the control store (shared.erasure; fos_control_0003): an
# erased account gets no context grant or facility context here again.
erasure_fences = install_erasure_fence(ControlBase.metadata)
