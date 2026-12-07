#!/usr/bin/env node
/**
 * Generates the initial MySQL migration from prisma/schema.prisma.
 *
 * Why this exists: Prisma's `migrate diff` needs the downloaded schema engine,
 * which is unavailable in this build environment. The parser below covers the
 * exact subset of Prisma Schema Language used by this project (no field/table
 * @map, no scalar lists, no composite @@id beyond the ones present). It is a
 * build-time tool — the generated SQL is committed and reviewed, and
 * `prisma migrate deploy` runs it unchanged on a real MySQL 8 database.
 *
 * Usage: node scripts/generate-migration.mjs [--check]
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const SCHEMA_PATH = "prisma/schema.prisma";
const MIGRATIONS_DIR = "prisma/migrations";

const schema = readFileSync(SCHEMA_PATH, "utf8");

function stripComments(source) {
  return source
    .split("\n")
    .map((line) => {
      let inString = false;
      for (let i = 0; i < line.length - 1; i += 1) {
        const char = line[i];
        if (char === '"' && line[i - 1] !== "\\") inString = !inString;
        if (!inString && char === "/" && line[i + 1] === "/") return line.slice(0, i);
      }
      return line;
    })
    .join("\n");
}

function blocks(source, keyword) {
  const result = [];
  const pattern = new RegExp(`^${keyword}\\s+(\\w+)\\s*\\{`, "gm");
  let match;
  while ((match = pattern.exec(source))) {
    const start = source.indexOf("{", match.index);
    let depth = 0;
    let end = start;
    for (let i = start; i < source.length; i += 1) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    result.push({ name: match[1], body: source.slice(start + 1, end) });
  }
  return result;
}

const clean = stripComments(schema);

// ---------------------------------------------------------------- enums
const enums = new Map();
for (const block of blocks(clean, "enum")) {
  const values = block.body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("@@"))
    .map((line) => line.split(/\s+/)[0]);
  enums.set(block.name, values);
}

// ---------------------------------------------------------------- models
function splitAttributes(text) {
  const attributes = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "@" && depth === 0) {
      if (current.trim()) attributes.push(`@${current.trim()}`);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) attributes.push(`@${current.trim()}`);
  return attributes;
}

function parseFieldLine(line) {
  // e.g.  customerId String  @db.VarChar(191)
  const match = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
  if (!match) return null;
  const [, name, type, list, optional, rest] = match;
  const attributes = splitAttributes(rest ?? "");
  const attribute = (keyword) => attributes.find((entry) => entry.startsWith(keyword));

  const relation = attribute("@relation(");
  const relationFields = relation?.match(/fields:\s*\[([^\]]*)\]/)?.[1]?.split(",").map((v) => v.trim()).filter(Boolean);
  const relationReferences = relation?.match(/references:\s*\[([^\]]*)\]/)?.[1]?.split(",").map((v) => v.trim()).filter(Boolean);
  const onDelete = relation?.match(/onDelete:\s*(\w+)/)?.[1] ?? "Restrict";
  const onUpdate = relation?.match(/onUpdate:\s*(\w+)/)?.[1] ?? "Cascade";

  return {
    name,
    type,
    isList: Boolean(list),
    optional: Boolean(optional),
    isId: Boolean(attribute("@id")),
    isUnique: Boolean(attribute("@unique")),
    isUpdatedAt: Boolean(attribute("@updatedAt")),
    default: attribute("@default(")?.match(/^@default\((.*)\)$/)?.[1] ?? null,
    dbType: attribute("@db.") ?? null,
    relation: relationFields && relationReferences ? { fields: relationFields, references: relationReferences, onDelete, onUpdate } : null,
  };
}

const modelNames = new Set(blocks(clean, "model").map((block) => block.name));

const models = [];
for (const block of blocks(clean, "model")) {
  const fields = [];
  const relations = [];
  let compositeId = null;
  const uniques = [];
  const indexes = [];
  let tableName = block.name;

  for (const rawLine of block.body.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("@@map(")) {
      tableName = line.match(/@@map\("([^"]+)"\)/)?.[1] ?? tableName;
      continue;
    }
    if (line.startsWith("@@id(")) {
      compositeId =
        line
          .match(/@@id\(\[([^\]]*)\]\)/)?.[1]
          ?.split(",")
          .map((value) => value.trim())
          .filter(Boolean) ?? [];
      continue;
    }
    if (line.startsWith("@@unique(")) {
      uniques.push(
        line
          .match(/@@unique\(\[([^\]]*)\]\)/)?.[1]
          ?.split(",")
          .map((value) => value.trim())
          .filter(Boolean) ?? [],
      );
      continue;
    }
    if (line.startsWith("@@index(")) {
      indexes.push(
        line
          .match(/@@index\(\[([^\]]*)\]\)/)?.[1]
          ?.split(",")
          .map((value) => value.trim().replace(/\(.*\)$/, ""))
          .filter(Boolean) ?? [],
      );
      continue;
    }
    if (line.startsWith("@@")) continue;

    const field = parseFieldLine(line);
    if (!field) throw new Error(`Could not parse field in ${block.name}: ${line}`);
    if (modelNames.has(field.type)) {
      // Relation fields are virtual; the owning side contributes a foreign key.
      if (field.relation) relations.push({ target: field.type, ...field.relation, fieldName: field.name });
      continue;
    }
    if (field.isList) throw new Error(`Scalar lists are not supported on MySQL (${block.name}.${field.name})`);
    fields.push(field);
  }

  models.push({ name: block.name, tableName, fields, relations, compositeId, uniques, indexes });
}

const modelByName = new Map(models.map((model) => [model.name, model]));

// ---------------------------------------------------------------- SQL
function columnType(field) {
  const dbType = field.dbType;
  if (dbType) {
    const native = dbType.match(/@db\.(\w+)(?:\((.*?)\))?/);
    if (native) {
      const [, kind, args] = native;
      switch (kind) {
        case "Text":
          return "TEXT";
        case "LongText":
          return "LONGTEXT";
        case "VarChar":
          return `VARCHAR(${args ?? 191})`;
        case "Char":
          return `CHAR(${args ?? 36})`;
        case "Decimal":
          return `DECIMAL(${args ?? "65,30"})`;
        case "Date":
          return "DATE";
        case "Time":
          return "TIME(0)";
        case "DateTime":
          return args ? `DATETIME(${args})` : "DATETIME(3)";
        case "Timestamp":
          return "TIMESTAMP(0)";
        case "TinyInt":
          return "TINYINT";
        case "SmallInt":
          return "SMALLINT";
        case "MediumInt":
          return "MEDIUMINT";
        case "UnsignedInt":
          return "INT UNSIGNED";
        case "BigInt":
          return "BIGINT";
        case "Float":
          return "FLOAT";
        case "Double":
          return "DOUBLE";
        case "Json":
          return "JSON";
        case "Blob":
          return "BLOB";
        default:
          throw new Error(`Unhandled native type @db.${kind} on ${field.name}`);
      }
    }
  }

  switch (field.type) {
    case "String":
      return "VARCHAR(191)";
    case "Int":
      return "INT";
    case "BigInt":
      return "BIGINT";
    case "Float":
      return "DOUBLE";
    case "Decimal":
      return "DECIMAL(65,30)";
    case "Boolean":
      return "BOOLEAN";
    case "DateTime":
      return "DATETIME(3)";
    case "Json":
      return "JSON";
    case "Bytes":
      return "LONGBLOB";
    default: {
      const values = enums.get(field.type);
      if (!values) throw new Error(`Unknown type ${field.type} (${field.name})`);
      return `ENUM(${values.map((value) => `'${value}'`).join(", ")})`;
    }
  }
}

function defaultValue(field) {
  if (field.isUpdatedAt) return null;
  const value = field.default;
  if (value === null) return null;
  if (value === "now()") return field.type === "DateTime" ? "CURRENT_TIMESTAMP(3)" : null;
  if (value === "autoincrement()") return null;
  if (value === "cuid()" || value === "uuid()" || value === "cuid(25)" || value === "nanoid()") return null;
  if (value === "true") return "true";
  if (value === "false") return "false";
  if (/^-?\d+(\.\d+)?$/.test(value)) return value;
  const quoted = value.match(/^"(.*)"$/);
  if (quoted) return `'${quoted[1].replace(/'/g, "''")}'`;
  if (enums.has(field.type)) return `'${value}'`;
  if (value.startsWith("[") || value.endsWith(")")) return null;
  return `'${value}'`;
}

const quote = (identifier) => `\`${identifier}\``;

/** MySQL caps identifier names at 64 characters; shorten deterministically when needed. */
function shortName(base, suffix) {
  const candidate = `${base}_${suffix}`;
  if (candidate.length <= 64) return candidate;
  let hash = 0;
  for (const char of base) hash = (hash * 31 + char.charCodeAt(0)) % 0xffffff;
  const token = hash.toString(36).padStart(5, "0").slice(0, 5).toUpperCase();
  const room = 64 - suffix.length - token.length - 2;
  return `${base.slice(0, Math.max(1, room))}_${token}_${suffix}`;
}
const sqlStatements = [];

