#!/usr/bin/env node
/**
 * Static verification of the committed MySQL migration.
 *
 * There is no MySQL server in this build environment, so instead of pretending
 * the migration ran we check it structurally: tables, columns, identifier
 * keys, indexes, foreign keys (target table/column exist and types match) and
 * MySQL name-length limits. A real deployment must still run the external
 * procedure documented in docs/DEPLOYMENT.md.
 *
 * Usage: node scripts/verify-migration.mjs
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS_DIR = "prisma/migrations";
const MYSQL_NAME_LIMIT = 64;

const failures = [];
const checks = [];
const fail = (message) => failures.push(message);
const pass = (message) => checks.push(message);

if (!existsSync(MIGRATIONS_DIR)) {
  console.error(`No ${MIGRATIONS_DIR} directory. Run: node scripts/generate-migration.mjs`);
  process.exit(1);
}

const migrationDirs = readdirSync(MIGRATIONS_DIR).filter((name) =>
  existsSync(join(MIGRATIONS_DIR, name, "migration.sql")),
);

if (migrationDirs.length === 0) {
  console.error("No migration.sql found.");
  process.exit(1);
}

const lockFile = join(MIGRATIONS_DIR, "migration_lock.toml");
if (!existsSync(lockFile) || !/provider\s*=\s*"mysql"/.test(readFileSync(lockFile, "utf8"))) {
  fail("migration_lock.toml must declare the mysql provider.");
} else {
  pass("migration_lock.toml declares the mysql provider");
}

const sql = migrationDirs
  .sort()
  .map((name) => readFileSync(join(MIGRATIONS_DIR, name, "migration.sql"), "utf8"))
  .join("\n");

/** table → { columns: Map<name, type>, indexes: Set<column tuple>, primary: string[] } */
const tables = new Map();

