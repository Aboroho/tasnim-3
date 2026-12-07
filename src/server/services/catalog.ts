import "server-only";

import type { Prisma, ProductStatus } from "@/generated/prisma/client";
import { db, type DbClient } from "@/server/db";
import { ConflictError, NotFoundError } from "@/server/errors";
import { money } from "@/lib/money";
import { attributesText, buildVariantSku, isValidSku, normalizeBaseSku } from "@/lib/sku";
import { combinationSignature, generateVariantCombinations, type AttributeSelection } from "@/lib/variants";

export type ProductListFilters = {
  search?: string;
  status?: string;
  categoryId?: string;
  brandId?: string;
  page: number;
  pageSize: number;
  storeId: string;
};

export async function listProducts(filters: ProductListFilters) {
  const where: Prisma.ProductWhereInput = {
    ...(filters.status ? { status: filters.status as ProductStatus } : {}),
    ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(filters.brandId ? { brandId: filters.brandId } : {}),
    ...(filters.search
      ? {
          OR: [
            { name: { contains: filters.search } },
            { baseSku: { contains: filters.search } },
            { variants: { some: { sku: { contains: filters.search } } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        name: true,
        baseSku: true,
        status: true,
        defaultPrice: true,
        category: { select: { name: true } },
        brand: { select: { name: true } },
        images: { where: { isPrimary: true }, take: 1, select: { url: true } },
        variants: {
          orderBy: { sku: "asc" },
          select: {
            id: true,
            sku: true,
            price: true,
            isActive: true,
            attributesText: true,
            imageUrl: true,
            balances: {
              where: { storeId: filters.storeId },
              select: { onHand: true, reserved: true, courierCustody: true },
            },
          },
        },
      },
    }),
  ]);

  return { rows, total };
}

export async function productFormOptions() {
  const [categories, brands, attributes] = await Promise.all([
    db.category.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.brand.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.attribute.findMany({
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        name: true,
        code: true,
        values: { orderBy: { sortOrder: "asc" }, select: { id: true, value: true } },
      },
    }),
  ]);
  return { categories, brands, attributes };
}

