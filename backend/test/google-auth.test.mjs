import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../dist/app.js";
import { connectDatabase } from "../dist/database.js";
import { User } from "../dist/models/user.model.js";

const mongo = process.env.AUTH_TEST_MONGO_URI;
const audience = "fixture.apps.googleusercontent.com";
const password = "FixturePassword123";
const picture = "https://lh3.googleusercontent.com/photo";

test("Google verifies signed credentials, links the existing wallet, and respects welcome limits", { skip: !mongo }, async (t) => {
  const name = "resume_gap_google_test_" + randomUUID().replaceAll("-", "");
  const uri = new URL(mongo);
  uri.pathname = "/" + name;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const forged = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  // Keep the library's signature, issuer, audience, and expiry checks in the test.
  t.mock.method(OAuth2Client.prototype, "getFederatedSignonCertsAsync", async () => ({
    certs: { fixture: publicKey.export({ type: "spki", format: "pem" }) },
    format: "PEM",
  }));
  const signed = (email, sub, options = {}) => jwt.sign(
    { email, sub, email_verified: options.verified ?? true, name: "Google Fixture", picture },
    options.key ?? privateKey,
    { algorithm: "RS256", keyid: "fixture", issuer: "https://accounts.google.com",
      audience: options.audience ?? audience, expiresIn: options.expiresIn ?? 600 },
  );

  await connectDatabase(uri.href);
  const server = createApp("http://localhost:3000", {
    jwtSecret: "test-local-jwt-secret-for-google-auth",
    googleClientId: audience,
    trustProxyHops: 1,
  }).listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api/auth/";
  const device = randomUUID();
  async function call(route, data, { expected = 200, token, ip = "192.0.2.21" } = {}) {
    const response = await fetch(base + route, {
      method: data ? "POST" : "GET",
      headers: {
        "X-Forwarded-For": ip, "X-Device-Id": device,
        ...(data ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const body = await response.json();
    assert.equal(response.status, expected, route + " " + body.message);
    return body;
  }

  for (const options of [{ verified: false }, { audience: "another-client" }, { key: forged }, { expiresIn: -600 }]) {
    await call("google", { idToken: signed("invalid@example.test", "invalid-sub", options) }, { expected: 401 });
  }
  assert.equal(await User.countDocuments(), 0);
  const { data: existing } = await call("register", { name: "Existing", email: "old.user+local@gmail.com", password }, { expected: 201 });
  await User.updateOne({ _id: existing.user.id }, { $set: { credits: 11 } });
  const existingToken = signed("olduser@gmail.com", "existing-sub");
  assert.equal((await call("google", { idToken: existingToken }, { expected: 409 })).code, "GOOGLE_LINK_CONFIRMATION");
  await call("google", { idToken: existingToken, password: "WrongPassword123" }, { expected: 401 });
  const { data: linked } = await call("google", { idToken: existingToken, password });
  assert.equal(linked.user.id, existing.user.id);
  assert.equal(linked.user.credits, 11);
  assert.equal(linked.user.avatarUrl, picture);
  assert.equal((await call("google", { idToken: existingToken })).data.user.id, existing.user.id);
  assert.equal((await call("login", { email: existing.user.email, password })).data.user.id, existing.user.id);
  await call("google", { idToken: signed("olduser@gmail.com", "other-sub"), password }, { expected: 409 });

  const { data: newcomer } = await call("google", { idToken: signed("newuser@gmail.com", "new-sub") }, { expected: 201 });
  assert.equal(newcomer.user.credits, 3);
  const newRecord = await User.findById(newcomer.user.id).select("+passwordHash +googleId").lean();
  assert.equal(newRecord.authProvider, "google");
  assert.equal(newRecord.passwordHash, undefined);
  assert.equal(newRecord.googleId, "new-sub");
  assert.equal((await call("me", undefined, { token: newcomer.token })).data.avatarUrl, picture);
  await call("login", { email: newcomer.user.email, password }, { expected: 401 });

  const { data: capped } = await call("google", { idToken: signed("capped@gmail.com", "capped-sub") },
    { expected: 201, ip: "192.0.2.22" });
  assert.equal(capped.user.credits, 0);
  assert.equal(capped.user.freeTrialCapped, true);
  assert.equal(await User.countDocuments(), 3);
});
