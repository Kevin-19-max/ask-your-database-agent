/**
 * Minimal SQL tokenizer for display highlighting only. It never infers
 * semantics, safety or permissions — those come from the service contract.
 */

export type SqlTokenKind =
  | "keyword"
  | "identifier"
  | "string"
  | "number"
  | "comment"
  | "operator"
  | "punctuation"
  | "whitespace";

export interface SqlToken {
  readonly kind: SqlTokenKind;
  readonly text: string;
}

const KEYWORDS = new Set([
  "select", "from", "where", "insert", "into", "values", "update", "set",
  "delete", "join", "left", "right", "inner", "outer", "full", "cross", "on",
  "group", "by", "order", "having", "limit", "offset", "as", "and", "or",
  "not", "null", "in", "is", "between", "like", "ilike", "case", "when",
  "then", "else", "end", "with", "union", "all", "distinct", "exists",
  "returning", "asc", "desc", "count", "sum", "avg", "min", "max", "true",
  "false",
]);

export function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;
  const push = (kind: SqlTokenKind, text: string) => {
    if (text) tokens.push({ kind, text });
  };

  while (i < sql.length) {
    const c = sql[i];
    // Whitespace
    if (/\s/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /\s/.test(sql[j])) j++;
      push("whitespace", sql.slice(i, j));
      i = j;
      continue;
    }
    // Line comment
    if (c === "-" && sql[i + 1] === "-") {
      let j = i + 2;
      while (j < sql.length && sql[j] !== "\n") j++;
      push("comment", sql.slice(i, j));
      i = j;
      continue;
    }
    // Block comment
    if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      const j = end === -1 ? sql.length : end + 2;
      push("comment", sql.slice(i, j));
      i = j;
      continue;
    }
    // String literal (handles doubled quotes)
    if (c === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") { j++; break; }
        else j++;
      }
      push("string", sql.slice(i, j));
      i = j;
      continue;
    }
    // Quoted identifier
    if (c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === '"' && sql[j + 1] === '"') j += 2;
        else if (sql[j] === '"') { j++; break; }
        else j++;
      }
      push("identifier", sql.slice(i, j));
      i = j;
      continue;
    }
    // Number
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /[0-9._eE+-]/.test(sql[j])) {
        // stop +/- that is not part of exponent
        if ((sql[j] === "+" || sql[j] === "-") && !/[eE]/.test(sql[j - 1])) break;
        j++;
      }
      push("number", sql.slice(i, j));
      i = j;
      continue;
    }
    // Word
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /[A-Za-z0-9_$]/.test(sql[j])) j++;
      const word = sql.slice(i, j);
      push(KEYWORDS.has(word.toLowerCase()) ? "keyword" : "identifier", word);
      i = j;
      continue;
    }
    // Operator or punctuation
    if (/[=<>!+\-*/%|&~^]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /[=<>!+\-*/%|&~^]/.test(sql[j])) j++;
      push("operator", sql.slice(i, j));
      i = j;
      continue;
    }
    push("punctuation", c);
    i++;
  }
  return tokens;
}