export async function getProductDetail(productId: string, _storeId: string) {
  const product = await db.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      name: true,
      baseSku: true,
      description: true,
      status: true,
      defaultPrice: true,
      priceSource: true,
      categoryId: true,
      brandId: true,
      category: { select: { name: true } },
      brand: { select: { name: true } },
      images: { orderBy: { sortOrder: "asc" } },
      attributes: {
        orderBy: { sortOrder: "asc" },
        select: {
          attributeId: true,
          attribute: { select: { name: true } },
          values: { select: { attributeValueId: true, attributeValue: { select: { value: true } } } },
        },
      },
      variants: {
        orderBy: { sku: "asc" },
        select: {
          id: true,
          sku: true,
          price: true,
          barcode: true,
          imageUrl: true,
          isActive: true,
          avgCost: true,
          attributesText: true,
          attributeValues: {
            select: {
              attributeId: true,
              attributeName: true,
              valueSnapshot: true,
              attributeValueId: true,
            },
          },
          balances: {
            select: {
              storeId: true,
              onHand: true,
              reserved: true,
              courierCustody: true,
              transferInTransit: true,
              returnInProgress: true,
              damaged: true,
              store: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  if (!product) throw new NotFoundError("Product");
  return product;
}

export type CreateProductInput = {
  name: string;
  baseSku: string;
  description?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  status?: ProductStatus;
  defaultPrice: string;
  priceSource?: "VARIANT" | "PRODUCT";
  imageUrl?: string | null;
  attributes: AttributeSelection[];
  variants: {
    valueIds: string[];
    sku?: string;
    price?: string | null;
    imageUrl?: string | null;
    isActive?: boolean;
  }[];
  createdById?: string | null;
};

/**
 * Creates a product, its attribute selection and its variant combinations.
 * `variants` carries per-combination overrides (removed combinations are absent,
 * manual SKUs and prices are respected).
 */
export async function createProduct(input: CreateProductInput) {
  const baseSku = normalizeBaseSku(input.baseSku);
  if (!baseSku) throw new ConflictError("Base SKU is required.");

  const existing = await db.product.findUnique({ where: { baseSku }, select: { id: true } });
  if (existing) throw new ConflictError(`Base SKU ${baseSku} is already used by another product.`);

  const generated = generateVariantCombinations(
    baseSku,
    input.attributes.map((attribute) => ({ ...attribute, values: attribute.values })),
  );

  const overrideBySignature = new Map<string, (typeof input.variants)[number]>();
  for (const override of input.variants) {
    overrideBySignature.set(combinationSignature(override.valueIds), override);
  }

  // An empty variant list means "create every generated combination".
  const selected =
    input.variants.length === 0
      ? generated
      : generated.filter((combination) => overrideBySignature.has(combination.signature));

  const variantsToCreate = (selected.length > 0 ? selected : generated).map((combination) => {
    const override = overrideBySignature.get(combination.signature);
    const sku = (override?.sku?.trim() || combination.sku).toUpperCase();
    if (!isValidSku(sku)) throw new ConflictError(`SKU "${sku}" is not valid. Use letters, numbers and hyphens.`);
    return { combination, override, sku };
  });

  const skus = variantsToCreate.map((entry) => entry.sku);
  if (new Set(skus).size !== skus.length) throw new ConflictError("Two variants resolve to the same SKU.");
  const clash = await db.productVariant.findMany({ where: { sku: { in: skus } }, select: { sku: true } });
  if (clash.length > 0) throw new ConflictError(`SKU already exists: ${clash.map((row) => row.sku).join(", ")}`);

  return db.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        name: input.name.trim(),
        baseSku,
        description: input.description ?? null,
        categoryId: input.categoryId || null,
        brandId: input.brandId || null,
        status: input.status ?? "ACTIVE",
        defaultPrice: money(input.defaultPrice),
        priceSource: input.priceSource ?? "VARIANT",
        searchText: `${input.name} ${baseSku}`,
        createdById: input.createdById ?? null,
        ...(input.imageUrl
          ? { images: { create: { url: input.imageUrl, isPrimary: true, sortOrder: 0 } } }
          : {}),
      },
    });

    for (const [index, attribute] of input.attributes.entries()) {
      if (attribute.values.length === 0) continue;
      const productAttribute = await tx.productAttribute.create({
        data: { productId: product.id, attributeId: attribute.attributeId, sortOrder: index },
      });
      await tx.productAttributeValue.createMany({
        data: attribute.values.map((value, valueIndex) => ({
          productAttributeId: productAttribute.id,
          attributeValueId: value.id,
          sortOrder: valueIndex,
        })),
      });
    }

    for (const entry of variantsToCreate) {
      const variant = await tx.productVariant.create({
        data: {
          productId: product.id,
          sku: entry.sku,
          price: entry.override?.price ? money(entry.override.price) : money(input.defaultPrice),
          imageUrl: entry.override?.imageUrl ?? input.imageUrl ?? null,
          isActive: entry.override?.isActive ?? true,
          attributesText: entry.combination.attributesText || null,
        },
      });
      if (entry.combination.attributes.length > 0) {
        await tx.variantAttributeValue.createMany({
          data: entry.combination.attributes.map((attribute) => ({
            variantId: variant.id,
            attributeId: attribute.attributeId,
            attributeValueId: attribute.attributeValueId,
            attributeName: attribute.attributeName,
            valueSnapshot: attribute.value,
          })),
        });
      }
    }

    return product;
  });
}

