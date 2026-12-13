import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { baseUrl, call, registerUser } from "./helpers.ts";

const validBill = {
  merchantName: "Circle K",
  billDate: "2026-11-20",
  totalAmount: "125000.00",
  currency: "VND",
  items: [{ itemName: "Coffee", quantity: "2", unitPrice: "25000", lineTotal: "50000" }],
};

async function createBill(cookie: string, body: object = validBill) {
  const res = await call("POST", "/api/bills", { cookie, body });
  assert.equal(res.status, 201);
  return res.body;
}

describe("bills", () => {
  let categoryId: number;
  let categoryName: string;

  before(async () => {
    const categories = await call("GET", "/api/categories");
    categoryId = categories.body[0].id;
    categoryName = categories.body[0].name;
  });

  test("all bill routes require login", async () => {
    assert.equal((await call("GET", "/api/bills")).status, 401);
    assert.equal((await call("POST", "/api/bills", { body: validBill })).status, 401);
  });

  test("create stores a CONFIRMED bill and ignores client-sent status and userId", async () => {
    const user = await registerUser();
    const other = await registerUser();
    const bill = await createBill(user.cookie, {
      ...validBill,
      currency: "vnd",
      categoryId,
      status: "PROCESSING",
      userId: other.id,
    });
    assert.equal(bill.status, "CONFIRMED");
    assert.equal(bill.currency, "VND");
    assert.equal(bill.billDate, "2026-11-20");
    assert.equal(bill.category.id, categoryId);
    assert.equal(bill.items.length, 1);
    assert.equal(bill.userId, undefined);
    // The bill belongs to the logged-in user, not to the userId in the body.
    assert.equal((await call("GET", "/api/bills", { cookie: other.cookie })).body.length, 0);
  });

  test("money is stored exactly, without float rounding", async () => {
    const user = await registerUser();
    const bill = await createBill(user.cookie, {
      ...validBill,
      totalAmount: "0.1",
      items: [{ itemName: "Gum", lineTotal: "0.05" }],
    });
    assert.equal(bill.totalAmount, "0.1");
    assert.equal(bill.items[0].lineTotal, "0.05");
  });

  test("create rejects invalid input with 400", async () => {
    const user = await registerUser();
    const res = await call("POST", "/api/bills", {
      cookie: user.cookie,
      body: { merchantName: "", billDate: "2026-13-40", totalAmount: 12.5, currency: "VN" },
    });
    assert.equal(res.status, 400);
    for (const field of ["merchantName", "billDate", "totalAmount", "currency"]) {
      assert.ok(res.body.fields[field], `expected an error for ${field}`);
    }
    const unknownCategory = await call("POST", "/api/bills", {
      cookie: user.cookie,
      body: { ...validBill, categoryId: 999999 },
    });
    assert.equal(unknownCategory.status, 400);
  });

  test("users only see their own bills", async () => {
    const alice = await registerUser();
    const bob = await registerUser();
    await createBill(alice.cookie, { ...validBill, billDate: "2026-10-01" });
    await createBill(alice.cookie, { ...validBill, billDate: "2026-11-01" });
    await createBill(bob.cookie);

    const list = await call("GET", "/api/bills", { cookie: alice.cookie });
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 2);
    // Newest bill date first; the list does not include items.
    assert.deepEqual(
      list.body.map((b: { billDate: string }) => b.billDate),
      ["2026-11-01", "2026-10-01"],
    );
    assert.equal(list.body[0].items, undefined);
  });

  test("another user gets 404 on read, update, and delete, and the bill is unchanged", async () => {
    const alice = await registerUser();
    const bob = await registerUser();
    const bill = await createBill(alice.cookie);
    const path = `/api/bills/${bill.id}`;

    assert.equal((await call("GET", path, { cookie: bob.cookie })).status, 404);
    const patch = await call("PATCH", path, { cookie: bob.cookie, body: { merchantName: "pwned" } });
    assert.equal(patch.status, 404);
    assert.equal((await call("DELETE", path, { cookie: bob.cookie })).status, 404);

    const after = await call("GET", path, { cookie: alice.cookie });
    assert.equal(after.status, 200);
    assert.equal(after.body.merchantName, "Circle K");
    assert.equal(after.body.items.length, 1);
  });

  test("patch updates fields and replaces the item list", async () => {
    const user = await registerUser();
    const bill = await createBill(user.cookie);
    const res = await call("PATCH", `/api/bills/${bill.id}`, {
      cookie: user.cookie,
      body: { merchantName: "Circle K Q1", items: [{ itemName: "Water", lineTotal: "10000" }] },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.merchantName, "Circle K Q1");
    assert.equal(res.body.totalAmount, "125000");
    assert.deepEqual(
      res.body.items.map((i: { itemName: string }) => i.itemName),
      ["Water"],
    );
  });

  test("list filters by shop name, dates, category and status", async () => {
    const user = await registerUser();
    const other = await registerUser();
    await createBill(user.cookie, { ...validBill, merchantName: "Phở Hòa", billDate: "2026-10-15", categoryId });
    await createBill(user.cookie, { ...validBill, merchantName: "Circle K", billDate: "2026-11-01" });
    await createBill(user.cookie, { ...validBill, merchantName: "Circle K", billDate: "2026-11-30" });
    await createBill(other.cookie, { ...validBill, merchantName: "Circle K", billDate: "2026-11-10" });

    const names = async (query: string) => {
      const res = await call("GET", `/api/bills?${query}`, { cookie: user.cookie });
      assert.equal(res.status, 200);
      return res.body.map((b: { merchantName: string; billDate: string }) => `${b.merchantName} ${b.billDate}`);
    };

    // Case-insensitive, part of the name; another user's "Circle K" never appears.
    assert.deepEqual(await names("q=circle"), ["Circle K 2026-11-30", "Circle K 2026-11-01"]);
    // Both ends of the date range are included.
    assert.deepEqual(await names("from=2026-11-01&to=2026-11-30"), [
      "Circle K 2026-11-30",
      "Circle K 2026-11-01",
    ]);
    assert.deepEqual(await names(`categoryId=${categoryId}`), ["Phở Hòa 2026-10-15"]);
    assert.equal((await names("status=confirmed")).length, 3);
    assert.equal((await names("status=draft")).length, 0);
    assert.equal((await names("q=nothing-matches")).length, 0);
  });

  test("list rejects invalid filters with 400", async () => {
    const user = await registerUser();
    for (const query of ["from=2026-13-01", "status=paid", "categoryId=abc"]) {
      const res = await call("GET", `/api/bills?${query}`, { cookie: user.cookie });
      assert.equal(res.status, 400, query);
    }
  });

  test("export returns the user's confirmed bills as safe CSV", async () => {
    const user = await registerUser();
    const other = await registerUser();
    await createBill(user.cookie, {
      ...validBill,
      merchantName: "=HYPERLINK(\"http://evil.example\")",
      billDate: "2026-11-02",
    });
    await createBill(user.cookie, {
      ...validBill,
      merchantName: 'Phở "Hòa", Pasteur',
      billDate: "2026-11-01",
      totalAmount: "0.1",
      categoryId,
    });
    await createBill(user.cookie, { ...validBill, merchantName: "Old", billDate: "2026-09-01" });
    await createBill(other.cookie, { ...validBill, merchantName: "Not mine", billDate: "2026-11-05" });

    const res = await fetch(`${baseUrl}/api/bills/export?from=2026-11-01`, {
      headers: { cookie: user.cookie },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^text\/csv; charset=utf-8/);
    assert.match(res.headers.get("content-disposition") ?? "", /^attachment; filename="bills-\d{4}-\d{2}-\d{2}\.csv"$/);

    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]); // UTF-8 byte order mark
    const lines = new TextDecoder().decode(bytes.slice(3)).split("\r\n");
    assert.deepEqual(lines, [
      "date,merchant,category,total,currency,items",
      // Formula prefixed with ', and quoted because it contains quotes.
      `2026-11-02,"'=HYPERLINK(""http://evil.example"")",,125000,VND,1`,
      // Comma and quotes escaped; exact decimal "0.1", never 0.1000000001.
      `2026-11-01,"Phở ""Hòa"", Pasteur",${categoryName},0.1,VND,1`,
      "",
    ]);
  });

  test("export requires login", async () => {
    const res = await fetch(`${baseUrl}/api/bills/export`);
    assert.equal(res.status, 401);
  });

  test("items keep the order they were sent in", async () => {
    const user = await registerUser();
    // Six items: a random order would match by chance only once in 720 runs.
    const names = ["Pho", "Iced tea", "Quay", "Spring rolls", "Water", "Dessert"];
    const bill = await createBill(user.cookie, {
      ...validBill,
      items: names.map((itemName) => ({ itemName })),
    });
    const read = await call("GET", `/api/bills/${bill.id}`, { cookie: user.cookie });
    assert.deepEqual(
      read.body.items.map((i: { itemName: string }) => i.itemName),
      names,
    );

    const reversed = [...names].reverse();
    const patched = await call("PATCH", `/api/bills/${bill.id}`, {
      cookie: user.cookie,
      body: { items: reversed.map((itemName) => ({ itemName })) },
    });
    assert.deepEqual(
      patched.body.items.map((i: { itemName: string }) => i.itemName),
      reversed,
    );
  });

  test("delete removes the bill, then it is 404", async () => {
    const user = await registerUser();
    const bill = await createBill(user.cookie);
    const path = `/api/bills/${bill.id}`;
    assert.equal((await call("DELETE", path, { cookie: user.cookie })).status, 204);
    assert.equal((await call("GET", path, { cookie: user.cookie })).status, 404);
    assert.equal((await call("DELETE", path, { cookie: user.cookie })).status, 404);
  });

  test("unknown bill id returns 404", async () => {
    const user = await registerUser();
    const res = await call("GET", "/api/bills/not-a-real-id", { cookie: user.cookie });
    assert.equal(res.status, 404);
  });
});
