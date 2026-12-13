import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { baseUrl, call, registerUser } from "./helpers.ts";

// A fake OCR service, so these tests are fast and do not need Python or PaddleOCR.
// `nextReply` sets what it answers; `received` counts the files it got.
let nextReply: { status: number; body: unknown } = { status: 200, body: {} };
let received = 0;
const fakeOcr = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    received++;
    res.writeHead(nextReply.status, { "content-type": "application/json" });
    res.end(JSON.stringify(nextReply.body));
  });
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("fake jpeg")]);
const GOOD_OCR = {
  pages: 1,
  lines: [],
  fields: { merchantName: "Circle K", billDate: "2026-11-20", totalAmount: "60000", currency: "VND" },
  parseStatus: "complete",
};

async function upload(cookie: string, body: Buffer, contentType = "image/jpeg") {
  const res = await fetch(`${baseUrl}/api/bills/upload`, {
    method: "POST",
    headers: { cookie, "content-type": contentType },
    body: new Uint8Array(body),
  });
  return { status: res.status, body: await res.json() };
}

const storedFiles = () => {
  const dir = process.env.UPLOAD_DIR!;
  return existsSync(dir) ? readdirSync(dir) : [];
};

describe("uploads", () => {
  before(async () => {
    fakeOcr.listen(0);
    await once(fakeOcr, "listening");
    process.env.OCR_SERVICE_URL = `http://127.0.0.1:${(fakeOcr.address() as AddressInfo).port}`;
  });

  after(() => {
    fakeOcr.close();
  });

  test("upload creates a REVIEW_REQUIRED draft with OCR suggestions", async () => {
    nextReply = { status: 200, body: GOOD_OCR };
    const user = await registerUser();
    const res = await upload(user.cookie, JPEG);
    assert.equal(res.status, 201);
    assert.equal(res.body.status, "REVIEW_REQUIRED");
    assert.equal(res.body.merchantName, "Circle K");
    assert.equal(res.body.billDate, "2026-11-20");
    assert.equal(res.body.totalAmount, "60000");
    assert.equal(res.body.currency, "VND");
    assert.equal(res.body.parseStatus, "complete");
    assert.equal(res.body.hasFile, true);
    assert.equal(res.body.imageKey, undefined); // internal file name is not exposed
  });

  test("invalid OCR suggestions are dropped, not stored", async () => {
    nextReply = {
      status: 200,
      body: {
        ...GOOD_OCR,
        fields: { merchantName: "Shop", billDate: "2026-13-45", totalAmount: "-5", currency: "Rp" },
      },
    };
    const user = await registerUser();
    const res = await upload(user.cookie, JPEG);
    assert.equal(res.status, 201);
    assert.equal(res.body.merchantName, "Shop");
    assert.equal(res.body.billDate, null);
    assert.equal(res.body.totalAmount, null);
    assert.equal(res.body.currency, null);
  });

  test("OCR service errors still save the file as a FAILED bill", async () => {
    nextReply = { status: 500, body: { detail: "boom" } };
    const user = await registerUser();
    const res = await upload(user.cookie, JPEG);
    assert.equal(res.status, 201);
    assert.equal(res.body.status, "FAILED");
    assert.equal(res.body.totalAmount, null);
    assert.equal(res.body.parseStatus, null);
    assert.equal(res.body.hasFile, true);
  });

  test("OCR service down still saves the file as a FAILED bill", async () => {
    // Open and close a server to get a port where nothing listens: the connection is refused.
    const closed = createServer().listen(0);
    await once(closed, "listening");
    const port = (closed.address() as AddressInfo).port;
    closed.close();
    const realUrl = process.env.OCR_SERVICE_URL;
    process.env.OCR_SERVICE_URL = `http://127.0.0.1:${port}`;
    try {
      const user = await registerUser();
      const res = await upload(user.cookie, JPEG);
      assert.equal(res.status, 201);
      assert.equal(res.body.status, "FAILED");
    } finally {
      process.env.OCR_SERVICE_URL = realUrl;
    }
  });

  test("rejects files that are not JPG, PNG or PDF, whatever the header says", async () => {
    const user = await registerUser();
    const filesBefore = storedFiles().length;
    const ocrCallsBefore = received;
    for (const body of [Buffer.from("GIF89a fake"), Buffer.from("<html>"), Buffer.alloc(0)]) {
      const res = await upload(user.cookie, body, "image/jpeg");
      assert.equal(res.status, 415);
    }
    assert.equal(storedFiles().length, filesBefore); // nothing saved
    assert.equal(received, ocrCallsBefore); // OCR never called
  });

  test("rejects files over 10 MB with 413", async () => {
    const user = await registerUser();
    const tooBig = Buffer.concat([JPEG, Buffer.alloc(10 * 1024 * 1024)]);
    const res = await upload(user.cookie, tooBig);
    assert.equal(res.status, 413);
  });

  test("upload requires login", async () => {
    const res = await upload("", JPEG);
    assert.equal(res.status, 401);
  });

  test("only the owner can download the file", async () => {
    nextReply = { status: 200, body: GOOD_OCR };
    const alice = await registerUser();
    const bob = await registerUser();
    const bill = (await upload(alice.cookie, JPEG)).body;
    const url = `${baseUrl}/api/bills/${bill.id}/file`;

    const own = await fetch(url, { headers: { cookie: alice.cookie } });
    assert.equal(own.status, 200);
    assert.equal(own.headers.get("content-type"), "image/jpeg");
    assert.equal(own.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(Buffer.from(await own.arrayBuffer()), JPEG);

    const other = await fetch(url, { headers: { cookie: bob.cookie } });
    assert.equal(other.status, 404);
  });

  test("confirm turns a draft into a CONFIRMED bill, once", async () => {
    nextReply = { status: 200, body: GOOD_OCR };
    const user = await registerUser();
    const draft = (await upload(user.cookie, JPEG)).body;
    const reviewed = {
      merchantName: "Circle K Le Loi",
      billDate: "2026-11-20",
      totalAmount: "65000",
      currency: "VND",
      items: [{ itemName: "Coffee", lineTotal: "65000" }],
    };

    const confirm = await call("POST", `/api/bills/${draft.id}/confirm`, {
      cookie: user.cookie,
      body: reviewed,
    });
    assert.equal(confirm.status, 200);
    assert.equal(confirm.body.status, "CONFIRMED");
    assert.equal(confirm.body.merchantName, "Circle K Le Loi");
    assert.equal(confirm.body.totalAmount, "65000");
    assert.equal(confirm.body.items.length, 1);

    const again = await call("POST", `/api/bills/${draft.id}/confirm`, {
      cookie: user.cookie,
      body: reviewed,
    });
    assert.equal(again.status, 409);
  });

  test("confirm requires complete, valid data", async () => {
    nextReply = { status: 500, body: {} };
    const user = await registerUser();
    const draft = (await upload(user.cookie, JPEG)).body; // FAILED, all fields empty
    const res = await call("POST", `/api/bills/${draft.id}/confirm`, {
      cookie: user.cookie,
      body: { merchantName: "Shop" },
    });
    assert.equal(res.status, 400);
    const still = await call("GET", `/api/bills/${draft.id}`, { cookie: user.cookie });
    assert.equal(still.body.status, "FAILED");
  });

  test("another user cannot confirm my draft", async () => {
    nextReply = { status: 200, body: GOOD_OCR };
    const alice = await registerUser();
    const bob = await registerUser();
    const draft = (await upload(alice.cookie, JPEG)).body;
    const res = await call("POST", `/api/bills/${draft.id}/confirm`, {
      cookie: bob.cookie,
      body: { merchantName: "x", billDate: "2026-11-20", totalAmount: "1", currency: "VND" },
    });
    assert.equal(res.status, 404);
  });

  test("export leaves out drafts until they are confirmed", async () => {
    nextReply = { status: 200, body: GOOD_OCR };
    const user = await registerUser();
    const draft = (await upload(user.cookie, JPEG)).body;
    const exportRows = async () => {
      const res = await fetch(`${baseUrl}/api/bills/export`, { headers: { cookie: user.cookie } });
      return (await res.text()).trim().split("\r\n").length - 1; // minus the header
    };
    assert.equal(await exportRows(), 0);

    await call("POST", `/api/bills/${draft.id}/confirm`, {
      cookie: user.cookie,
      body: { merchantName: "Circle K", billDate: "2026-11-20", totalAmount: "60000", currency: "VND" },
    });
    assert.equal(await exportRows(), 1);
  });

  test("full flow: a receipt counts only after confirm, follows edits, and disappears on delete", async () => {
    nextReply = { status: 200, body: GOOD_OCR };
    const user = await registerUser();
    const monthTotal = async () => {
      const res = await call("GET", "/api/dashboard/summary?month=2026-11", { cookie: user.cookie });
      return res.body.totals.find((t: { currency: string }) => t.currency === "VND")?.total ?? null;
    };
    const exportLines = async () => {
      const res = await fetch(`${baseUrl}/api/bills/export`, { headers: { cookie: user.cookie } });
      return (await res.text()).trim().split("\r\n").length - 1;
    };
    const listed = async (status: string) =>
      (await call("GET", `/api/bills?status=${status}`, { cookie: user.cookie })).body.length;

    // 1. Upload: a draft, visible under "draft" but not counted anywhere.
    const draft = (await upload(user.cookie, JPEG)).body;
    assert.equal(await listed("draft"), 1);
    assert.equal(await listed("confirmed"), 0);
    assert.equal(await monthTotal(), null);
    assert.equal(await exportLines(), 0);

    // 2. Confirm with a corrected total: now counted with the user's value, not the OCR one.
    const confirmed = await call("POST", `/api/bills/${draft.id}/confirm`, {
      cookie: user.cookie,
      body: { merchantName: "Circle K", billDate: "2026-11-20", totalAmount: "65000", currency: "VND" },
    });
    assert.equal(confirmed.status, 200);
    assert.equal(await listed("draft"), 0);
    assert.equal(await listed("confirmed"), 1);
    assert.equal(await monthTotal(), "65000");
    assert.equal(await exportLines(), 1);

    // 3. Edit the total: the dashboard follows.
    await call("PATCH", `/api/bills/${draft.id}`, { cookie: user.cookie, body: { totalAmount: "70000" } });
    assert.equal(await monthTotal(), "70000");

    // 4. Move it to another month: it leaves November.
    await call("PATCH", `/api/bills/${draft.id}`, { cookie: user.cookie, body: { billDate: "2026-12-01" } });
    assert.equal(await monthTotal(), null);

    // 5. Delete: gone from the list, the export and the file store.
    assert.equal((await call("DELETE", `/api/bills/${draft.id}`, { cookie: user.cookie })).status, 204);
    assert.equal(await listed("confirmed"), 0);
    assert.equal(await exportLines(), 0);
  });

  test("deleting a bill deletes its file", async () => {
    nextReply = { status: 200, body: GOOD_OCR };
    const user = await registerUser();
    const filesBefore = storedFiles().length;
    const draft = (await upload(user.cookie, JPEG)).body;
    assert.equal(storedFiles().length, filesBefore + 1);
    const res = await call("DELETE", `/api/bills/${draft.id}`, { cookie: user.cookie });
    assert.equal(res.status, 204);
    assert.equal(storedFiles().length, filesBefore);
  });
});
