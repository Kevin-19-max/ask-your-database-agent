"""Create a small local SQLite target database for development: python -m app.targets.sample.

The file is written to AYDA_TARGET_SQLITE_ROOT (default data/targets). This is sample business
data for a target database, not the application database, and it is never created on startup.
"""

import argparse
import sqlite3
import sys

from app.targets.factory import TargetDatabaseSettings
from app.targets.sqlite import DATABASE_NAME

SAMPLE_SCHEMA = """
CREATE TABLE customers (
    customer_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    country TEXT NOT NULL
);
CREATE TABLE products (
    product_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    unit_price NUMERIC NOT NULL CHECK (unit_price >= 0),
    units_in_stock INTEGER NOT NULL CHECK (units_in_stock >= 0)
);
CREATE TABLE orders (
    order_id INTEGER PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers (customer_id),
    ordered_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('placed', 'shipped', 'cancelled'))
);
CREATE TABLE order_items (
    order_id INTEGER NOT NULL REFERENCES orders (order_id),
    product_id INTEGER NOT NULL REFERENCES products (product_id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (order_id, product_id)
);
INSERT INTO customers VALUES
    (1, 'Alfreds Futterkiste', 'Germany'), (2, 'Bon app''', 'France'),
    (3, 'Rattlesnake Canyon Grocery', 'USA');
INSERT INTO products VALUES
    (1, 'Chai', 'Beverages', 18.00, 39), (2, 'Ipoh Coffee', 'Beverages', 46.00, 4),
    (3, 'Tofu', 'Produce', 23.25, 35), (4, 'Gorgonzola Telino', 'Dairy', 12.50, 0);
INSERT INTO orders VALUES
    (1, 1, '2026-11-03T10:15:00Z', 'shipped'), (2, 2, '2026-11-19T08:40:00Z', 'placed'),
    (3, 3, '2026-12-01T16:05:00Z', 'cancelled');
INSERT INTO order_items VALUES (1, 1, 10), (1, 3, 2), (2, 2, 5), (3, 4, 1);
"""


def create_sample(name: str = "sample.db") -> None:
    settings = TargetDatabaseSettings()
    if not DATABASE_NAME.fullmatch(name):
        raise ValueError("Invalid target database name")
    root = settings.sqlite_root.expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)
    path = root / name
    if path.exists():
        raise FileExistsError("Target database already exists; it was not modified")
    connection = sqlite3.connect(f"{path.as_uri()}?mode=rwc", uri=True, isolation_level=None)
    try:
        connection.execute("PRAGMA foreign_keys = ON")
        connection.executescript(f"BEGIN;{SAMPLE_SCHEMA}COMMIT;")
    finally:
        connection.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.targets.sample")
    parser.add_argument("--name", default="sample.db")
    arguments = parser.parse_args(argv)
    try:
        create_sample(arguments.name)
    except (ValueError, FileExistsError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(f"Created target database '{arguments.name}' in the configured target root.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