const createTablePattern = /CREATE TABLE `([^`]+)` \(([\s\S]*?)\n\)[^;]*;/g;
let match;
while ((match = createTablePattern.exec(sql))) {
  const [, table, body] = match;
  if (tables.has(table)) fail(`Duplicate table ${table}`);
  const columns = new Map();
  const indexes = [];
  let primary = [];

  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim().replace(/,$/, "");
    if (!line) continue;

    const primaryMatch = line.match(/^PRIMARY KEY \(([^)]*)\)$/);
    if (primaryMatch) {
      primary = primaryMatch[1].split(",").map((value) => value.trim().replace(/`/g, ""));
      continue;
    }

    const keyMatch = line.match(/^(UNIQUE KEY|KEY) `([^`]+)` \(([^)]*)\)$/);
    if (keyMatch) {
      const [, kind, name, columnsRaw] = keyMatch;
      if (name.length > MYSQL_NAME_LIMIT) fail(`Index name too long (${name.length}): ${name}`);
      const keyColumns = columnsRaw.split(",").map((value) => value.trim().replace(/`/g, ""));
      indexes.push({ kind, name, columns: keyColumns });
      continue;
    }

    const columnMatch = line.match(/^`([^`]+)` ([A-Z]+(?:\([^)]*\))?(?: UNSIGNED)?)(.*)$/);
    if (!columnMatch) {
      fail(`Unparsed line in ${table}: ${line}`);
      continue;
    }
    const [, name, type, rest] = columnMatch;
    if (columns.has(name)) fail(`Duplicate column ${table}.${name}`);
    if (!/NOT NULL|NULL/.test(rest)) fail(`Column ${table}.${name} has no nullability`);
    columns.set(name, { type: type.trim(), rest: rest.trim() });
  }

  if (primary.length === 0) fail(`Table ${table} has no PRIMARY KEY`);
  for (const column of primary) {
    if (!columns.has(column)) fail(`Primary key of ${table} references missing column ${column}`);
  }
  for (const index of indexes) {
    for (const column of index.columns) {
      if (!columns.has(column)) fail(`Index ${index.name} references missing column ${table}.${column}`);
    }
  }

  tables.set(table, { columns, indexes, primary });
}

pass(`parsed ${tables.size} CREATE TABLE statements`);

// ------------------------------------------------------------------ foreign keys
const foreignKeys = [];
const fkPattern =
  /ALTER TABLE `([^`]+)` ADD CONSTRAINT `([^`]+)` FOREIGN KEY \(`([^`]+)`\) REFERENCES `([^`]+)`\(`([^`]+)`\) ON DELETE ([A-Z ]+) ON UPDATE ([A-Z ]+);/g;
let fkCount = 0;
while ((match = fkPattern.exec(sql))) {
  fkCount += 1;
  const [, table, name, column, targetTable, targetColumn, onDelete, onUpdate] = match;
  foreignKeys.push({ table, name, column, targetTable, targetColumn });

  if (name.length > MYSQL_NAME_LIMIT) fail(`Constraint name too long: ${name}`);
  if (!["CASCADE", "RESTRICT", "SET NULL", "NO ACTION", "DEFAULT"].includes(onDelete.trim())) {
    fail(`Unexpected ON DELETE ${onDelete} on ${name}`);
  }
  if (!["CASCADE", "RESTRICT", "SET NULL", "NO ACTION", "DEFAULT"].includes(onUpdate.trim())) {
    fail(`Unexpected ON UPDATE ${onUpdate} on ${name}`);
  }

  const parent = tables.get(table);
  const child = tables.get(targetTable);
  if (!parent) {
    fail(`FK ${name} on missing table ${table}`);
    continue;
  }
  if (!child) {
    fail(`FK ${name} references missing table ${targetTable}`);
    continue;
  }
  const source = parent.columns.get(column);
  const target = child.columns.get(targetColumn);
  if (!source) fail(`FK ${name} uses missing column ${table}.${column}`);
  if (!target) fail(`FK ${name} references missing column ${targetTable}.${targetColumn}`);

  const normalize = (type) => type.replace(/\s+/g, "").toUpperCase();
  if (source && target && normalize(source.type) !== normalize(target.type)) {
    fail(`FK ${name} type mismatch: ${table}.${column} ${source.type} vs ${targetTable}.${targetColumn} ${target.type}`);
  }
  if (source && source.rest.startsWith("NOT NULL") && onDelete.trim() === "SET NULL") {
    fail(`FK ${name} is SET NULL but ${table}.${column} is NOT NULL`);
  }

  // InnoDB creates an index for a foreign key column automatically when one is
  // missing, so no explicit @@index is required for correctness.
}
pass(`validated ${fkCount} foreign keys`);

// ------------------------------------------------------------------ name limits
for (const [table, meta] of tables) {
  if (table.length > MYSQL_NAME_LIMIT) fail(`Table name too long: ${table}`);
  for (const name of meta.columns.keys()) {
    if (name.length > 64) fail(`Column name too long: ${table}.${name}`);
  }
}
pass("all identifiers fit MySQL limits");

// ------------------------------------------------------------------ statement sanity
const statements = sql
  .split(";")
  .map((statement) => statement.replace(/--[^\n]*\n/g, "").trim())
  .filter(Boolean);
const allowedStart = /^(CREATE TABLE|ALTER TABLE|CREATE UNIQUE INDEX|CREATE INDEX|SET |INSERT INTO|UPDATE |DELETE FROM)/i;
for (const statement of statements) {
  if (!allowedStart.test(statement)) fail(`Unexpected statement: ${statement.slice(0, 80)}…`);
}
pass(`${statements.length} SQL statements parsed`);

// ------------------------------------------------------------------ schema parity
const schemaPath = "prisma/schema.prisma";
if (existsSync(schemaPath)) {
  const schema = readFileSync(schemaPath, "utf8");
  const modelCount = (schema.match(/^model \w+ \{/gm) ?? []).length;
  if (modelCount !== tables.size) {
    fail(`Schema has ${modelCount} models but the migration creates ${tables.size} tables`);
  } else {
    pass(`schema/model parity: ${modelCount} models`);
  }
  const enumCount = (schema.match(/^enum \w+ \{/gm) ?? []).length;
  const enumColumns = (sql.match(/\bENUM\(/g) ?? []).length;
  if (enumCount === 0) fail("Schema declares no enums");
  if (enumColumns === 0) fail("Migration inlines no ENUM columns");
  pass(`enum coverage: ${enumCount} enums declared, ${enumColumns} enum columns emitted`);
}

// ------------------------------------------------------------------ report
if (failures.length > 0) {
  console.error(`\nMigration verification FAILED (${failures.length} problem(s)):`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}

console.log("Migration verification passed:");
for (const check of checks) console.log(`  ✓ ${check}`);
console.log(
  "\nNote: this is a structural check only. Run docs/DEPLOYMENT.md §5 on a real MySQL 8 instance before production.",
);
