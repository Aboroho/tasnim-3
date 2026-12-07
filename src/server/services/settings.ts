import "server-only";

import { randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { ConflictError, NotFoundError } from "@/server/errors";
import { hashPassword, passwordProblems } from "@/server/auth/password";
import { hashSessionToken } from "@/server/auth/session";
import { writeAudit } from "@/server/services/audit";
import { PERMISSION_KEYS } from "@/lib/permissions";

export async function listUsers() {
  return db.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
      roles: { select: { role: { select: { id: true, name: true } } } },
      stores: { select: { store: { select: { id: true, name: true } } } },
    },
  });
}

export async function createUser(input: {
  name: string;
  email: string;
  phone?: string | null;
  password: string;
  roleIds: string[];
  storeIds: string[];
  actorId: string;
}) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ConflictError("Enter a valid email address.");
  const problems = passwordProblems(input.password);
  if (problems.length > 0) throw new ConflictError(problems.join(" "));
  if (input.roleIds.length === 0) throw new ConflictError("Assign at least one role.");
  if (input.storeIds.length === 0) throw new ConflictError("Assign at least one store.");

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw new ConflictError("A user with that email already exists.");

  const passwordHash = await hashPassword(input.password);

  return db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: input.name.trim(),
        email,
        phone: input.phone || null,
        passwordHash,
        mustChangePassword: true,
        roles: { createMany: { data: input.roleIds.map((roleId) => ({ roleId })) } },
        stores: { createMany: { data: input.storeIds.map((storeId) => ({ storeId })) } },
        defaultStoreId: input.storeIds.length === 1 ? input.storeIds[0]! : null,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.create",
      entityType: "User",
      entityId: user.id,
      after: { email, roleIds: input.roleIds, storeIds: input.storeIds },
    });
    return user;
  });
}

export async function updateUserAccess(input: {
  userId: string;
  roleIds: string[];
  storeIds: string[];
  status: "ACTIVE" | "INACTIVE";
  actorId: string;
}) {
  if (input.storeIds.length === 0) throw new ConflictError("A user must be assigned to at least one store.");
  const user = await db.user.findUnique({ where: { id: input.userId }, select: { id: true, email: true } });
  if (!user) throw new NotFoundError("User");

  return db.$transaction(async (tx) => {
    await tx.userRole.deleteMany({ where: { userId: user.id } });
    await tx.userStore.deleteMany({ where: { userId: user.id } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        status: input.status,
        roles: { createMany: { data: input.roleIds.map((roleId) => ({ roleId })) } },
        stores: { createMany: { data: input.storeIds.map((storeId) => ({ storeId })) } },
      },
    });
    if (input.status === "INACTIVE") {
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.update_access",
      entityType: "User",
      entityId: user.id,
      after: { roleIds: input.roleIds, storeIds: input.storeIds, status: input.status },
    });
  });
}

export async function adminResetPassword(input: { userId: string; password: string; actorId: string }) {
  const problems = passwordProblems(input.password);
  if (problems.length > 0) throw new ConflictError(problems.join(" "));
  const hash = await hashPassword(input.password);
  return db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: input.userId },
      data: {
        passwordHash: hash,
        mustChangePassword: true,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    await tx.session.updateMany({
      where: { userId: input.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.reset_password",
      entityType: "User",
      entityId: input.userId,
    });
    return user;
  });
}

export async function createPasswordResetLink(userId: string, actorId: string): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await db.$transaction(async (tx) => {
    await tx.passwordResetToken.create({
      data: {
        userId,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    await writeAudit(tx, {
      actorId,
      action: "user.reset_link",
      entityType: "User",
      entityId: userId,
    });
  });
  return `/reset-password/${token}`;
}

export async function consumePasswordResetToken(token: string, newPassword: string) {
  const problems = passwordProblems(newPassword);
  if (problems.length > 0) throw new ConflictError(problems.join(" "));
  const record = await db.passwordResetToken.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });
  if (!record) throw new ConflictError("This reset link is not valid.");
  if (record.usedAt) throw new ConflictError("This reset link has already been used.");
  if (record.expiresAt.getTime() < Date.now()) throw new ConflictError("This reset link has expired.");

  const hash = await hashPassword(newPassword);
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: hash, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null },
    });
    await tx.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
    await tx.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
}

export async function listRoles() {
  return db.role.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      description: true,
      isSystem: true,
      permissions: { select: { permission: { select: { key: true } } } },
      _count: { select: { users: true } },
    },
  });
}

export async function updateRolePermissions(input: {
  roleId: string;
  permissionKeys: string[];
  actorId: string;
}) {
  const invalid = input.permissionKeys.filter((key) => !PERMISSION_KEYS.includes(key));
  if (invalid.length > 0) throw new ConflictError(`Unknown permission: ${invalid.join(", ")}`);

  const role = await db.role.findUnique({ where: { id: input.roleId }, select: { id: true, name: true } });
  if (!role) throw new NotFoundError("Role");
  if (role.name === "Admin") throw new ConflictError("The Admin role always keeps every permission.");

  const permissions = await db.permission.findMany({
    where: { key: { in: input.permissionKeys } },
    select: { id: true },
  });

  return db.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
    if (permissions.length > 0) {
      await tx.rolePermission.createMany({
        data: permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
      });
    }
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "role.permissions",
      entityType: "Role",
      entityId: role.id,
      after: { permissionKeys: input.permissionKeys },
    });
  });
}

