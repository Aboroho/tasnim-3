import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireActionActor } from "@/server/auth/guards";
import { db } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STORAGE_ROOT = path.resolve(process.env.UPLOAD_DIR ?? "uploads");
const MAX_BYTES = Number(process.env.MAX_UPLOAD_BYTES ?? 5_242_880);
const ALLOWED = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/avif", "avif"],
]);

/** Authenticated image upload. Files never enter the public folder; they are served by /api/files/[id]. */
export async function POST(request: Request) {
  let actor: Awaited<ReturnType<typeof requireActionActor>>;
  try {
    actor = await requireActionActor("products.create");
  } catch {
    return NextResponse.json({ error: "Not authorised to upload files." }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "The file is empty." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: `Files must be smaller than ${Math.floor(MAX_BYTES / 1024 / 1024)} MB.` }, { status: 413 });
  }

  const extension = ALLOWED.get(file.type);
  if (!extension) {
    return NextResponse.json({ error: "Only JPEG, PNG, WebP or AVIF images are accepted." }, { status: 415 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const storageKey = `${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${extension}`;

  await mkdir(path.join(STORAGE_ROOT, path.dirname(storageKey)), { recursive: true });
  await writeFile(path.join(STORAGE_ROOT, storageKey), bytes);

  const attachment = await db.fileAttachment.create({
    data: {
      filename: file.name.slice(0, 180) || `image.${extension}`,
      mimeType: file.type,
      sizeBytes: file.size,
      storageKey,
      checksum,
      uploadedById: actor.userId,
    },
    select: { id: true },
  });

  return NextResponse.json({ id: attachment.id, url: `/api/files/${attachment.id}`, sizeBytes: file.size }, { status: 201 });
}
