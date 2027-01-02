"""API router for NTRIP casters: the source table (#301)."""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from mrtklib_web_ui.services.ntrip_sourcetable import (
    DEFAULT_PORT,
    Mountpoint,
    SourceTableError,
    fetch_sourcetable,
)

router = APIRouter()


class SourceTableRequest(BaseModel):
    """A caster, with the account if it asks for one. Sent in the body, so that
    the password is in no URL."""

    # A name or an IPv4 address, as in a stream path
    host: str = Field(max_length=253, pattern=r"^[A-Za-z0-9._-]+$")
    port: int = Field(default=DEFAULT_PORT, ge=1, le=65535)
    user: str = Field(default="", max_length=256)
    password: str = Field(default="", max_length=256, repr=False)


@router.post("/sourcetable")
async def read_sourcetable(body: SourceTableRequest) -> list[Mountpoint]:
    """The mountpoints of a caster, in its own order."""
    try:
        return await fetch_sourcetable(body.host, body.port, body.user, body.password)
    except SourceTableError as e:
        # Also when the caster wants a password: a 401 is the UI's own sign-in
        raise HTTPException(502, str(e)) from None
