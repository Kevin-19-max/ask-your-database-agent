import argparse
import sys
from pathlib import Path

from pydantic import ValidationError

from app.core.config import ApiSettings
from app.database.errors import ApplicationDatabaseError
from app.database.session import ApplicationDatabase
from app.seed import SeedError, apply_seed, load_seed
from app.services.application_database import ApplicationDatabaseService
from app.settings import ApplicationDatabaseSettings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.seed",
        description="Seed the V1 demonstration data into an empty development database.",
    )
    parser.add_argument("--file", type=Path, default=Path("database/seeds/v1_demo.json"))
    arguments = parser.parse_args(argv)
    try:
        api = ApiSettings()
        settings = ApplicationDatabaseSettings()
    except ValidationError:
        print("Configuration is invalid.", file=sys.stderr)
        return 2
    if api.environment != "development":
        print("Seeding requires AYDA_ENVIRONMENT=development.", file=sys.stderr)
        return 2
    database = ApplicationDatabase(settings)
    try:
        ApplicationDatabaseService(database).check_readiness()
        summary = apply_seed(database, load_seed(arguments.file))
    except SeedError as error:
        print(str(error), file=sys.stderr)
        return 1
    except ApplicationDatabaseError as error:
        print(f"Application database error: {error.code}", file=sys.stderr)
        return 1
    finally:
        database.dispose()
    print(f"Seeded workspace {summary['workspace_id']} with {summary['users']} users.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
