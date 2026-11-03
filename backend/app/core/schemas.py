"""Shared Pydantic base schemas for ORM serialization."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ORMModel(BaseModel):
    """Base Pydantic schema configured to read attributes from ORM objects."""

    model_config = ConfigDict(from_attributes=True)


class TimestampedResponse(ORMModel):
    """Standard response schema with UUID identifier and UTC timestamps."""

    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