export async function listStores() {
  return db.store.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      address: true,
      phone: true,
      isActive: true,
      _count: { select: { orders: true, userStores: true } },
    },
  });
}

export async function upsertStore(input: {
  id?: string;
  code: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  isActive: boolean;
  actorId: string;
}) {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,12}$/.test(code)) throw new ConflictError("Store code must be 2–12 letters, digits or dashes.");
  const clash = await db.store.findFirst({
    where: { code, ...(input.id ? { id: { not: input.id } } : {}) },
    select: { id: true },
  });
  if (clash) throw new ConflictError("Another store already uses that code.");

  return db.$transaction(async (tx) => {
    const store = input.id
      ? await tx.store.update({
          where: { id: input.id },
          data: {
            code,
            name: input.name.trim(),
            address: input.address || null,
            phone: input.phone || null,
            isActive: input.isActive,
          },
        })
      : await tx.store.create({
          data: {
            code,
            name: input.name.trim(),
            address: input.address || null,
            phone: input.phone || null,
            isActive: input.isActive,
          },
        });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: input.id ? "store.update" : "store.create",
      entityType: "Store",
      entityId: store.id,
      after: { code, name: store.name },
    });
    return store;
  });
}

export async function listChannels() {
  return db.salesChannel.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, code: true, isActive: true } });
}

export async function upsertChannel(input: {
  id?: string;
  name: string;
  code: string;
  isActive: boolean;
  actorId: string;
}) {
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  if (!code) throw new ConflictError("Channel code is required.");
  const clash = await db.salesChannel.findFirst({
    where: { OR: [{ code }, { name: input.name.trim() }], ...(input.id ? { id: { not: input.id } } : {}) },
    select: { id: true },
  });
  if (clash) throw new ConflictError("A channel with that name or code already exists.");

  return db.$transaction(async (tx) => {
    const channel = input.id
      ? await tx.salesChannel.update({
          where: { id: input.id },
          data: { name: input.name.trim(), code, isActive: input.isActive },
        })
      : await tx.salesChannel.create({
          data: { name: input.name.trim(), code, isActive: input.isActive, sortOrder: await tx.salesChannel.count() },
        });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: input.id ? "channel.update" : "channel.create",
      entityType: "SalesChannel",
      entityId: channel.id,
    });
    return channel;
  });
}

export async function listAttributes() {
  return db.attribute.findMany({
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      name: true,
      code: true,
      values: { orderBy: { sortOrder: "asc" }, select: { id: true, value: true } },
    },
  });
}

export async function upsertAttribute(input: {
  id?: string;
  name: string;
  code: string;
  values: string[];
  actorId: string;
}) {
  const code = input.code.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
  const name = input.name.trim();
  if (!name || !code) throw new ConflictError("Attribute name and code are required.");
  const values = Array.from(new Set(input.values.map((value) => value.trim()).filter(Boolean)));
  if (values.length === 0) throw new ConflictError("Add at least one value.");

  return db.$transaction(async (tx) => {
    const attribute = input.id
      ? await tx.attribute.update({ where: { id: input.id }, data: { name, code } })
      : await tx.attribute.create({ data: { name, code, sortOrder: await tx.attribute.count() } });

    for (const [index, value] of values.entries()) {
      const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, "");
      await tx.attributeValue.upsert({
        where: { attributeId_value: { attributeId: attribute.id, value } },
        create: { attributeId: attribute.id, value, normalized, sortOrder: index },
        update: { sortOrder: index },
      });
    }
    await writeAudit(tx, {
      actorId: input.actorId,
      action: input.id ? "attribute.update" : "attribute.create",
      entityType: "Attribute",
      entityId: attribute.id,
      after: { name, values },
    });
    return attribute;
  });
}

export async function listEmployees() {
  return db.employee.findMany({
    orderBy: { fullName: "asc" },
    select: {
      id: true,
      code: true,
      fullName: true,
      phone: true,
      designation: true,
      isActive: true,
      joinedAt: true,
      store: { select: { name: true } },
      user: { select: { id: true, email: true, status: true } },
    },
  });
}

export async function upsertEmployee(input: {
  id?: string;
  code: string;
  fullName: string;
  phone?: string | null;
  designation?: string | null;
  storeId?: string | null;
  userId?: string | null;
  isActive: boolean;
  actorId: string;
}) {
  const code = input.code.trim().toUpperCase();
  if (!code) throw new ConflictError("Employee code is required.");
  const clash = await db.employee.findFirst({
    where: { code, ...(input.id ? { id: { not: input.id } } : {}) },
    select: { id: true },
  });
  if (clash) throw new ConflictError("Another employee already uses that code.");

  return db.$transaction(async (tx) => {
    const payload = {
      code,
      fullName: input.fullName.trim(),
      phone: input.phone || null,
      designation: input.designation || null,
      storeId: input.storeId || null,
      userId: input.userId || null,
      isActive: input.isActive,
    };
    const employee = input.id
      ? await tx.employee.update({ where: { id: input.id }, data: payload })
      : await tx.employee.create({ data: payload });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: input.id ? "employee.update" : "employee.create",
      entityType: "Employee",
      entityId: employee.id,
      after: { code, fullName: employee.fullName },
    });
    return employee;
  });
}
