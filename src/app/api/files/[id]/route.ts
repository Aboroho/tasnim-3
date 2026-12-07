import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getAuthContext } from "@/server/auth/context";
import { db } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STORAGE_ROOT = path.resolve(process.env.UPLOAD_DIR ?? "uploads");

/**
 * Serves attachment bytes for authenticated staff only. Files live outside the
 * public directory; the storage key is resolved and checked so a crafted id can
 * never escape the upload root.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAuthContext();
  if (!context) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const file = await db.fileAttachment.findUnique({
    where: { id },
    select: { filename: true, mimeType: true, storageKey: true },
  });
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const resolved = path.resolve(STORAGE_ROOT, file.storageKey);
  if (!resolved.startsWith(`${STORAGE_ROOT}${path.sep}`)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const bytes = await readFile(resolved);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType || "application/octet-stream",
        "Content-Disposition": `inline; filename="${encodeURIComponent(file.filename)}"`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
