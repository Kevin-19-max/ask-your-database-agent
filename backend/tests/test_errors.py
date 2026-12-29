from types import SimpleNamespace

import pytest
from sqlalchemy.exc import (
    DBAPIError,
    IntegrityError,
    OperationalError,
    PendingRollbackError,
    ProgrammingError,
    TimeoutError,
)

from app.database.errors import (
    ApplicationDatabaseConfigurationError,
    ApplicationDatabaseConflict,
    ApplicationDatabaseError,
    ApplicationDatabaseUnavailable,
    translate_database_error,
)


@pytest.mark.parametrize("error, expected_type", [
    (IntegrityError("SECRET_SQL", {}, Exception("SECRET_VALUE")), ApplicationDatabaseConflict),
    (OperationalError("SECRET_SQL", {}, Exception("SECRET_VALUE")), ApplicationDatabaseUnavailable),
    (DBAPIError("SECRET_SQL", {}, Exception("SECRET_VALUE"), connection_invalidated=True),
     ApplicationDatabaseUnavailable),
    (OperationalError("SECRET_SQL", {}, SimpleNamespace(sqlstate="28P01")),
     ApplicationDatabaseConfigurationError),
    (OperationalError("SECRET_SQL", {}, SimpleNamespace(sqlstate="3D000")),
     ApplicationDatabaseConfigurationError),
    (ProgrammingError("SECRET_SQL", {}, SimpleNamespace(sqlstate="42501")), ApplicationDatabaseError),
    (PendingRollbackError("SECRET_VALUE"), ApplicationDatabaseError),
    (TimeoutError("SECRET_VALUE"), ApplicationDatabaseUnavailable),
])
def test_error_translation_uses_safe_categories_without_rendering_driver_text(error, expected_type):
    result = translate_database_error(error)
    assert type(result) is expected_type
    assert "SECRET" not in str(result)
    assert "SECRET" not in repr(result)
    assert result.args == ("Application database operation could not be completed.",)