for (const model of models) {
  const columns = [];
  const fieldUniques = [];
  let primaryKey = null;

  for (const field of model.fields) {
    const type = columnType(field);
    const autoIncrement = field.default === "autoincrement()" ? " AUTO_INCREMENT" : "";
    const fallback = defaultValue(field);
    const nullable = field.optional ? "NULL" : "NOT NULL";
    const defaultClause = fallback ? ` DEFAULT ${fallback}` : "";
    columns.push(`  ${quote(field.name)} ${type}${autoIncrement} ${nullable}${defaultClause}`);

    if (field.isId) primaryKey = [field.name];
    if (field.isUnique && !field.isId) fieldUniques.push(field.name);
  }

  for (const fieldName of fieldUniques) {
    columns.push(`  UNIQUE KEY ${quote(shortName(`${model.name}_${fieldName}`, "key"))} (${quote(fieldName)})`);
  }

  // A required @@unique can act as the model identifier when no @id is declared.
  let uniqueKeys = model.uniques;
  let identifier = primaryKey ?? model.compositeId;
  if ((!identifier || identifier.length === 0) && uniqueKeys.length === 1) {
    identifier = uniqueKeys[0];
    uniqueKeys = [];
  }
  if (!identifier || identifier.length === 0) {
    // Prisma requires an identifier; surface anything unexpected rather than guessing.
    throw new Error(`Model ${model.name} has no @id field`);
  }
  columns.push(`  PRIMARY KEY (${identifier.map(quote).join(", ")})`);

  for (const unique of uniqueKeys) {
    const name = shortName(`${model.name}_${unique.join("_")}`, "key");
    columns.push(`  UNIQUE KEY ${quote(name)} (${unique.map(quote).join(", ")})`);
  }
  for (const index of model.indexes) {
    const name = shortName(`${model.name}_${index.join("_")}`, "idx");
    columns.push(`  KEY ${quote(name)} (${index.map(quote).join(", ")})`);
  }

  sqlStatements.push(
    `-- CreateTable\nCREATE TABLE ${quote(model.tableName)} (\n${columns.join(",\n")}\n) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
  );
}

// Foreign keys after all tables exist.
const ON_DELETE = {
  Cascade: "CASCADE",
  Restrict: "RESTRICT",
  SetNull: "SET NULL",
  NoAction: "NO ACTION",
  Default: "RESTRICT",
};
for (const model of models) {
  for (const relation of model.relations) {
    const fieldParent = model.name;
    const fieldColumn = relation.fields[0];
    const referenceModel = modelByName.get(relation.target);
    if (!referenceModel) throw new Error(`Relation target ${relation.target} not found for ${model.name}.${relation.fieldName}`);
    const referenceColumn = relation.references[0];
    const onDelete = ON_DELETE[relation.onDelete] ?? "RESTRICT";
    const onUpdate = ON_DELETE[relation.onUpdate] ?? "CASCADE";
    sqlStatements.push(
      `-- AddForeignKey\nALTER TABLE ${quote(model.tableName)} ADD CONSTRAINT ${quote(shortName(`${fieldParent}_${fieldColumn}`, "fkey"))} FOREIGN KEY (${quote(fieldColumn)}) REFERENCES ${quote(referenceModel.tableName)}(${quote(referenceColumn)}) ON DELETE ${onDelete} ON UPDATE ${onUpdate};`,
    );
  }
}

const sql = `-- Initial schema for the Tasnim business application (MySQL 8+).
-- Generated by scripts/generate-migration.mjs from prisma/schema.prisma.
-- Review before deploying: this file is applied verbatim by \`prisma migrate deploy\`.

${sqlStatements.join("\n\n")}
`;

const stamp = process.env.MIGRATION_STAMP ?? new Date().toISOString().slice(0, 10).replace(/-/g, "");
const existingInitial =
  existsSync(MIGRATIONS_DIR) ? readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith("_init")) : [];
// Reuse the committed initial migration so regenerating edits it in place
// instead of stacking a second `_init` folder next to the first one.
const directory = join(MIGRATIONS_DIR, existingInitial[0] ?? `${stamp}000000_init`);

if (process.argv.includes("--check")) {
  const existing = existingInitial;
  if (existing.length === 0) {
    console.error("No initial migration found. Run: node scripts/generate-migration.mjs");
    process.exit(1);
  }
  const current = readFileSync(join(MIGRATIONS_DIR, existing[0], "migration.sql"), "utf8");
  if (current !== sql) {
    console.error("Migration SQL is out of date with prisma/schema.prisma.");
    process.exit(1);
  }
  console.log(`Migration ${existing[0]} matches the schema (${models.length} tables).`);
  process.exit(0);
}

mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, "migration.sql"), sql);
writeFileSync(join(MIGRATIONS_DIR, "migration_lock.toml"), '# Please do not edit this file manually\nprovider = "mysql"\n');
console.log(`Wrote ${join(directory, "migration.sql")} with ${models.length} tables.`);
