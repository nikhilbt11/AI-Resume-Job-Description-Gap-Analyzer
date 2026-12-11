import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { createApp } from "../dist/app.js";
import { connectDatabase } from "../dist/database.js";
import { User } from "../dist/models/user.model.js";
import { signupEmail } from "../dist/services/signup-email.js";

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
  const password = "SamplePassword123";
  t.after(async () => {
    for (const server of servers) {
      await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    }
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await mongoose.connect(uri.href);
  const passwordHash = await bcrypt.hash(password, 4);
  await User.collection.insertMany([
    { email: "old.mail+1@gmail.com", name: "Existing A", credits: 1, passwordHash },
    { email: "oldmail+2@googlemail.com", name: "Existing B", credits: 2, passwordHash },
  ]);
  await mongoose.disconnect();
  await connectDatabase(uri.href);

  for (let i = 0; i < 2; i++) {
    const server = createApp("http://localhost:3000", {
      jwtSecret: "test-signup-jwt-secret-with-more-than-32-bytes", trustProxyHops: 1,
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
      body: email ? JSON.stringify({ email, password, name: "Sample User" }) : undefined,
    });
    return { status: response.status, body: await response.json() };
  }
  assert.equal((await call("register", { email: "a@inbox.yopmail.com" })).body.code, "DISPOSABLE_EMAIL");
  assert.equal((await call("register", { email: "oldmail+fresh@gmail.com" })).status, 409);
  assert.equal((await call("login", { email: "oldmail+2@googlemail.com" })).body.data.user.credits, 2);

  const duplicates = await Promise.all(["new.mail+first@gmail.com", "newmail+second@googlemail.com"].map((email) =>
    call("register", { email, ip: "192.0.2.21" })));
  assert.deepEqual(duplicates.map(({ status }) => status).sort(), [201, 409]);
  const spare = await call("register", { email: "spare@example.test", ip: "192.0.2.21" });
  assert.equal(spare.body.data.user.credits, 3);

  const sameIp = await Promise.all(Array.from({ length: 5 }, (_, index) =>
    call("register", { email: "ip" + index + "@example.test", ip: "192.0.2.22", device: randomUUID() })));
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
    call("register", { email: "device" + index + "@example.test", ip: "192.0.2." + (30 + index), device })));
  assert.ok(sameDevice.every(({ status }) => status === 201));
  assert.deepEqual(sameDevice.map(({ body }) => body.data.user.credits).sort(), [0, 0, 0, 3, 3]);
  const zeroCreditIp = sameDevice.findIndex(({ body }) => body.data.user.credits === 0);
  const unspentIp = await call("register", { email: "fresh@example.test", ip: "192.0.2." + (30 + zeroCreditIp) });
  assert.equal(unspentIp.body.data.user.credits, 3);
});
