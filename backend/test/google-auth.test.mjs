import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import mongoose from "mongoose";
import { createApp } from "../dist/app.js";
import { connectDatabase } from "../dist/database.js";
import { User } from "../dist/models/user.model.js";
import { createAuth } from "../dist/middleware/auth.middleware.js";
import { googleFixture } from "./google-fixture.mjs";

const mongo = process.env.AUTH_TEST_MONGO_URI;
const jwtSecret = "test-local-jwt-secret-for-google-auth";

test("Google verifies signed credentials, links the existing wallet, and respects welcome limits", { skip: !mongo }, async (t) => {
  const name = "resume_gap_google_test_" + randomUUID().replaceAll("-", "");
  const uri = new URL(mongo);
  uri.pathname = "/" + name;
  const { clientId, picture, credential: signed } = googleFixture(t);
  const forged = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;

  await connectDatabase(uri.href);
  const server = createApp("http://localhost:3000", {
    jwtSecret,
    googleClientId: clientId,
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
  for (const route of ["register", "login"]) {
    assert.equal((await call(route, { email: "removed@example.test", password: "unused" }, { expected: 410 })).message,
      "Please sign in using Google");
  }
  const existing = await User.create({ name: "Existing", email: "old.user+local@gmail.com", canonicalEmail: "olduser@gmail.com",
    credits: 11, signupIp: "192.0.2.21", deviceId: device, trialIpSlot: 0, trialDeviceSlot: 0 });
  const existingToken = signed("olduser@gmail.com", "existing-sub");
  const { data: linked } = await call("google", { idToken: existingToken });
  assert.equal(linked.user.id, existing.id);
  assert.equal(linked.user.credits, 11);
  assert.equal(linked.user.avatarUrl, picture);
  assert.equal(linked.user.needsGoogleLink, undefined);
  assert.equal((await call("google", { idToken: existingToken })).data.user.id, existing.id);
  await call("google", { idToken: signed("olduser@gmail.com", "other-sub") }, { expected: 409 });

  const { data: newcomer } = await call("google", { idToken: signed("newuser@gmail.com", "new-sub") }, { expected: 201 });
  assert.equal(newcomer.user.credits, 3);
  const newRecord = await User.findById(newcomer.user.id).select("+googleId").lean();
  assert.equal(newRecord.authProvider, "google");
  assert.equal(newRecord.passwordHash, undefined);
  assert.equal(newRecord.googleId, "new-sub");
  assert.equal((await call("me", undefined, { token: newcomer.token })).data.avatarUrl, picture);

  const { data: capped } = await call("google", { idToken: signed("capped@gmail.com", "capped-sub") },
    { expected: 201, ip: "192.0.2.22" });
  assert.equal(capped.user.credits, 0);
  assert.equal(capped.user.freeTrialCapped, true);
  const external = await User.create({ name: "External", email: "legacy@example.test", canonicalEmail: "legacy@example.test", credits: 7 });
  const externalCredential = signed(external.email, "external-sub");
  assert.equal((await call("google", { idToken: externalCredential }, { expected: 409 })).code, "GOOGLE_LINK_SESSION_REQUIRED");
  const activeSession = createAuth(jwtSecret).tokenFor(external.id);
  assert.equal((await call("me", undefined, { token: activeSession })).data.needsGoogleLink, true);
  await call("google", { idToken: externalCredential }, { token: newcomer.token, expected: 409 });
  assert.equal((await call("google", { idToken: externalCredential }, { token: activeSession })).data.user.credits, 7);
  assert.equal((await call("google", { idToken: externalCredential })).data.user.id, external.id);
  assert.equal(await User.countDocuments(), 4);
});
