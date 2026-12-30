import type {
  CellValue,
  QueryResult,
  ResultColumn,
  SqlOperation,
  TraceStage,
} from "../../types/domain";
import { NULL, EMPTY, bool, col, num, ts, txt } from "./fixtures";

/**
 * Deterministic demo scenarios. A question is matched against the patterns
 * below; anything unrecognised resolves to NOT GENERATED with an honest
 * message — the mock never invents plausible-looking data for arbitrary
 * questions.
 */

export type ScenarioPlan =
  | { readonly kind: "read"; readonly sql: string; readonly result: QueryResult }
  | {
      readonly kind: "fail";
      readonly status: "blocked" | "failed" | "timed_out";
      readonly message: string;
      readonly stage: TraceStage;
      readonly sql?: string;
      readonly operation?: SqlOperation;
    }
  | { readonly kind: "not_generated"; readonly message: string }
  | {
      readonly kind: "write";
      readonly operation: Exclude<SqlOperation, "SELECT">;
      readonly sql: string;
      readonly targetTable: string;
      readonly affectedCount: number;
      readonly sampleColumns: readonly ResultColumn[];
      readonly sampleRows: ReadonlyArray<readonly CellValue[]>;
      readonly warnings: readonly string[];
      readonly isBulk: boolean;
      readonly ttlMs: number;
      readonly confirmOutcome: "succeeded" | "count_mismatch" | "outcome_unknown";
    };

export interface Scenario {
  readonly id: string;
  /** Canonical example phrasing shown on Desk. */
  readonly example: string;
  readonly intent: string;
  readonly patterns: readonly RegExp[];
  readonly plan: ScenarioPlan;
}

const rows = <T extends readonly CellValue[]>(r: T): readonly CellValue[] => r;

const revenueResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("month", "date"),
    col("order_count", "integer"),
    col("revenue", "numeric(12,2)"),
  ],
  rows: [
    rows([txt("2026-01-01"), num(94), num("61204.30")]),
    rows([txt("2026-02-01"), num(87), num("55918.75")]),
    rows([txt("2026-03-01"), num(103), num("72551.10")]),
    rows([txt("2026-04-01"), num(98), num("68122.45")]),
    rows([txt("2026-05-01"), num(112), num("81340.00")]),
    rows([txt("2026-06-01"), num(105), num("74916.20")]),
    rows([txt("2026-07-01"), num(121), num("93280.55")]),
    rows([txt("2026-08-01"), num(117), num("88412.90")]),
    rows([txt("2026-09-01"), num(109), num("79005.35")]),
    rows([txt("2026-10-01"), num(126), num("97418.60")]),
    rows([txt("2026-11-01"), num(133), num("102664.15")]),
    rows([txt("2026-12-01"), num(118), num("90247.80")]),
  ],
  rowCount: 12,
  truncated: false,
  durationMs: 214,
};

const topCustomersResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("customer_id", "character(5)"),
    col("company_name", "character varying(40)"),
    col("country", "character varying(15)"),
    col("orders", "integer"),
    col("total_revenue", "numeric(12,2)"),
  ],
  rows: [
    rows([txt("QUICK"), txt("QUICK-Stop"), txt("Germany"), num(28), num("117483.39")]),
    rows([txt("ERNSH"), txt("Ernst Handel"), txt("Austria"), num(30), num("113236.68")]),
    rows([txt("SAVEA"), txt("Save-a-lot Markets"), txt("USA"), num(31), num("115673.39")]),
    rows([txt("HUNGO"), txt("Hungry Owl All-Night Grocers"), txt("Ireland"), num(19), num("57317.39")]),
    rows([txt("RATTC"), txt("Rattlesnake Canyon Grocery"), txt("USA"), num(18), num("52245.90")]),
    rows([txt("FOLKO"), txt("Folk och fä HB"), txt("Sweden"), num(19), num("52085.55")]),
    rows([txt("MEREP"), txt("Mère Paillarde"), txt("Canada"), num(13), num("50039.23")]),
    rows([txt("KOENE"), txt("Königlich Essen"), txt("Germany"), num(14), num("49745.35")]),
    rows([txt("SIMOB"), txt("Simons bistro"), txt("Denmark"), num(17), num("45561.53")]),
    rows([txt("FRANK"), txt("Frankenversand"), txt("Germany"), num(15), num("43586.60")]),
  ],
  rowCount: 10,
  truncated: false,
  durationMs: 188,
};

const lowInventoryResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("product_id", "integer"),
    col("product_name", "character varying(40)"),
    col("category_name", "character varying(15)"),
    col("units_in_stock", "smallint"),
    col("reorder_level", "smallint"),
    col("units_on_order", "smallint"),
  ],
  rows: [
    rows([num(21), txt("Sir Rodney's Scones"), txt("Confections"), num(3), num(5), num(40)]),
    rows([num(30), txt("Nord-Ost Matjeshering"), txt("Seafood"), num(10), num(15), num(0)]),
    rows([num(31), txt("Gorgonzola Telino"), txt("Dairy Products"), num(0), num(20), num(70)]),
    rows([num(32), txt("Mascarpone Fabioli"), txt("Dairy Products"), num(9), num(25), num(0)]),
    rows([num(37), txt("Gravad lax"), txt("Seafood"), num(11), num(25), num(50)]),
    rows([num(43), txt("Ipoh Coffee"), txt("Beverages"), num(17), num(25), num(0)]),
    rows([num(45), txt("Rogede sild"), txt("Seafood"), num(5), num(15), num(70)]),
    rows([num(68), txt("Scottish Longbreads"), txt("Confections"), num(6), num(15), num(0)]),
  ],
  rowCount: 8,
  truncated: false,
  durationMs: 142,
};

const cancelledResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("cancelled_orders", "bigint"),
    col("cancellation_rate", "numeric(5,2)"),
  ],
  rows: [rows([num(14), num("2.86")])],
  rowCount: 1,
  truncated: false,
  durationMs: 96,
};

const categoriesResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("category_name", "character varying(15)"),
    col("units_sold", "integer"),
    col("revenue", "numeric(12,2)"),
  ],
  rows: [
    rows([txt("Beverages"), num(9532), num("267868.20")]),
    rows([txt("Dairy Products"), num(9149), num("234507.30")]),
    rows([txt("Confections"), num(7906), num("177099.10")]),
    rows([txt("Meat/Poultry"), num(5997), num("163754.80")]),
    rows([txt("Seafood"), num(5395), num("141261.70")]),
    rows([txt("Condiments"), num(5293), num("106047.05")]),
    rows([txt("Produce"), num(4990), num("99984.60")]),
    rows([txt("Grains/Cereals"), num(4588), num("95744.55")]),
  ],
  rowCount: 8,
  truncated: false,
  durationMs: 173,
};

const wideResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("order_id", "integer"), col("customer_id", "character(5)"),
    col("employee_id", "integer"), col("order_date", "date"),
    col("required_date", "date"), col("shipped_date", "date"),
    col("ship_via", "integer"), col("freight", "numeric(8,2)"),
    col("ship_name", "character varying(40)"), col("ship_city", "character varying(15)"),
    col("ship_region", "character varying(15)"), col("ship_country", "character varying(15)"),
  ],
  rows: [
    rows([num(11077), txt("RATTC"), num(2), ts("2026-12-04 00:00:00"), ts("2027-01-01 00:00:00"), NULL, num(2), num("8.53"), txt("Rattlesnake Canyon Grocery"), txt("Albuquerque"), txt("NM"), txt("USA")]),
    rows([num(11076), txt("BONAP"), num(4), ts("2026-12-03 00:00:00"), ts("2026-12-31 00:00:00"), NULL, num(2), num("38.28"), txt("Bon app'"), txt("Marseille"), NULL, txt("France")]),
    rows([num(11075), txt("RICSU"), num(8), ts("2026-12-03 00:00:00"), ts("2026-12-31 00:00:00"), NULL, num(2), num("6.19"), txt("Richter Supermarkt"), txt("Genève"), NULL, txt("Switzerland")]),
    rows([num(11074), txt("SIMOB"), num(7), ts("2026-12-02 00:00:00"), ts("2026-12-30 00:00:00"), NULL, num(2), num("18.44"), txt("Simons bistro"), txt("København"), NULL, txt("Denmark")]),
    rows([num(11073), txt("PERIC"), num(2), ts("2026-12-02 00:00:00"), ts("2026-12-30 00:00:00"), NULL, num(2), num("24.91"), txt("Pericles Comidas clásicas"), txt("México D.F."), NULL, txt("Mexico")]),
    rows([num(11072), txt("SAVEA"), num(4), ts("2026-12-01 00:00:00"), ts("2026-12-29 00:00:00"), NULL, num(2), num("53.05"), txt("Save-a-lot Markets"), txt("Boise"), txt("ID"), txt("USA")]),
  ],
  rowCount: 6,
  truncated: false,
  durationMs: 161,
};

const longTextResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("product_name", "character varying(40)"),
    col("description", "text"),
    col("notes", "text"),
  ],
  rows: [
    rows([
      txt("Chef Anton's Gumbo Mix"),
      txt("A traditional Louisiana-style blend combining okra, filé powder, smoked paprika and a proprietary roux base. Prepared in small batches in New Orleans and shipped vacuum-sealed to preserve the aroma of the toasted flour. Cooking instructions: simmer for no less than forty minutes over low heat, stirring regularly to prevent the roux from catching on the bottom of the pan."),
      txt("Originally supplied by New Orleans Cajun Delights; reformulated in 2024 to reduce sodium while preserving flavour profile."),
    ]),
    rows([
      txt("Grandma's Boysenberry Spread"),
      txt("Slow-cooked boysenberries folded with cane sugar and a hint of lemon zest, following a recipe handed down through three generations of the Boysen family. Each jar is filled by hand and inspected for consistency before sealing."),
      EMPTY,
    ]),
    rows([
      txt("Nord-Ost Matjeshering"),
      txt("Young herring fillets, lightly salted and matured according to a North German method that dates to the nineteenth century. Kept refrigerated throughout the cold chain. Once opened, consume within five days."),
      NULL,
    ]),
  ],
  rowCount: 3,
  truncated: false,
  durationMs: 118,
};

const bigNumbersResult: QueryResult = {
  statement: "SELECT",
  columns: [
    col("metric", "character varying(30)"),
    col("exact_value", "numeric(30,10)"),
    col("big_counter", "bigint"),
  ],
  rows: [
    rows([txt("Lifetime shipment events"), num("18446744073709551615.0000000000"), num("9223372036854775807")]),
    rows([txt("Telemetry checksum seed"), num("12345678901234567890.1234567890"), num("9007199254740993")]),
    rows([txt("Replication lag (µs)"), num("0.0000000001"), num("42")]),
  ],
  rowCount: 3,
  truncated: false,
  durationMs: 104,
};

function manyRowsResult(): QueryResult {
  const r: Array<readonly CellValue[]> = [];
  for (let i = 1; i <= 200; i++) {
    r.push(rows([
      num(10800 + i),
      txt(`CUST${(i % 91).toString().padStart(3, "0")}`),
      ts(`2026-${((i % 12) + 1).toString().padStart(2, "0")}-${((i % 27) + 1).toString().padStart(2, "0")} 00:00:00`),
      num(((i * 137) % 4900 + 50) / 100),
      bool(i % 5 === 0),
    ]));
  }
  return {
    statement: "SELECT",
    columns: [
      col("order_id", "integer"), col("customer_id", "character(5)"),
      col("order_date", "date"), col("freight", "numeric(8,2)"),
      col("expedited", "boolean"),
    ],
    rows: r,
    rowCount: 200,
    truncated: false,
    durationMs: 402,
  };
}

