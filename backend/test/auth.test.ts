import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { call, registerUser, uniqueEmail } from "./helpers.ts";

describe("auth", () => {
  test("register sets a safe session cookie and normalizes the email", async () => {
    const email = uniqueEmail();
    const res = await call("POST", "/api/auth/register", {
      body: { email: `  ${email.toUpperCase()}  `, password: "password-123" },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.email, email);
    assert.equal(res.body.passwordHash, undefined);
    const cookie = res.setCookie[0];
    assert.match(cookie, /^session=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
  });

  test("register rejects a duplicate email with 409", async () => {
    const user = await registerUser();
    const res = await call("POST", "/api/auth/register", {
      body: { email: user.email, password: "password-123" },
    });
    assert.equal(res.status, 409);
  });

  test("register validates input and never echoes the password", async () => {
    const res = await call("POST", "/api/auth/register", {
      body: { email: "not-an-email", password: "short" },
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.email);
    assert.ok(res.body.fields.password);
    assert.doesNotMatch(JSON.stringify(res.body), /short/);
  });

  test("login gives the same 401 for a wrong password and an unknown email", async () => {
    const user = await registerUser();
    const wrongPassword = await call("POST", "/api/auth/login", {
      body: { email: user.email, password: "wrong-password" },
    });
    const unknownEmail = await call("POST", "/api/auth/login", {
      body: { email: uniqueEmail(), password: "wrong-password" },
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.deepEqual(wrongPassword.body, unknownEmail.body);
  });

  test("login with correct credentials returns a working session", async () => {
    const user = await registerUser();
    const login = await call("POST", "/api/auth/login", {
      body: { email: user.email, password: user.password },
    });
    assert.equal(login.status, 200);
    const cookie = login.setCookie[0].split(";")[0];
    const me = await call("GET", "/api/auth/me", { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.id, user.id);
  });

  test("logout revokes the token on the server", async () => {
    const user = await registerUser();
    const logout = await call("POST", "/api/auth/logout", { cookie: user.cookie });
    assert.equal(logout.status, 204);
    // Re-sending the old token (as a stolen cookie would) must fail.
    const me = await call("GET", "/api/auth/me", { cookie: user.cookie });
    assert.equal(me.status, 401);
  });

  test("me without a valid cookie returns 401", async () => {
    assert.equal((await call("GET", "/api/auth/me")).status, 401);
    assert.equal((await call("GET", "/api/auth/me", { cookie: "session=garbage" })).status, 401);
  });
});
