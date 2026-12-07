import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/server/auth/password-core";

describe("standalone seed password support", () => {
  it("creates hashes compatible with password verification", async () => {
    const hash = await hashPassword("Password123");
    expect(await verifyPassword("Password123", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("loads the seed in plain Node without importing server-only", () => {
    const env = { ...process.env };
    delete env.DATABASE_URL;
    // Prevent dotenv from reading a developer's local database credentials.
    env.DOTENV_CONFIG_PATH = "/nonexistent/tasnim-seed-test.env";
    const result = spawnSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
      cwd: process.cwd(),
      env,
      encoding: "utf8",
      timeout: 15000,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("DATABASE_URL is required to seed the database");
    expect(result.stderr).not.toContain("This module cannot be imported from a Client Component");
  });
});
