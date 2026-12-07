/**
 * Idempotent seed: safe to run against a fresh or existing database.
 * Creates the two stores, the permission catalogue, the default roles, an admin
 * user, catalog reference data, sales channels, the courier provider and settings.
 *
 * Demo products are only created when SEED_DEMO=true.
 */
import "dotenv/config";

import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../src/generated/prisma/client";
import { PERMISSIONS, ROLE_PRESETS } from "../src/lib/permissions";
import { SETTING_DEFAULTS, SETTING_KEYS } from "../src/lib/settings";
import { hashPassword } from "../src/server/auth/password-core";
import { buildVariantSku } from "../src/lib/sku";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required to seed the database.");
}

const adapter = new PrismaMariaDb(connectionString);
const db = new PrismaClient({ adapter });

async function seedStores() {
  const stores = [
    { code: "MAIN", name: "Main Store", address: "Dhaka", phone: null },
    { code: "BRANCH", name: "Branch Store", address: "Dhaka", phone: null },
  ];
  for (const store of stores) {
    await db.store.upsert({
      where: { code: store.code },
      create: store,
      update: { name: store.name },
    });
  }
}

async function seedPermissionsAndRoles() {
  for (const permission of PERMISSIONS) {
    await db.permission.upsert({
      where: { key: permission.key },
      create: {
        key: permission.key,
        group: permission.group,
        label: permission.label,
      },
      update: { group: permission.group, label: permission.label },
    });
  }

  const allPermissions = await db.permission.findMany({ select: { id: true, key: true } });
  const permissionIdByKey = new Map(allPermissions.map((permission) => [permission.key, permission.id]));

  for (const preset of ROLE_PRESETS) {
    const role = await db.role.upsert({
      where: { name: preset.name },
      create: { name: preset.name, description: preset.description, isSystem: true },
      update: { description: preset.description },
    });

    const keys = preset.permissions === "*" ? allPermissions.map((permission) => permission.key) : preset.permissions;
    const existing = await db.rolePermission.findMany({
      where: { roleId: role.id },
      select: { permissionId: true },
    });
    const existingIds = new Set(existing.map((row) => row.permissionId));
    const toCreate = keys
      .map((key) => permissionIdByKey.get(key))
      .filter((id): id is string => Boolean(id) && !existingIds.has(id!))
      .map((permissionId) => ({ roleId: role.id, permissionId }));
    if (toCreate.length > 0) {
      await db.rolePermission.createMany({ data: toCreate, skipDuplicates: true });
    }
  }
}

async function seedAdmin() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@tasnim.local").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "Admin@12345";
  const stores = await db.store.findMany({ select: { id: true } });
  const adminRole = await db.role.findUnique({ where: { name: "Admin" }, select: { id: true } });
  if (!adminRole) throw new Error("Admin role was not created.");

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    console.log(`Admin user ${email} already exists — leaving it untouched.`);
    return;
  }

  await db.user.create({
    data: {
      name: "Administrator",
      email,
      passwordHash: await hashPassword(password),
      status: "ACTIVE",
      mustChangePassword: true,
      defaultStoreId: stores[0]?.id ?? null,
      roles: { create: { roleId: adminRole.id } },
      stores: { create: stores.map((store) => ({ storeId: store.id })) },
    },
  });
  console.log(`Created admin user ${email}. Change the password after the first sign-in.`);
}