export async function updateProduct(
  productId: string,
  input: {
    name?: string;
    description?: string | null;
    categoryId?: string | null;
    brandId?: string | null;
    status?: ProductStatus;
    defaultPrice?: string;
    priceSource?: "VARIANT" | "PRODUCT";
  },
) {
  const product = await db.product.findUnique({ where: { id: productId }, select: { id: true, name: true, baseSku: true } });
  if (!product) throw new NotFoundError("Product");

  return db.product.update({
    where: { id: productId },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId || null } : {}),
      ...(input.brandId !== undefined ? { brandId: input.brandId || null } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.defaultPrice !== undefined ? { defaultPrice: money(input.defaultPrice) } : {}),
      ...(input.priceSource !== undefined ? { priceSource: input.priceSource } : {}),
      ...(input.name !== undefined ? { searchText: `${input.name} ${product.baseSku}` } : {}),
    },
  });
}

/**
 * Adds variants for newly introduced attribute values without touching existing
 * SKUs — a generated SKU is only produced for a signature that does not exist yet.
 */
export async function addMissingVariants(productId: string, variants: { sku: string; price?: string | null }[]) {
  const product = await db.product.findUnique({
    where: { id: productId },
    select: { baseSku: true, defaultPrice: true, variants: { select: { sku: true } } },
  });
  if (!product) throw new NotFoundError("Product");

  const existingSkus = new Set(product.variants.map((variant) => variant.sku));
  const additions = variants.filter((variant) => !existingSkus.has(variant.sku.toUpperCase()));
  if (additions.length === 0) return { created: 0 };

  const clash = await db.productVariant.findMany({
    where: { sku: { in: additions.map((variant) => variant.sku.toUpperCase()) } },
    select: { sku: true },
  });
  if (clash.length > 0) throw new ConflictError(`SKU already exists: ${clash.map((row) => row.sku).join(", ")}`);

  await db.productVariant.createMany({
    data: additions.map((variant) => ({
      productId,
      sku: variant.sku.toUpperCase(),
      price: money(variant.price ?? product.defaultPrice),
    })),
  });
  return { created: additions.length };
}

