import express, { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { HttpError } from "../lib/http-error.ts";
import { runOcr } from "../lib/ocr.ts";
import {
  detectFileType,
  MAX_UPLOAD_BYTES,
  mimeType,
  removeUpload,
  saveUpload,
  uploadPath,
} from "../lib/uploads.ts";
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
const detailInclude = { ...listInclude, items: { orderBy: { position: "asc" } } } as const;

// Items keep the order the user entered them in.
function withPositions<T>(items: T[]) {
  return items.map((item, position) => ({ ...item, position }));
}

// Response shape: hide `userId` and the internal file name, send `billDate` as "YYYY-MM-DD".
function toApi<T extends { userId: string; billDate: Date | null; imageKey: string | null }>(
  bill: T,
) {
  const { userId: _userId, imageKey, billDate, ...rest } = bill;
  return {
    ...rest,
    billDate: billDate ? billDate.toISOString().slice(0, 10) : null,
    hasFile: imageKey !== null,
  };
}

// OCR suggestions pass the same validation as user input; an invalid value becomes null.
function suggest<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

// Prisma error codes: P2025 = record to update not found, P2003 = foreign key failed.
function isPrismaError(err: unknown, code: string) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;
}

export const billsRouter = Router();
billsRouter.use(requireAuth);

// Ownership rule: every query filters by `userId: req.user.id`. A bill owned by someone else
// looks exactly like a missing bill (404), so ids of other users' bills are never confirmed.

// Filters for the bill list (and later the CSV export). Every one is optional.
const filterSchema = z.object({
  q: z.string().trim().max(100).optional(), // part of the shop name, any case
  from: z.iso.date("Must be a date in YYYY-MM-DD format").optional(),
  to: z.iso.date("Must be a date in YYYY-MM-DD format").optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  status: z.enum(["draft", "confirmed"]).optional(),
});

// The ownership condition comes first and is always there; filters only narrow it further.
function filterWhere(userId: string, query: unknown): Prisma.BillWhereInput {
  const { q, from, to, categoryId, status } = filterSchema.parse(query);
  return {
    userId,
    ...(q && { merchantName: { contains: q, mode: "insensitive" } }),
    ...((from || to) && {
      billDate: {
        ...(from && { gte: new Date(`${from}T00:00:00Z`) }),
        ...(to && { lte: new Date(`${to}T00:00:00Z`) }), // both ends included
      },
    }),
    ...(categoryId && { categoryId }),
    ...(status === "confirmed" && { status: "CONFIRMED" }),
    ...(status === "draft" && { status: { in: ["PROCESSING", "REVIEW_REQUIRED", "FAILED"] } }),
  };
}

