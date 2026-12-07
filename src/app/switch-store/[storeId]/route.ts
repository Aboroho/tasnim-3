import { NextResponse, type NextRequest } from "next/server";
import { getAuthContext } from "@/server/auth/context";
import { selectActiveStore } from "@/server/services/auth";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ storeId: string }> },
) {
  const { storeId } = await params;
  const context = await getAuthContext();
  if (!context) return NextResponse.redirect(new URL("/login", _request.url));

  try {
    await selectActiveStore(context, storeId);
  } catch {
    return NextResponse.redirect(new URL("/select-store", _request.url));
  }
  return NextResponse.redirect(new URL("/dashboard", _request.url));
}
