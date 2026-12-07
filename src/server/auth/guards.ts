import "server-only";
import { assertPermission, getAuthContext, type AuthContext } from "@/server/auth/context";
import { ForbiddenError } from "@/server/errors";

/**
 * Every server action starts here: authenticates, authorizes the permission and
 * resolves the active store from the session — never from submitted form data.
 */
export async function requireActionActor(
  permission: string,
  options: { storeScoped?: boolean } = {},
): Promise<{ context: AuthContext; userId: string; storeId: string }> {
  const context = await assertPermission(permission);
  if (!options.storeScoped) {
    return { context, userId: context.user.id, storeId: context.activeStore?.id ?? "" };
  }
  if (!context.activeStore) {
    throw new ForbiddenError("Select a store before continuing.");
  }
  return { context, userId: context.user.id, storeId: context.activeStore.id };
}

export async function currentStoreId(): Promise<string | null> {
  const context = await getAuthContext();
  return context?.activeStore?.id ?? null;
}