async function seedReferenceData() {
  const categories = ["Heels", "Flats", "Sandals", "Sneakers", "Handbags", "Clutches"];
  for (const [index, name] of categories.entries()) {
    await db.category.upsert({
      where: { name },
      create: { name, sortOrder: index },
      update: {},
    });
  }

  for (const name of ["Imported", "Local"]) {
    await db.brand.upsert({ where: { name }, create: { name }, update: {} });
  }

  const attributeSets = [
    { name: "Color", code: "color", values: ["Black", "Red", "Beige", "White", "Brown", "Navy"] },
    { name: "Size", code: "size", values: ["35", "36", "37", "38", "39", "40", "41"] },
    { name: "Model", code: "model", values: ["Standard", "Premium"] },
  ];

  for (const [index, attribute] of attributeSets.entries()) {
    const record = await db.attribute.upsert({
      where: { code: attribute.code },
      create: { name: attribute.name, code: attribute.code, sortOrder: index },
      update: { name: attribute.name },
    });
    for (const [valueIndex, value] of attribute.values.entries()) {
      await db.attributeValue.upsert({
        where: { attributeId_value: { attributeId: record.id, value } },
        create: {
          attributeId: record.id,
          value,
          normalized: value.toLowerCase().replace(/[^a-z0-9]+/g, ""),
          sortOrder: valueIndex,
        },
        update: { sortOrder: valueIndex },
      });
    }
  }

  const channels = [
    { code: "FACEBOOK", name: "Facebook" },
    { code: "WEBSITE", name: "Website" },
    { code: "OFFLINE", name: "Offline" },
    { code: "OTHER", name: "Other" },
  ];
  for (const [index, channel] of channels.entries()) {
    await db.salesChannel.upsert({
      where: { code: channel.code },
      create: { ...channel, sortOrder: index },
      update: { name: channel.name },
    });
  }

  await db.courierProvider.upsert({
    where: { code: "steadfast" },
    create: { code: "steadfast", name: "Steadfast Courier" },
    update: { name: "Steadfast Courier" },
  });

  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
    await db.systemSetting.upsert({
      where: { key },
      create: { key, value, description: key === SETTING_KEYS.businessName ? "Business display name" : undefined },
      update: {},
    });
  }
}

async function seedDemoCatalog() {
  if (process.env.SEED_DEMO !== "true") return;

  const stores = await db.store.findMany({ select: { id: true, code: true } });
  const mainStore = stores.find((store) => store.code === "MAIN");
  if (!mainStore) return;

  const colorValues = await db.attributeValue.findMany({
    where: { attribute: { code: "color" }, value: { in: ["Black", "Red"] } },
    select: { id: true, value: true },
  });
  const sizeValues = await db.attributeValue.findMany({
    where: { attribute: { code: "size" }, value: { in: ["36", "37", "38"] } },
    select: { id: true, value: true },
  });
  const colorAttribute = await db.attribute.findUnique({ where: { code: "color" }, select: { id: true } });
  const sizeAttribute = await db.attribute.findUnique({ where: { code: "size" }, select: { id: true } });
  const category = await db.category.findUnique({ where: { name: "Heels" }, select: { id: true } });
  if (!colorAttribute || !sizeAttribute || !category) return;

  const existing = await db.product.findUnique({ where: { baseSku: "TS08" }, select: { id: true } });
  if (existing) return;

  const product = await db.product.create({
    data: {
      name: "TS-08 Heel",
      baseSku: "TS08",
      categoryId: category.id,
      status: "ACTIVE",
      defaultPrice: "1450.00",
      attributes: {
        create: [
          {
            attributeId: colorAttribute.id,
            sortOrder: 0,
            values: { createMany: { data: colorValues.map((value, index) => ({ attributeValueId: value.id, sortOrder: index })) } },
          },
          {
            attributeId: sizeAttribute.id,
            sortOrder: 1,
            values: { createMany: { data: sizeValues.map((value, index) => ({ attributeValueId: value.id, sortOrder: index })) } },
          },
        ],
      },
    },
  });

  for (const color of colorValues) {
    for (const size of sizeValues) {
      const sku = buildVariantSku("TS08", [color.value, size.value]);
      const variant = await db.productVariant.create({
        data: {
          productId: product.id,
          sku,
          price: "1450.00",
          attributesText: `${color.value} / ${size.value}`,
          avgCost: "820.0000",
          attributeValues: {
            createMany: {
              data: [
                {
                  attributeId: colorAttribute.id,
                  attributeValueId: color.id,
                  attributeName: "Color",
                  valueSnapshot: color.value,
                },
                {
                  attributeId: sizeAttribute.id,
                  attributeValueId: size.id,
                  attributeName: "Size",
                  valueSnapshot: size.value,
                },
              ],
            },
          },
        },
      });

      await db.inventoryBalance.create({
        data: { storeId: mainStore.id, variantId: variant.id, onHand: 10 },
      });
      await db.inventoryMovement.create({
        data: {
          storeId: mainStore.id,
          variantId: variant.id,
          type: "INITIAL_STOCK",
          quantity: 10,
          onHandDelta: 10,
          onHandAfter: 10,
          reservedAfter: 0,
          referenceType: "SEED",
          note: "Opening stock (demo data)",
        },
      });
    }
  }
  console.log("Seeded demo catalog (TS-08 Heel).");
}

async function main() {
  await seedStores();
  await seedPermissionsAndRoles();
  await seedAdmin();
  await seedReferenceData();
  await seedDemoCatalog();
  console.log("Seed complete.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
