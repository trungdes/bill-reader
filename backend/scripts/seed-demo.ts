// Creates a demo account with six months of bills, for screenshots and for trying the app.
//
//   npm run seed:demo                                             (local development)
//   docker compose --profile app exec backend npm run seed:demo   (Docker)
//
// Running it again deletes and recreates only the demo account; other accounts are never
// touched. The demo password is public (README), so never run this on a server people use.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { hashPassword } from "../src/auth/password.ts";
import { prisma } from "../src/db.ts";
import { removeUpload, saveUpload } from "../src/lib/uploads.ts";

const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "demo-password";

type Item = [name: string, quantity: string, unitPrice: string, lineTotal: string];
type DemoBill = {
  monthsAgo: number;
  day: number;
  merchant: string;
  category: string | null;
  total: string;
  currency?: string;
  items?: Item[];
};

// Amounts are decimal strings, like everywhere else in the app.
const BILLS: DemoBill[] = [
  { monthsAgo: 0, day: 2, merchant: "Phở Hòa Pasteur", category: "Food & Drink", total: "185000",
    items: [["Phở bò tái", "2", "75000", "150000"], ["Trà đá", "2", "5000", "10000"], ["Quẩy", "5", "5000", "25000"]] },
  { monthsAgo: 0, day: 3, merchant: "Grab", category: "Transport", total: "42000" },
  { monthsAgo: 0, day: 5, merchant: "Circle K", category: "Food & Drink", total: "56000",
    items: [["Nước suối", "2", "8000", "16000"], ["Bánh mì", "1", "40000", "40000"]] },
  { monthsAgo: 0, day: 6, merchant: "EVN HCMC", category: "Utilities", total: "684000" },
  { monthsAgo: 0, day: 8, merchant: "Pharmacity", category: "Health", total: "127500" },
  { monthsAgo: 0, day: 9, merchant: "Spotify", category: "Entertainment", total: "5.99", currency: "USD" },
  { monthsAgo: 1, day: 4, merchant: "Bánh Mì Huỳnh Hoa", category: "Food & Drink", total: "68000" },
  { monthsAgo: 1, day: 9, merchant: "Uniqlo", category: "Shopping", total: "489000" },
  { monthsAgo: 1, day: 14, merchant: "Grab", category: "Transport", total: "38000" },
  { monthsAgo: 1, day: 20, merchant: "CGV Cinemas", category: "Entertainment", total: "190000" },
  { monthsAgo: 1, day: 26, merchant: "EVN HCMC", category: "Utilities", total: "712000" },
  { monthsAgo: 2, day: 3, merchant: "Highlands Coffee", category: "Food & Drink", total: "87000" },
  { monthsAgo: 2, day: 11, merchant: "Co.op Mart", category: "Food & Drink", total: "356000" },
  { monthsAgo: 2, day: 18, merchant: "Be", category: "Transport", total: "51000" },
  { monthsAgo: 2, day: 27, merchant: "EVN HCMC", category: "Utilities", total: "655000" },
  { monthsAgo: 3, day: 7, merchant: "Tiki", category: "Shopping", total: "1250000" },
  { monthsAgo: 3, day: 21, merchant: "Phở Hòa Pasteur", category: "Food & Drink", total: "95000" },
  { monthsAgo: 4, day: 12, merchant: "Long Châu Pharmacy", category: "Health", total: "243000" },
  { monthsAgo: 4, day: 25, merchant: "Grab", category: "Transport", total: "64000" },
  { monthsAgo: 5, day: 16, merchant: "Co.op Mart", category: "Food & Drink", total: "412000" },
  { monthsAgo: 5, day: 30, merchant: "Parking", category: null, total: "10000" },
];

// Two receipts waiting for review. The suggested fields are what the real OCR service and
// parser read from these images (checked when the images were made); they are stored
// directly so the demo works without the OCR service running.
const DRAFTS = [
  { file: "receipt-coffee.png", merchant: "HIGHLANDS COFFEE", date: "2026-12-10", total: "87000" },
  { file: "receipt-grocery.png", merchant: "CO.OP MART", date: "2026-12-11", total: "120500" },
];

// A date in the month `monthsAgo` months before now (UTC), clamped to that month's last day.
function dateInMonth(monthsAgo: number, day: number): Date {
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  // In the current month, stay on or before today so no bill is in the future.
  const maxDay = monthsAgo === 0 ? Math.min(lastDay, now.getUTCDate()) : lastDay;
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, maxDay)));
}

async function main() {
  // Remove the previous demo account: its files first, then the user (bills, items and
  // sessions are deleted with it by the database's cascade rules).
  const old = await prisma.user.findUnique({
    where: { email: DEMO_EMAIL },
    select: { id: true, bills: { select: { imageKey: true } } },
  });
  if (old) {
    for (const bill of old.bills) {
      if (bill.imageKey) await removeUpload(bill.imageKey);
    }
    await prisma.user.delete({ where: { id: old.id } });
  }

  const categories = new Map(
    (await prisma.category.findMany()).map((category) => [category.name, category.id]),
  );
  const user = await prisma.user.create({
    data: { email: DEMO_EMAIL, passwordHash: await hashPassword(DEMO_PASSWORD) },
  });

  for (const bill of BILLS) {
    await prisma.bill.create({
      data: {
        userId: user.id,
        status: "CONFIRMED",
        merchantName: bill.merchant,
        billDate: dateInMonth(bill.monthsAgo, bill.day),
        totalAmount: bill.total,
        currency: bill.currency ?? "VND",
        categoryId: bill.category ? categories.get(bill.category) : null,
        items: {
          create: (bill.items ?? []).map(([itemName, quantity, unitPrice, lineTotal], position) => ({
            itemName,
            quantity,
            unitPrice,
            lineTotal,
            position,
          })),
        },
      },
    });
  }

  const demoDir = path.resolve(import.meta.dirname, "../demo");
  for (const draft of DRAFTS) {
    const imageKey = await saveUpload(await readFile(path.join(demoDir, draft.file)), "png");
    await prisma.bill.create({
      data: {
        userId: user.id,
        status: "REVIEW_REQUIRED",
        imageKey,
        merchantName: draft.merchant,
        billDate: new Date(`${draft.date}T00:00:00Z`),
        totalAmount: draft.total,
        currency: "VND",
      },
    });
  }

  console.log(
    `Demo account ready: ${DEMO_EMAIL} with ${BILLS.length} confirmed bills and ` +
      `${DRAFTS.length} drafts to review. The password is in the README.`,
  );
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
