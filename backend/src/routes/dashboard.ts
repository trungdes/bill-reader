import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { requireAuth } from "../middleware/require-auth.ts";

const TREND_MONTHS = 6;

const querySchema = z.object({
  // Defaults to the current month (UTC).
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Must be a month in YYYY-MM format")
    .default(() => new Date().toISOString().slice(0, 7)),
});

// "2026-11" moved by `delta` months, e.g. ("2026-01", -1) -> "2025-12".
function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, m - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

type CategoryTotal = {
  categoryId: number | null;
  name: string;
  total: Prisma.Decimal;
  billCount: number;
};

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

// Spending summary. Only CONFIRMED bills count: OCR drafts nobody has checked are not data.
// Totals are kept per currency: adding VND and USD together would be meaningless, and there is
// no exchange rate. Sums are done on DECIMAL values, so there is no float rounding.
dashboardRouter.get("/summary", async (req, res) => {
  const { month } = querySchema.parse(req.query);
  const userId = req.user!.id;
  const monthStart = `${month}-01`;
  const nextMonthStart = `${shiftMonth(month, 1)}-01`;

  const [groups, categories] = await Promise.all([
    prisma.bill.groupBy({
      by: ["currency", "categoryId"],
      where: {
        userId,
        status: "CONFIRMED",
        currency: { not: null },
        totalAmount: { not: null },
        billDate: {
          gte: new Date(`${monthStart}T00:00:00Z`),
          lt: new Date(`${nextMonthStart}T00:00:00Z`), // the whole last day is included
        },
      },
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    prisma.category.findMany({ select: { id: true, name: true } }),
  ]);
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));

  // Group the (currency, category) rows by currency.
  const byCurrency = new Map<string, { total: Prisma.Decimal; billCount: number; byCategory: CategoryTotal[] }>();
  for (const group of groups) {
    const currency = group.currency!;
    const sum = group._sum.totalAmount ?? new Prisma.Decimal(0);
    const entry = byCurrency.get(currency) ?? { total: new Prisma.Decimal(0), billCount: 0, byCategory: [] };
    entry.total = entry.total.plus(sum);
    entry.billCount += group._count._all;
    entry.byCategory.push({
      categoryId: group.categoryId,
      name: group.categoryId === null ? "Uncategorized" : (categoryName.get(group.categoryId) ?? "Unknown"),
      total: sum,
      billCount: group._count._all,
    });
    byCurrency.set(currency, entry);
  }

  const totals = [...byCurrency.entries()]
    .sort(([, a], [, b]) => b.billCount - a.billCount) // the currency used most comes first
    .map(([currency, entry]) => ({
      currency,
      total: entry.total.toString(),
      billCount: entry.billCount,
      byCategory: entry.byCategory
        .sort((a, b) => b.total.comparedTo(a.total)) // largest category first
        .map((c) => ({ ...c, total: c.total.toString() })),
    }));

  // Trend: totals of the last 6 months, ending with the selected one. Grouping by month needs
  // SQL; $queryRaw sends every ${value} as a query parameter, never as part of the SQL text,
  // so it cannot be used for SQL injection.
  const trendStart = `${shiftMonth(month, -(TREND_MONTHS - 1))}-01`;
  const rows = await prisma.$queryRaw<{ month: string; currency: string; total: string; billCount: number }[]>`
    SELECT to_char("billDate", 'YYYY-MM') AS month,
           currency,
           SUM("totalAmount")::text AS total,
           COUNT(*)::int AS "billCount"
    FROM "Bill"
    WHERE "userId" = ${userId}
      AND status = 'CONFIRMED'
      AND currency IS NOT NULL
      AND "totalAmount" IS NOT NULL
      AND "billDate" >= ${trendStart}::date
      AND "billDate" < ${nextMonthStart}::date
    GROUP BY 1, 2
    ORDER BY 1, 2`;

  res.json({
    month,
    totals,
    // Every month to show; months without bills have no row in `trend`.
    trendMonths: Array.from({ length: TREND_MONTHS }, (_, i) => shiftMonth(month, i - (TREND_MONTHS - 1))),
    // "0.30" from SQL becomes "0.3", the same format as everywhere else in the API.
    trend: rows.map((row) => ({ ...row, total: new Prisma.Decimal(row.total).toString() })),
  });
});
