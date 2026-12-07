import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Raw SQL bypasses Prisma, so it also bypasses its defaults. MySQL in strict mode
 * rejects an INSERT that omits a NOT NULL column without a DEFAULT, which would
 * break stock movements (or the cron lock) only once a real database is attached.
 * This test reads the migration and every raw INSERT in src/ and proves that each
 * one supplies every such column.
 */

const ROOT = resolve(__dirname, "..");

function migrationSql(): string {
  const dir = join(ROOT, "prisma", "migrations", "20261206000000_init");
  return readFileSync(join(dir, "migration.sql"), "utf8");
}

type Column = { name: string; notNull: boolean; hasDefault: boolean };

function parseTables(sql: string): Map<string, Column[]> {
  const tables = new Map<string, Column[]>();
  const blockPattern = /CREATE TABLE `(\w+)` \(([\s\S]*?)\n\)/g;
  for (const block of sql.matchAll(blockPattern)) {
    const [, table, body] = block;
    const columns: Column[] = [];
    for (const rawLine of body!.split("\n")) {
      const line = rawLine.trim();
      const column = /^`(\w+)`\s+/.exec(line);
      if (!column) continue;
      columns.push({
        name: column[1]!,
        notNull: / NOT NULL/.test(line),
        hasDefault: / DEFAULT /.test(line) || / AUTO_INCREMENT/.test(line),
      });
    }
    tables.set(table!, columns);
  }
  return tables;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      if (entry === "generated") continue;
      out.push(...sourceFiles(path));
    } else if (path.endsWith(".ts") || path.endsWith(".tsx")) {
      out.push(path);
    }
  }
  return out;
}

type RawInsert = { table: string; columns: string[]; file: string };

function rawInserts(): RawInsert[] {
  const inserts: RawInsert[] = [];
  for (const file of sourceFiles(join(ROOT, "src"))) {
    const source = readFileSync(file, "utf8");
    // Inside a template literal the backticks of the SQL are escaped as \` .
    const pattern = /INSERT INTO \\`(\w+)\\`\s*\(([\s\S]*?)\)\s*VALUES/g;
    for (const match of source.matchAll(pattern)) {
      const columns = [...match[2]!.matchAll(/\\`(\w+)\\`/g)].map((column) => column[1]!);
      inserts.push({ table: match[1]!, columns, file: file.replace(ROOT + "/", "") });
    }
  }
  return inserts;
}

describe("raw SQL inserts", () => {
  const tables = parseTables(migrationSql());
  const inserts = rawInserts();

  it("finds the raw inserts the runtime relies on", () => {
    const targets = inserts.map((insert) => insert.table).sort();
    expect(targets).toEqual(["InventoryBalance", "JobLock", "Sequence"]);
  });

  it("provides every required column", () => {
    const problems: string[] = [];
    for (const insert of inserts) {
      const columns = tables.get(insert.table);
      if (!columns) {
        problems.push(`${insert.file}: table ${insert.table} is missing from the migration`);
        continue;
      }
      for (const column of columns) {
        if (!column.notNull || column.hasDefault) continue;
        if (!insert.columns.includes(column.name)) {
          problems.push(`${insert.file}: ${insert.table}.${column.name} is NOT NULL without a default`);
        }
      }
      for (const provided of insert.columns) {
        if (!columns.some((column) => column.name === provided)) {
          problems.push(`${insert.file}: ${insert.table}.${provided} does not exist`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("bumps updatedAt when raw SQL updates a balance", () => {
    const source = readFileSync(join(ROOT, "src/server/services/inventory.ts"), "utf8");
    const update = /UPDATE \\`InventoryBalance\\`([\s\S]*?)WHERE/.exec(source);
    expect(update).not.toBeNull();
    expect(update![1]).toMatch(/\\`updatedAt\\`\s*=\s*NOW\(3\)/);
  });
});
