import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import mongoose from "mongoose";
import { createApp } from "../dist/app.js";
import { connectDatabase } from "../dist/database.js";
import { User } from "../dist/models/user.model.js";
import { signupEmail } from "../dist/services/signup-email.js";
import { googleFixture } from "./google-fixture.mjs";

test("Gmail aliases normalize to a mailbox and disposable subdomains are blocked", () => {
  assert.equal(signupEmail("Example.Name+signup@googlemail.com").canonicalEmail, "examplename@gmail.com");
  assert.equal(signupEmail("Example.Name+signup@example.org").canonicalEmail, "example.name+signup@example.org");
  assert.equal(signupEmail("example@inbox.mailinator.com").disposable, true);
  assert.equal(signupEmail("example@notmailinator.com").disposable, false);
  assert.equal(signupEmail("+signup@gmail.com").canonicalEmail, undefined);
});

const mongo = process.env.AUTH_TEST_MONGO_URI;

test("signup cap is atomic across devices, IPs, and API instances", { skip: !mongo }, async (t) => {
  const name = "resume_gap_signup_test_" + randomUUID().replaceAll("-", "");
  const uri = new URL(mongo);
  uri.pathname = "/" + name;
  const servers = [];
  const { clientId, credential } = googleFixture(t);
  t.after(async () => {
    for (const server of servers) {
      await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    }
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await mongoose.connect(uri.href);
  await User.collection.insertMany([
    { email: "old.mail+1@gmail.com", name: "Existing A", credits: 1 },
    { email: "oldmail+2@googlemail.com", name: "Existing B", credits: 2 },
  ]);
  await mongoose.disconnect();
  await connectDatabase(uri.href);

  for (let i = 0; i < 2; i++) {
    const server = createApp("http://localhost:3000", {
      jwtSecret: "test-signup-jwt-secret-with-more-than-32-bytes", googleClientId: clientId, trustProxyHops: 1,
    }).listen(0, "127.0.0.1");
    servers.push(server);
    await once(server, "listening");
  }
  let instance = 0;
  async function call(path, { email, ip = "192.0.2.20", device, token } = {}) {
    const port = servers[instance++ % servers.length].address().port;
    const response = await fetch("http://127.0.0.1:" + port + "/api/auth/" + path, {
      method: email ? "POST" : "GET",
      headers: {
        "X-Forwarded-For": ip,
        ...(email ? { "Content-Type": "application/json" } : {}),
        ...(device ? { "X-Device-Id": device } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: email ? JSON.stringify({ idToken: credential(email) }) : undefined,
    });
    return { status: response.status, body: await response.json() };
  }
  assert.equal((await call("google", { email: "a@inbox.yopmail.com" })).body.code, "DISPOSABLE_EMAIL");
  const migrated = await call("google", { email: "oldmail+fresh@gmail.com" });
  assert.equal(migrated.status, 200);
  assert.equal(migrated.body.data.user.credits, 1);

  const duplicates = await Promise.all(["new.mail+first@gmail.com", "newmail+second@googlemail.com"].map((email) =>
    call("google", { email, ip: "192.0.2.21" })));
  assert.deepEqual(duplicates.map(({ status }) => status).sort(), [201, 409]);
  const spare = await call("google", { email: "spare@example.test", ip: "192.0.2.21" });
  assert.equal(spare.body.data.user.credits, 3);

  const sameIp = await Promise.all(Array.from({ length: 5 }, (_, index) =>
    call("google", { email: "ip" + index + "@example.test", ip: "192.0.2.22", device: randomUUID() })));
  assert.ok(sameIp.every(({ status }) => status === 201));
  assert.deepEqual(sameIp.map(({ body }) => body.data.user.credits).sort(), [0, 0, 0, 3, 3]);
  const capped = sameIp.find(({ body }) => body.data.user.credits === 0).body;
  assert.equal(capped.message, "Free trial credits already claimed on this device. Purchase a credit pack to continue.");
  const me = await call("me", { token: capped.data.token });
  assert.equal(me.body.data.freeTrialCapped, true);
  assert.equal(me.body.data.credits, 0);
  for (const key of ["canonicalEmail", "signupIp", "deviceId"]) assert.ok(!(key in me.body.data));

  const device = randomUUID();
  const sameDevice = await Promise.all(Array.from({ length: 5 }, (_, index) =>
    call("google", { email: "device" + index + "@example.test", ip: "192.0.2." + (30 + index), device })));
  assert.ok(sameDevice.every(({ status }) => status === 201));
  assert.deepEqual(sameDevice.map(({ body }) => body.data.user.credits).sort(), [0, 0, 0, 3, 3]);
  const zeroCreditIp = sameDevice.findIndex(({ body }) => body.data.user.credits === 0);
  const unspentIp = await call("google", { email: "fresh@example.test", ip: "192.0.2." + (30 + zeroCreditIp) });
  assert.equal(unspentIp.body.data.user.credits, 3);
});
