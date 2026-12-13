import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { prisma } from "../src/db.ts";
import { call, registerUser } from "./helpers.ts";

type Category = { id: number; name: string };

async function addBill(cookie: string, billDate: string, totalAmount: string, currency = "VND", categoryId?: number) {
  const res = await call("POST", "/api/bills", {
    cookie,
    body: { merchantName: "Shop", billDate, totalAmount, currency, categoryId },
  });
  assert.equal(res.status, 201);
}

describe("dashboard", () => {
  let food: Category;
  let transport: Category;

  before(async () => {
    const categories: Category[] = (await call("GET", "/api/categories")).body;
    food = categories.find((c) => c.name === "Food & Drink")!;
    transport = categories.find((c) => c.name === "Transport")!;
  });

  test("summary requires login and a valid month", async () => {
    assert.equal((await call("GET", "/api/dashboard/summary")).status, 401);
    const user = await registerUser();
    for (const month of ["2026-13", "2026-1", "november"]) {
      const res = await call("GET", `/api/dashboard/summary?month=${month}`, { cookie: user.cookie });
      assert.equal(res.status, 400, month);
    }
  });

  test("totals count only the user's confirmed bills in that month, per currency", async () => {
    const user = await registerUser();
    const other = await registerUser();
    await addBill(user.cookie, "2026-11-01", "100000", "VND", food.id); // first day: counted
    await addBill(user.cookie, "2026-11-30", "50000", "VND", food.id); // last day: counted
    await addBill(user.cookie, "2026-11-15", "30000", "VND", transport.id);
    await addBill(user.cookie, "2026-11-20", "7000", "VND"); // no category
    await addBill(user.cookie, "2026-11-10", "0.10", "USD");
    await addBill(user.cookie, "2026-11-11", "0.20", "USD");
    await addBill(user.cookie, "2026-12-01", "999999", "VND", food.id); // next month: not counted
    await addBill(user.cookie, "2026-10-31", "888888", "VND", food.id); // previous month: not counted
    await addBill(other.cookie, "2026-11-05", "777777", "VND", food.id); // someone else's
    // An OCR draft in the same month must not count until it is confirmed.
    await prisma.bill.create({
      data: {
        userId: user.id,
        status: "REVIEW_REQUIRED",
        merchantName: "Draft",
        billDate: new Date("2026-11-12T00:00:00Z"),
        totalAmount: "666666",
        currency: "VND",
      },
    });

    const res = await call("GET", "/api/dashboard/summary?month=2026-11", { cookie: user.cookie });
    assert.equal(res.status, 200);
    assert.equal(res.body.month, "2026-11");
    assert.deepEqual(res.body.totals, [
      {
        currency: "VND",
        total: "187000",
        billCount: 4,
        byCategory: [
          { categoryId: food.id, name: "Food & Drink", total: "150000", billCount: 2 },
          { categoryId: transport.id, name: "Transport", total: "30000", billCount: 1 },
          { categoryId: null, name: "Uncategorized", total: "7000", billCount: 1 },
        ],
      },
      {
        currency: "USD",
        total: "0.3", // exact: 0.1 + 0.2 is not 0.30000000000000004 here
        billCount: 2,
        byCategory: [{ categoryId: null, name: "Uncategorized", total: "0.3", billCount: 2 }],
      },
    ]);
  });

  test("trend covers the six months up to the selected one", async () => {
    const user = await registerUser();
    await addBill(user.cookie, "2026-01-15", "10"); // across the year boundary
    await addBill(user.cookie, "2026-03-01", "20");
    await addBill(user.cookie, "2026-03-31", "5");
    await addBill(user.cookie, "2026-06-30", "40");
    await addBill(user.cookie, "2025-12-31", "1000"); // seven months back: left out
    await addBill(user.cookie, "2026-07-01", "2000"); // after the selected month: left out

    const res = await call("GET", "/api/dashboard/summary?month=2026-06", { cookie: user.cookie });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.trendMonths, ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]);
    assert.deepEqual(res.body.trend, [
      { month: "2026-01", currency: "VND", total: "10", billCount: 1 },
      { month: "2026-03", currency: "VND", total: "25", billCount: 2 },
      { month: "2026-06", currency: "VND", total: "40", billCount: 1 },
    ]);
  });

  test("a month without bills returns empty totals", async () => {
    const user = await registerUser();
    const res = await call("GET", "/api/dashboard/summary?month=2020-02", { cookie: user.cookie });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.totals, []);
    assert.deepEqual(res.body.trend, []);
  });
});
