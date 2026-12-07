import "server-only";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * MySQL connection through the MariaDB driver adapter (Prisma 7 has no Rust
 * query engine, which is what makes shared hosting deployment practical).
 */
function createAdapter(connectionString: string) {
  const url = new URL(connectionString);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const useSocket = url.hostname === "localhost" && url.searchParams.get("socket") === "1";

  const config = {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    connectionLimit: Number(url.searchParams.get("connection_limit") ?? 5),
    acquireTimeout: 20_000,
    // Bound connection attempts so /api/health fails fast instead of hanging.
    connectTimeout: 10_000,
    idleTimeout: 60,
    // Store DATETIME values as UTC; all application timestamps are UTC.
    timezone: "Z",
    ...(useSocket ? { socketPath: url.searchParams.get("socketPath") ?? undefined } : {}),
    decimalAsNumber: false,
    bigIntAsNumber: false,
    insertIdAsNumber: true,
  };

  return new PrismaMariaDb(config, { database });
}

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured. See .env.example and docs/DEPLOYMENT.md.");
  }
  return new PrismaClient({
    adapter: createAdapter(connectionString),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

const globalForPrisma = globalThis as unknown as { prismaClient?: PrismaClient };

export const db: PrismaClient = globalForPrisma.prismaClient ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prismaClient = db;
}

export type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
export type DbClient = PrismaClient | Tx;