const emptyResult: QueryResult = {
  statement: "SELECT",
  columns: [col("order_id", "integer"), col("order_date", "date"), col("customer_id", "character(5)")],
  rows: [],
  rowCount: 0,
  truncated: false,
  durationMs: 88,
};

const sampleCols = [col("order_id", "integer"), col("customer_id", "character(5)"), col("order_date", "date"), col("freight", "numeric(8,2)")];

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "monthly_revenue",
    example: "What was our monthly revenue this year?",
    intent: "Revenue",
    patterns: [/monthly revenue/i, /revenue (this|per|by) (year|month)/i, /revenue each month/i],
    plan: {
      kind: "read",
      sql: "SELECT date_trunc('month', o.order_date)::date AS month,\n       count(DISTINCT o.order_id) AS order_count,\n       sum(od.unit_price * od.quantity * (1 - od.discount))::numeric(12,2) AS revenue\nFROM orders o\nJOIN order_details od ON od.order_id = o.order_id\nWHERE o.order_date >= date '2026-01-01'\n  AND o.order_date < date '2027-01-01'\nGROUP BY 1\nORDER BY 1;",
      result: revenueResult,
    },
  },
  {
    id: "top_customers",
    example: "Show me the top 10 customers by revenue.",
    intent: "Customers",
    patterns: [/top\s*\d*\s*customers?/i, /best customers?/i, /customers? by revenue/i],
    plan: {
      kind: "read",
      sql: "SELECT c.customer_id,\n       c.company_name,\n       c.country,\n       count(DISTINCT o.order_id) AS orders,\n       sum(od.unit_price * od.quantity * (1 - od.discount))::numeric(12,2) AS total_revenue\nFROM customers c\nJOIN orders o ON o.customer_id = c.customer_id\nJOIN order_details od ON od.order_id = o.order_id\nGROUP BY c.customer_id, c.company_name, c.country\nORDER BY total_revenue DESC\nLIMIT 10;",
      result: topCustomersResult,
    },
  },
  {
    id: "low_inventory",
    example: "Which products have low inventory?",
    intent: "Inventory",
    patterns: [/low (inventory|stock)/i, /\binventory\b/i, /out of stock/i],
    plan: {
      kind: "read",
      sql: "SELECT p.product_id,\n       p.product_name,\n       c.category_name,\n       p.units_in_stock,\n       p.reorder_level,\n       p.units_on_order\nFROM products p\nJOIN categories c ON c.category_id = p.category_id\nWHERE p.discontinued = 0\n  AND p.units_in_stock < p.reorder_level\nORDER BY p.product_id;",
      result: lowInventoryResult,
    },
  },
  {
    id: "cancelled_orders",
    example: "How many orders were cancelled last month?",
    intent: "Orders",
    patterns: [/cancelled orders?/i, /orders? (were )?cancelled/i, /cancellation/i],
    plan: {
      kind: "read",
      sql: "SELECT count(*) FILTER (WHERE o.status = 'cancelled') AS cancelled_orders,\n       round(100.0 * count(*) FILTER (WHERE o.status = 'cancelled') / count(*), 2) AS cancellation_rate\nFROM orders o\nWHERE o.order_date >= date '2026-11-01'\n  AND o.order_date < date '2026-12-01';",
      result: cancelledResult,
    },
  },
  {
    id: "top_categories",
    example: "Show me the highest-selling product categories.",
    intent: "Products",
    patterns: [/categor/i, /highest.?selling/i, /best.?selling/i],
    plan: {
      kind: "read",
      sql: "SELECT c.category_name,\n       sum(od.quantity) AS units_sold,\n       sum(od.unit_price * od.quantity * (1 - od.discount))::numeric(12,2) AS revenue\nFROM categories c\nJOIN products p ON p.category_id = c.category_id\nJOIN order_details od ON od.product_id = p.product_id\nGROUP BY c.category_name\nORDER BY revenue DESC;",
      result: categoriesResult,
    },
  },
  {
    id: "wide_result",
    example: "List recent orders with all shipping details.",
    intent: "Orders",
    patterns: [/shipping details/i, /all shipping/i, /shipment details/i],
    plan: {
      kind: "read",
      sql: "SELECT order_id, customer_id, employee_id, order_date,\n       required_date, shipped_date, ship_via, freight,\n       ship_name, ship_city, ship_region, ship_country\nFROM orders\nORDER BY order_date DESC, order_id DESC\nLIMIT 6;",
      result: wideResult,
    },
  },
  {
    id: "long_text",
    example: "Show product descriptions for our specialty items.",
    intent: "Products",
    patterns: [/descriptions?/i, /specialty items?/i, /product notes?/i],
    plan: {
      kind: "read",
      sql: "SELECT product_name, description, notes\nFROM product_catalog\nWHERE is_specialty\nORDER BY product_name;",
      result: longTextResult,
    },
  },
  {
    id: "big_numbers",
    example: "Show the system telemetry counters.",
    intent: "System",
    patterns: [/telemetry counters?/i, /system counters?/i, /checksum/i],
    plan: {
      kind: "read",
      sql: "SELECT metric, exact_value, big_counter\nFROM system_counters\nORDER BY metric;",
      result: bigNumbersResult,
    },
  },
  {
    id: "many_rows",
    example: "List all orders placed in the last year.",
    intent: "Orders",
    patterns: [/all orders/i, /every order/i, /orders placed/i, /last year/i],
    plan: {
      kind: "read",
      sql: "SELECT order_id, customer_id, order_date, freight, expedited\nFROM orders\nWHERE order_date >= date '2026-01-01'\nORDER BY order_id;",
      result: manyRowsResult(),
    },
  },
  {
    id: "empty_result",
    example: "Show orders shipped to Antarctica.",
    intent: "Orders",
    patterns: [/antarctica/i, /shipped to the moon/i],
    plan: {
      kind: "read",
      sql: "SELECT order_id, order_date, customer_id\nFROM orders\nWHERE ship_country = 'Antarctica'\nORDER BY order_date;",
      result: emptyResult,
    },
  },
  {
    id: "validation_failure",
    example: "Run a custom administrative script on the database.",
    intent: "Edge cases",
    patterns: [/administrative script/i, /custom (sql|script)/i, /drop table/i, /alter table/i, /run this sql/i],
    plan: {
      kind: "fail",
      status: "blocked",
      stage: "checked",
      message:
        "The generated statement is outside what this application is allowed to run, so nothing was executed.",
      sql: "-- generated candidate rejected by the validator\nDO $$\nBEGIN\n  PERFORM pg_advisory_lock(42);\nEND $$;",
      operation: "SELECT",
    },
  },
  {
    id: "execution_failure",
    example: "Calculate revenue using the archive replica.",
    intent: "Edge cases",
    patterns: [/archive replica/i, /replica/i],
    plan: {
      kind: "fail",
      status: "failed",
      stage: "ran",
      message:
        "The database reported an error while running the statement. No changes were made.",
      sql: "SELECT date_trunc('month', o.order_date) AS month,\n       sum(od.unit_price * od.quantity) AS revenue\nFROM archive.orders o\nJOIN archive.order_details od ON od.order_id = o.order_id\nGROUP BY 1\nORDER BY 1;",
      operation: "SELECT",
    },
  },
  {
    id: "timed_out",
    example: "Build a complete cross-product sales report.",
    intent: "Edge cases",
    patterns: [/cross.?product sales report/i, /complete.*report/i, /slow report/i],
    plan: {
      kind: "fail",
      status: "timed_out",
      stage: "ran",
      message:
        "The statement exceeded the execution time limit and was cancelled. The database was left unchanged.",
      sql: "SELECT p.product_name, s.company_name, sum(od.quantity) AS units\nFROM products p\nCROSS JOIN suppliers s\nLEFT JOIN order_details od ON od.product_id = p.product_id\nGROUP BY p.product_name, s.company_name\nORDER BY units DESC;",
      operation: "SELECT",
    },
  },
  {
    id: "owner_delete",
    example: "Delete the customer with ID RATTC who has closed their account.",
    intent: "Data changes",
    patterns: [/delete (the )?customer/i, /remove (the )?customer/i, /customer.*closed/i],
    plan: {
      kind: "write",
      operation: "DELETE",
      sql: "DELETE FROM customers\nWHERE customer_id = 'RATTC';",
      targetTable: "customers",
      affectedCount: 1,
      sampleColumns: [col("customer_id", "character(5)"), col("company_name", "character varying(40)"), col("country", "character varying(15)")],
      sampleRows: [rows([txt("RATTC"), txt("Rattlesnake Canyon Grocery"), txt("USA")])],
      warnings: ["Foreign-key constraints on orders may prevent this delete."],
      isBulk: false,
      ttlMs: 5 * 60 * 1000,
      confirmOutcome: "succeeded",
    },
  },
  {
    id: "owner_insert",
    example: "Add a new supplier called Cascade Roasters in Portland, USA.",
    intent: "Data changes",
    patterns: [/add a new supplier/i, /insert.*supplier/i, /new supplier/i],
    plan: {
      kind: "write",
      operation: "INSERT",
      sql: "INSERT INTO suppliers (supplier_id, company_name, city, country)\nVALUES (30, 'Cascade Roasters', 'Portland', 'USA');",
      targetTable: "suppliers",
      affectedCount: 1,
      sampleColumns: [col("supplier_id", "integer"), col("company_name", "character varying(40)"), col("city", "character varying(15)"), col("country", "character varying(15)")],
      sampleRows: [rows([num(30), txt("Cascade Roasters"), txt("Portland"), txt("USA")])],
      warnings: [],
      isBulk: false,
      ttlMs: 5 * 60 * 1000,
      confirmOutcome: "succeeded",
    },
  },
  {
    id: "owner_update",
    example: "Increase the reorder level of Ipoh Coffee to 30.",
    intent: "Data changes",
    patterns: [/reorder level/i, /increase.*ipoh/i, /update.*reorder/i, /raise prices?/i, /increase (the )?prices?/i],
    plan: {
      kind: "write",
      operation: "UPDATE",
      sql: "UPDATE products\nSET reorder_level = 30\nWHERE product_name = 'Ipoh Coffee';",
      targetTable: "products",
      affectedCount: 1,
      sampleColumns: [col("product_id", "integer"), col("product_name", "character varying(40)"), col("reorder_level", "smallint")],
      sampleRows: [rows([num(43), txt("Ipoh Coffee"), num(25)])],
      warnings: [],
      isBulk: false,
      ttlMs: 5 * 60 * 1000,
      confirmOutcome: "succeeded",
    },
  },
  {
    id: "bulk_delete",
    example: "Delete every row in the audit staging table.",
    intent: "Data changes",
    patterns: [/delete every/i, /delete all/i, /remove all rows/i, /wipe/i, /staging table/i],
    plan: {
      kind: "write",
      operation: "DELETE",
      sql: "DELETE FROM audit_staging;",
      targetTable: "audit_staging",
      affectedCount: 4813,
      sampleColumns: [col("id", "bigint"), col("event", "text"), col("created_at", "timestamp")],
      sampleRows: [
        rows([num(1), txt("import_started"), ts("2026-12-20 08:00:14")]),
        rows([num(2), txt("row_validated"), ts("2026-12-20 08:00:15")]),
        rows([num(3), txt("row_validated"), ts("2026-12-20 08:00:15")]),
        rows([num(4), txt("import_finished"), ts("2026-12-20 08:00:16")]),
      ],
      warnings: [
        "This statement has no WHERE condition and affects every row in the table.",
        "A trigger writes each deletion to the audit log; the count does not include those rows.",
      ],
      isBulk: true,
      ttlMs: 5 * 60 * 1000,
      confirmOutcome: "succeeded",
    },
  },
  {
    id: "expiring_confirmation",
    example: "Update the freight surcharge using the short-lived preview.",
    intent: "Edge cases",
    patterns: [/short-lived preview/i, /freight surcharge/i],
    plan: {
      kind: "write",
      operation: "UPDATE",
      sql: "UPDATE orders\nSET freight = freight * 1.04\nWHERE shipped_date IS NULL;",
      targetTable: "orders",
      affectedCount: 17,
      sampleColumns: sampleCols,
      sampleRows: [
        rows([num(11074), txt("SIMOB"), ts("2026-12-02 00:00:00"), num("18.44")]),
        rows([num(11075), txt("RICSU"), ts("2026-12-03 00:00:00"), num("6.19")]),
        rows([num(11076), txt("BONAP"), ts("2026-12-03 00:00:00"), num("38.28")]),
      ],
      warnings: ["This preview uses a short demonstration expiry."],
      isBulk: false,
      ttlMs: 12_000,
      confirmOutcome: "succeeded",
    },
  },
  {
    id: "count_mismatch",
    example: "Delete the draft invoices created yesterday.",
    intent: "Edge cases",
    patterns: [/draft invoices?/i],
    plan: {
      kind: "write",
      operation: "DELETE",
      sql: "DELETE FROM invoices\nWHERE status = 'draft'\n  AND created_at >= date '2026-12-28';",
      targetTable: "invoices",
      affectedCount: 6,
      sampleColumns: [col("invoice_id", "integer"), col("status", "character varying(10)"), col("created_at", "timestamp")],
      sampleRows: [
        rows([num(2081), txt("draft"), ts("2026-12-28 11:02:41")]),
        rows([num(2082), txt("draft"), ts("2026-12-28 11:07:03")]),
        rows([num(2083), txt("draft"), ts("2026-12-28 12:19:55")]),
      ],
      warnings: [],
      isBulk: false,
      ttlMs: 5 * 60 * 1000,
      confirmOutcome: "count_mismatch",
    },
  },
  {
    id: "outcome_unknown",
    example: "Archive last quarter's telemetry into the warehouse table.",
    intent: "Edge cases",
    patterns: [/archive.*telemetry/i, /warehouse table/i],
    plan: {
      kind: "write",
      operation: "DELETE",
      sql: "DELETE FROM telemetry_events\nWHERE recorded_at < date '2026-10-01';",
      targetTable: "telemetry_events",
      affectedCount: 902,
      sampleColumns: [col("event_id", "bigint"), col("recorded_at", "timestamp")],
      sampleRows: [
        rows([num(700120), ts("2026-09-30 23:59:01")]),
        rows([num(700121), ts("2026-09-30 23:59:44")]),
      ],
      warnings: [],
      isBulk: false,
      ttlMs: 5 * 60 * 1000,
      confirmOutcome: "outcome_unknown",
    },
  },
];

export function matchScenario(question: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.patterns.some((p) => p.test(question)));
}

/** Grouped example questions for Desk (by intent, stable order). */
export function exampleGroups(): ReadonlyArray<{
  intent: string;
  questions: readonly string[];
}> {
  const map = new Map<string, string[]>();
  for (const s of SCENARIOS) {
    if (!map.has(s.intent)) map.set(s.intent, []);
    map.get(s.intent)?.push(s.example);
  }
  return [...map.entries()].map(([intent, questions]) => ({ intent, questions }));
}
