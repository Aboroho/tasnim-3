"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireActionActor } from "@/server/auth/guards";
import { toActionError, type ActionState, ValidationError } from "@/server/errors";
import { archiveProduct, createProduct, updateProduct, updateVariant } from "@/server/services/catalog";

const productSchema = z.object({
  name: z.string().trim().min(2, "Product name is required.").max(160),
  baseSku: z.string().trim().min(2, "Base SKU is required.").max(40),
  description: z.string().trim().max(2000).optional().nullable(),
  categoryId: z.string().optional().nullable(),
  brandId: z.string().optional().nullable(),
  defaultPrice: z.coerce.string().min(1, "Price is required."),
  status: z.enum(["DRAFT", "ACTIVE", "INACTIVE"]).optional(),
  imageUrl: z.string().trim().url("Enter a valid image URL.").optional().nullable().or(z.literal("")),
  attributes: z
    .array(
      z.object({
        attributeId: z.string().min(1),
        attributeName: z.string().min(1),
        values: z.array(z.object({ id: z.string().min(1), value: z.string().min(1) })).min(1),
      }),
    )
    .default([]),
  variants: z
    .array(
      z.object({
        valueIds: z.array(z.string()).default([]),
        sku: z.string().trim().optional(),
        price: z.union([z.string(), z.number()]).optional().nullable(),
        imageUrl: z.string().optional().nullable(),
        isActive: z.boolean().optional(),
      }),
    )
    .default([]),
});

export async function createProductAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let productId: string;
  try {
    const { userId } = await requireActionActor("products.create");
    const raw = formData.get("payload");
    if (typeof raw !== "string") throw new ValidationError("Product details were not submitted.");
    const parsed = productSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      throw new ValidationError("Please check the product details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
    }
    const data = parsed.data;
    const product = await createProduct({
      name: data.name,
      baseSku: data.baseSku,
      description: data.description ?? null,
      categoryId: data.categoryId ?? null,
      brandId: data.brandId ?? null,
      defaultPrice: data.defaultPrice,
      status: data.status ?? "ACTIVE",
      imageUrl: data.imageUrl || null,
      attributes: data.attributes,
      variants: data.variants.map((variant) => ({
        valueIds: variant.valueIds,
        sku: variant.sku,
        price: variant.price === null || variant.price === undefined ? null : String(variant.price),
        imageUrl: variant.imageUrl ?? null,
        isActive: variant.isActive,
      })),
      createdById: userId,
    });
    productId = product.id;
  } catch (error) {
    return toActionError(error);
  }
  revalidatePath("/products");
  redirect(`/products/${productId}`);
}

export async function updateProductAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireActionActor("products.update");
    const productId = String(formData.get("productId") ?? "");
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(160),
        description: z.string().max(2000).optional().nullable(),
        categoryId: z.string().optional().nullable(),
        brandId: z.string().optional().nullable(),
        defaultPrice: z.coerce.string().min(1),
        status: z.enum(["DRAFT", "ACTIVE", "INACTIVE"]),
      })
      .safeParse({
        name: formData.get("name"),
        description: formData.get("description"),
        categoryId: formData.get("categoryId") || null,
        brandId: formData.get("brandId") || null,
        defaultPrice: formData.get("defaultPrice"),
        status: formData.get("status"),
      });
    if (!parsed.success) throw new ValidationError("Please check the product details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
    await updateProduct(productId, {
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      categoryId: parsed.data.categoryId ?? null,
      brandId: parsed.data.brandId ?? null,
      defaultPrice: parsed.data.defaultPrice,
      status: parsed.data.status,
    });
    revalidatePath("/products");
    revalidatePath(`/products/${productId}`);
    return { ok: true, data: undefined, message: "Product updated." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateVariantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { userId } = await requireActionActor("variants.update");
    const variantId = String(formData.get("variantId") ?? "");
    const productId = String(formData.get("productId") ?? "");
    const parsed = z
      .object({
        sku: z.string().trim().min(2).max(64),
        price: z.union([z.string(), z.number()]).optional().nullable(),
        barcode: z.string().trim().max(64).optional().nullable(),
        imageUrl: z.string().trim().max(500).optional().nullable(),
        isActive: z.coerce.boolean(),
      })
      .safeParse({
        sku: formData.get("sku"),
        price: formData.get("price") || null,
        barcode: formData.get("barcode") || null,
        imageUrl: formData.get("imageUrl") || null,
        isActive: formData.get("isActive") === "on" || formData.get("isActive") === "true",
      });
    if (!parsed.success) throw new ValidationError("Check the variant details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
    await updateVariant(variantId, {
      sku: parsed.data.sku,
      price: parsed.data.price === null ? null : String(parsed.data.price),
      barcode: parsed.data.barcode ?? null,
      imageUrl: parsed.data.imageUrl ?? null,
      isActive: parsed.data.isActive,
    });
    revalidatePath(`/products/${productId}`);
    void userId;
    return { ok: true, data: undefined, message: "Variant saved." };
  } catch (error) {
    return toActionError(error);
  }
}

export async function archiveProductAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireActionActor("products.archive");
    const productId = String(formData.get("productId") ?? "");
    await archiveProduct(productId);
    revalidatePath("/products");
    revalidatePath(`/products/${productId}`);
    return { ok: true, data: undefined, message: "Product archived. History is preserved." };
  } catch (error) {
    return toActionError(error);
  }
}