billsRouter.get("/", async (req, res) => {
  const bills = await prisma.bill.findMany({
    where: filterWhere(req.user!.id, req.query),
    orderBy: [{ billDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    include: listInclude,
  });
  res.json(bills.map(toApi));
});

// One CSV cell. Spreadsheet apps treat a cell starting with = + - @ (or a tab or carriage
// return) as a formula, which a shop name read from a receipt could abuse ("CSV injection"),
// so such cells get a leading apostrophe. Quotes, commas and line breaks are escaped.
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// CSV export with the same filters as the list. Only CONFIRMED bills: drafts nobody has
// checked are not exported as data. Must stay above the "/:id" routes.
billsRouter.get("/export", async (req, res) => {
  const bills = await prisma.bill.findMany({
    where: { AND: [filterWhere(req.user!.id, req.query), { status: "CONFIRMED" }] },
    orderBy: [{ billDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    include: { ...listInclude, _count: { select: { items: true } } },
  });

  const header = ["date", "merchant", "category", "total", "currency", "items"];
  const rows = bills.map((bill) => [
    bill.billDate ? bill.billDate.toISOString().slice(0, 10) : "",
    bill.merchantName ?? "",
    bill.category?.name ?? "",
    bill.totalAmount?.toString() ?? "", // exact decimal string, no float conversion
    bill.currency ?? "",
    String(bill._count.items),
  ]);
  // "﻿" (byte order mark) makes Excel read the file as UTF-8, so Vietnamese text shows
  // correctly. Lines end with \r\n, as the CSV standard (RFC 4180) says.
  const csv = "﻿" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";

  const today = new Date().toISOString().slice(0, 10);
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="bills-${today}.csv"`);
  res.send(csv);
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
        items: items ? { create: withPositions(items) } : undefined,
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

// Upload a receipt: the body is the raw file (JPG, PNG or PDF, max 10 MB). The file is saved,
// sent to the OCR service, and a draft bill is created from the suggested fields.
// The draft only becomes a real bill through POST /:id/confirm.
billsRouter.post(
  "/upload",
  express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }), // larger bodies get 413
  async (req, res) => {
    const data: unknown = req.body;
    const fileType = Buffer.isBuffer(data) ? detectFileType(data) : null;
    if (!Buffer.isBuffer(data) || !fileType) {
      throw new HttpError(415, "Only JPG, PNG and PDF files are supported");
    }

    const imageKey = await saveUpload(data, fileType.ext);
    const ocr = await runOcr(data); // null if the OCR service is unavailable
    const fields = ocr?.fields;
    try {
      const bill = await prisma.bill.create({
        data: {
          userId: req.user!.id,
          imageKey,
          status: ocr ? "REVIEW_REQUIRED" : "FAILED",
          merchantName: suggest(billSchema.shape.merchantName, fields?.merchantName),
          billDate: suggest(billSchema.shape.billDate, fields?.billDate),
          totalAmount: suggest(billSchema.shape.totalAmount, fields?.totalAmount),
          currency: suggest(billSchema.shape.currency, fields?.currency),
        },
        include: detailInclude,
      });
      res.status(201).json({ ...toApi(bill), parseStatus: ocr?.parseStatus ?? null });
    } catch (err) {
      await removeUpload(imageKey); // no bill row, so do not keep the file either
      throw err;
    }
  },
);

// Download the original receipt (for the review screen). Same ownership rule as everything else.
billsRouter.get("/:id/file", async (req, res, next) => {
  const bill = await prisma.bill.findFirst({
    where: { id: req.params.id, userId: req.user!.id },
    select: { imageKey: true },
  });
  if (!bill?.imageKey) {
    throw new HttpError(404, "File not found");
  }
  res.type(mimeType(bill.imageKey));
  res.set("X-Content-Type-Options", "nosniff"); // the browser must not guess another type
  res.sendFile(uploadPath(bill.imageKey), (err) => {
    if (err) next(new HttpError(404, "File not found"));
  });
});

// Turn a reviewed draft into a confirmed bill. The body is the same as POST /api/bills: the
// user's reviewed values, validated like manual input. This is the only way an OCR draft
// becomes data that the dashboard and export use.
billsRouter.post("/:id/confirm", async (req, res) => {
  const { items, ...data } = billSchema.parse(req.body);
  try {
    const bill = await prisma.bill.update({
      // Only the owner's drafts match; a confirmed bill cannot be confirmed again.
      where: {
        id: req.params.id,
        userId: req.user!.id,
        status: { in: ["REVIEW_REQUIRED", "FAILED"] },
      },
      data: {
        ...data,
        status: "CONFIRMED",
        items: { deleteMany: {}, create: withPositions(items ?? []) },
      },
      include: detailInclude,
    });
    res.json(toApi(bill));
  } catch (err) {
    if (isPrismaError(err, "P2025")) {
      const exists = await prisma.bill.findFirst({
        where: { id: req.params.id, userId: req.user!.id },
        select: { id: true },
      });
      throw exists
        ? new HttpError(409, "Bill is already confirmed")
        : new HttpError(404, "Bill not found");
    }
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
        items: items ? { deleteMany: {}, create: withPositions(items) } : undefined,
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
  let bill;
  try {
    bill = await prisma.bill.delete({
      where: { id: req.params.id, userId: req.user!.id },
      select: { imageKey: true },
    });
  } catch (err) {
    if (isPrismaError(err, "P2025")) {
      throw new HttpError(404, "Bill not found");
    }
    throw err;
  }
  if (bill.imageKey) {
    await removeUpload(bill.imageKey);
  }
  res.status(204).end();
});
