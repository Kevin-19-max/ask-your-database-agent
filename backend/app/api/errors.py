from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.database.logging import correlation_id
from app.history.codec import HistoryCodecError
from app.repositories.workspaces import WorkspaceNotConfigured
from app.services.authorization import WorkspaceAccessDenied
from app.services.workspace_v1 import AccessRequestConflict, ResourceNotFound


class NotAuthenticated(Exception):
    code = "not_authenticated"

    def __init__(self) -> None:
        super().__init__("No identity was established for this request.")


class HistoryStorageNotConfigured(Exception):
    code = "history_storage_not_configured"

    def __init__(self) -> None:
        super().__init__("Query history storage is not available in this environment.")


STATUS = {
    NotAuthenticated: 401,
    WorkspaceAccessDenied: 403,
    ResourceNotFound: 404,
    AccessRequestConflict: 409,
    WorkspaceNotConfigured: 503,
    HistoryStorageNotConfigured: 503,
    HistoryCodecError: 500,
}


def envelope(status: int, code: str, message: str, field_errors=None) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={
            "error": {
                "code": code,
                "message": message,
                "correlation_id": str(correlation_id.get()),
                "field_errors": field_errors or [],
            }
        },
    )


def install_error_handlers(application: FastAPI) -> None:
    for exception_type, status in STATUS.items():

        def handler(request: Request, error: Exception, status: int = status) -> JSONResponse:
            return envelope(status, error.code, str(error))

        application.add_exception_handler(exception_type, handler)

    @application.exception_handler(RequestValidationError)
    def validation_handler(request: Request, error: RequestValidationError) -> JSONResponse:
        fields = [
            {"field": ".".join(str(part) for part in item["loc"][1:]), "message": item["msg"]}
            for item in error.errors()
        ]
        return envelope(422, "validation_failed", "The request is not valid.", fields)
