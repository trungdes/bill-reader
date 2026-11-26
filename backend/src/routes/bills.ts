import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { HttpError } from "../lib/http-error.ts";
import { requireAuth } from "../middleware/require-auth.ts";

// Money and quantities travel as strings ("125000.00"), never JSON numbers: JSON numbers are
// floats in JavaScript, and 0.1 + 0.2 !== 0.3. Prisma stores them as exact DECIMAL values.
const money = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Must be a non-negative amount with up to 2 decimals");
const quantity = z
  .string()
  .regex(/^\d{1,7}(\.\d{1,3})?$/, "Must be a number with up to 3 decimals")
  .refine((value) => Number(value) > 0, "Must be greater than 0");

const itemSchema = z.object({
  itemName: z.string().trim().min(1, "Item name is required").max(200),
  quantity: quantity.nullish(),
  unitPrice: money.nullish(),
  lineTotal: money.nullish(),
});

// Unknown keys (for example `status` or `userId`) are dropped, so clients cannot set them.
const billSchema = z.object({
  merchantName: z.string().trim().min(1, "Merchant name is required").max(200),
  // "2026-11-20" is stored as a date without time, so no time zone can move it to another day.
  billDate: z.iso
    .date("Must be a date in YYYY-MM-DD format")
    .transform((d) => new Date(`${d}T00:00:00Z`)),
  totalAmount: money,
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.string().regex(/^[A-Z]{3}$/, "Must be a 3-letter ISO currency code")),
  categoryId: z.number().int().positive().nullish(),
  items: z.array(itemSchema).max(200).optional(),
});

// PATCH: every field optional. If `items` is sent, it replaces the whole item list.
const billUpdateSchema = billSchema.partial();

const listInclude = { category: { select: { id: true, name: true } } } as const;
const detailInclude = { ...listInclude, items: { orderBy: { id: "asc" } } } as const;

// Response shape: hide `userId`, send `billDate` as "YYYY-MM-DD".
function toApi<T extends { userId: string; billDate: Date | null }>(bill: T) {
  const { userId: _userId, billDate, ...rest } = bill;
  return { ...rest, billDate: billDate ? billDate.toISOString().slice(0, 10) : null };
}

// Prisma error codes: P2025 = record to update not found, P2003 = foreign key failed.
function isPrismaError(err: unknown, code: string) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;
}

export const billsRouter = Router();
billsRouter.use(requireAuth);

// Ownership rule: every query filters by `userId: req.user.id`. A bill owned by someone else
// looks exactly like a missing bill (404), so ids of other users' bills are never confirmed.

billsRouter.get("/", async (req, res) => {
  const bills = await prisma.bill.findMany({
    where: { userId: req.user!.id },
    orderBy: [{ billDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    include: listInclude,
  });
  res.json(bills.map(toApi));
});

billsRouter.post("/", async (req, res) => {
  const { items, ...data } = billSchema.parse(req.body);
  try {
    const bill = await prisma.bill.create({
      data: {
        ...data,
        userId: req.user!.id,
        // Reviewed data from the user: this endpoint never stores unreviewed OCR output.
        status: "CONFIRMED",
        items: items ? { create: items } : undefined,
      },
      include: detailInclude,
    });
    res.status(201).json(toApi(bill));
  } catch (err) {
    if (isPrismaError(err, "P2003")) {
      throw new HttpError(400, "Unknown category");
    }
    throw err;
  }
});

billsRouter.get("/:id", async (req, res) => {
  const bill = await prisma.bill.findFirst({
    where: { id: req.params.id, userId: req.user!.id },
    include: detailInclude,
  });
  if (!bill) {
    throw new HttpError(404, "Bill not found");
  }
  res.json(toApi(bill));
});

billsRouter.patch("/:id", async (req, res) => {
  const { items, ...data } = billUpdateSchema.parse(req.body);
  try {
    // `where` has both id and userId: Prisma updates only if this user owns the bill.
    // The item replacement runs in the same database transaction as the bill update.
    const bill = await prisma.bill.update({
      where: { id: req.params.id, userId: req.user!.id },
      data: {
        ...data,
        items: items ? { deleteMany: {}, create: items } : undefined,
      },
      include: detailInclude,
    });
    res.json(toApi(bill));
  } catch (err) {
    if (isPrismaError(err, "P2025")) {
      throw new HttpError(404, "Bill not found");
    }
    if (isPrismaError(err, "P2003")) {
      throw new HttpError(400, "Unknown category");
    }
    throw err;
  }
});

billsRouter.delete("/:id", async (req, res) => {
  const { count } = await prisma.bill.deleteMany({
    where: { id: req.params.id, userId: req.user!.id },
  });
  if (count === 0) {
    throw new HttpError(404, "Bill not found");
  }
  res.status(204).end();
});