export async function updateVariant(
  variantId: string,
  input: {
    sku?: string;
    price?: string | null;
    barcode?: string | null;
    imageUrl?: string | null;
    isActive?: boolean;
  },
) {
  const variant = await db.productVariant.findUnique({ where: { id: variantId }, select: { id: true, sku: true } });
  if (!variant) throw new NotFoundError("Variant");

  if (input.sku && input.sku.toUpperCase() !== variant.sku) {
    const sku = input.sku.toUpperCase();
    if (!isValidSku(sku)) throw new ConflictError("SKU may only contain letters, numbers and hyphens.");
    const clash = await db.productVariant.findUnique({ where: { sku }, select: { id: true } });
    if (clash) throw new ConflictError(`SKU ${sku} is already in use.`);
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.productVariant.update({
      where: { id: variantId },
      data: {
        ...(input.sku ? { sku: input.sku.toUpperCase() } : {}),
        ...(input.price !== undefined ? { price: input.price === null ? null : money(input.price) } : {}),
        ...(input.barcode !== undefined ? { barcode: input.barcode || null } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl || null } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    // Keep the historical snapshot text in sync with the current display values only
    // for future sales; existing order items keep their own snapshot.
    const attributeRows = await tx.variantAttributeValue.findMany({
      where: { variantId },
      select: { attributeName: true, valueSnapshot: true },
    });
    if (attributeRows.length > 0) {
      await tx.productVariant.update({
        where: { id: variantId },
        data: {
          attributesText: attributesText(
            attributeRows.map((row) => ({ attributeName: row.attributeName, value: row.valueSnapshot })),
          ),
        },
      });
    }
    return updated;
  });
}

export async function generateVariantsForProduct(
  tx: DbClient,
  input: {
    productId: string;
    baseSku: string;
    defaultPrice: string;
    attributes: AttributeSelection[];
  },
): Promise<{ created: number }> {
  const generated = generateVariantCombinations(input.baseSku, input.attributes);
  const existing = await tx.productVariant.findMany({
    where: { productId: input.productId },
    select: { sku: true },
  });
  const existingSkus = new Set(existing.map((variant) => variant.sku));
  const toCreate = generated.filter((combination) => !existingSkus.has(combination.sku));
  if (toCreate.length === 0) return { created: 0 };

  for (const combination of toCreate) {
    const variant = await tx.productVariant.create({
      data: {
        productId: input.productId,
        sku: combination.sku,
        price: money(input.defaultPrice),
        attributesText: buildVariantSku(input.baseSku, []) === combination.sku ? null : combination.attributesText,
      },
    });
    if (combination.attributes.length > 0) {
      await tx.variantAttributeValue.createMany({
        data: combination.attributes.map((attribute) => ({
          variantId: variant.id,
          attributeId: attribute.attributeId,
          attributeValueId: attribute.attributeValueId,
          attributeName: attribute.attributeName,
          valueSnapshot: attribute.value,
        })),
      });
    }
  }
  return { created: toCreate.length };
}

export async function archiveProduct(productId: string) {
  const product = await db.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!product) throw new NotFoundError("Product");
  // Products are never hard-deleted: history and stock records depend on them.
  return db.$transaction([
    db.product.update({ where: { id: productId }, data: { status: "ARCHIVED" } }),
    db.productVariant.updateMany({ where: { productId }, data: { isActive: false } }),
  ]);
}

export async function productVariantHistory(variantId: string, storeId: string) {
  const [movements, variant] = await Promise.all([
    db.inventoryMovement.findMany({
      where: { variantId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        createdAt: true,
        type: true,
        quantity: true,
        onHandAfter: true,
        reservedAfter: true,
        referenceType: true,
        referenceId: true,
        note: true,
        unitCost: true,
        store: { select: { name: true } },
      },
    }),
    db.productVariant.findUnique({ where: { id: variantId }, select: { avgCost: true, sku: true } }),
  ]);

  const balance = await db.inventoryBalance.findUnique({
    where: { storeId_variantId: { storeId, variantId } },
  });

  return { movements, variant, balance };
}

/** Availability lookup used by the product picker (scoped to one store). */
export async function variantsForPicker(input: {
  storeId: string;
  search?: string;
  categoryId?: string;
  inStockOnly?: boolean;
  take?: number;
}) {
  const products = await db.product.findMany({
    where: {
      status: "ACTIVE",
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(input.search
        ? {
            OR: [
              { name: { contains: input.search } },
              { baseSku: { contains: input.search } },
              { variants: { some: { sku: { contains: input.search } } } },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
    take: input.take ?? 40,
    select: {
      id: true,
      name: true,
      baseSku: true,
      defaultPrice: true,
      category: { select: { id: true, name: true } },
      images: { where: { isPrimary: true }, take: 1, select: { url: true } },
      attributes: {
        orderBy: { sortOrder: "asc" },
        select: {
          attributeId: true,
          attribute: { select: { name: true } },
          values: {
            orderBy: { sortOrder: "asc" },
            select: { attributeValueId: true, attributeValue: { select: { value: true } } },
          },
        },
      },
      variants: {
        where: { isActive: true },
        orderBy: { sku: "asc" },
        select: {
          id: true,
          sku: true,
          price: true,
          imageUrl: true,
          attributesText: true,
          attributeValues: { select: { attributeId: true, attributeValueId: true } },
          balances: { where: { storeId: input.storeId }, select: { onHand: true, reserved: true } },
        },
      },
    },
  });

  return products
    .map((product) => ({
      ...product,
      variants: product.variants
        .map((variant) => {
          const balance = variant.balances[0];
          return {
            ...variant,
            available: balance ? balance.onHand - balance.reserved : 0,
          };
        })
        .filter((variant) => (input.inStockOnly ? variant.available > 0 : true)),
    }))
    .filter((product) => product.variants.length > 0);
}
