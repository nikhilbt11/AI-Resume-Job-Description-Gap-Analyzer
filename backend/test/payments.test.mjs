import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import mongoose from "mongoose";
import Razorpay from "razorpay";
import { createApp } from "../dist/app.js";
import { connectDatabase } from "../dist/database.js";
import { Transaction } from "../dist/models/transaction.model.js";
import { googleFixture } from "./google-fixture.mjs";

const mongo = process.env.PAYMENT_TEST_MONGO_URI;
const keySecret = "fake-razorpay-api-secret";
const webhookSecret = "fake-razorpay-webhook-secret";
const differentOrigin = "https://resume.example.test";
const sign = (secret, bytes) => createHmac("sha256", secret).update(bytes).digest("hex");

test("Razorpay can grant a captured order only once across delivery paths", { skip: !mongo }, async (t) => {
  const { clientId, credential } = googleFixture(t);
  const name = "resume_gap_payment_test_" + randomUUID().replaceAll("-", "");
  const uri = new URL(mongo);
  uri.pathname = "/" + name;
  const provider = new Map();
  let orderRequests = 0;
  t.mock.method(Razorpay.prototype, "addResources", function () {
    this.orders = {
      create: async ({ amount, currency }) => ({ id: "order_Test" + ++orderRequests, amount, currency }),
    };
    this.payments = { fetch: async (id) => provider.get(id) };
  });
  t.after(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await connectDatabase(uri.href);

  async function start() {
    const server = createApp(differentOrigin, {
      jwtSecret: "fake-local-test-jwt-secret-with-32-bytes",
      googleClientId: clientId,
      payments: { keyId: "rzp_test_example", keySecret, webhookSecret },
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    }));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    return async (path, options = {}) => {
      const { token, json, raw, signature, status = 200, origin } = options;
      const body = raw ?? (json ? JSON.stringify(json) : undefined);
      const response = await fetch(base + path, {
        method: body === undefined ? "GET" : "POST",
        body,
        headers: {
          ...(origin ? { Origin: origin } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(signature ? { "X-Razorpay-Signature": signature } : {}),
        },
      });
      const result = await response.json();
      assert.equal(response.status, status, path + " " + JSON.stringify(result));
      return { result, headers: response.headers };
    };
  }
  const api = await start();
  const secondApi = await start();
  const makeAccount = async (email) => (await api("/auth/google", {
    json: { idToken: credential(email) }, status: 201,
  })).result.data.token;
  const token = await makeAccount("buyer@example.test");
  const other = await makeAccount("other@example.test");
  const credits = async () => (await api("/auth/me", { token })).result.data.credits;
  const history = async (owner) => (await api("/payments/history", { token: owner })).result.data;
  const newOrder = async (packId) => (await api("/payments/create-order", {
    token, json: { packId, amount: 1, credits: 999, currency: "USD" }, status: 201,
  })).result.data;
  const proof = (payment) => ({
    razorpay_order_id: payment.order_id, razorpay_payment_id: payment.id,
    razorpay_signature: sign(keySecret, payment.order_id + "|" + payment.id),
  });
  const capture = (payment, event = "payment.captured") => {
    const raw = JSON.stringify({ event, payload: { payment: { entity: payment } } }, null, 2) + "\n";
    return { raw, signature: sign(webhookSecret, raw) };
  };
  const paymentFor = (order, id) => ({
    id, order_id: order.orderId, amount: order.amount, currency: "INR",
    captured: true, status: "captured", amount_refunded: 0,
  });

  const packs = await api("/payments/packs", { origin: differentOrigin });
  assert.deepEqual(packs.result.data.map(({ id, name }) => [id, name]), [
    ["quick_apply", "Quick Apply"], ["job_hunt", "Job Hunt Pack"], ["career_sprint", "Career Sprint"],
  ]);
  assert.deepEqual(packs.result.data.map(({ amount, credits }) => [amount, credits]), [[4900, 2], [9900, 6], [19900, 15]]);
  assert.equal(packs.result.data[1].badge, "Most Popular");
  assert.equal(packs.result.data[2].badge, "Best Value");
  assert.equal(packs.result.data[1].subtitle, "Save 33% per resume");
  assert.equal(packs.headers.get("access-control-allow-origin"), differentOrigin);
  assert.equal((await api("/payments/packs", { origin: "http://localhost:3000" })).headers.get("access-control-allow-origin"), "http://localhost:3000");
  assert.equal((await api("/payments/packs", { origin: "https://other.example.test" })).headers.get("access-control-allow-origin"), null);
  await api("/payments/create-order", { json: { packId: "quick_apply" }, status: 401 });
  await api("/payments/create-order", { token, json: { packId: "invalid" }, status: 400 });
  const order = await newOrder("job_hunt");
  assert.equal(order.amount, 9900);
  assert.equal(order.pack.credits, 6);
  assert.equal((await history(token))[0].status, "created");
  assert.deepEqual(await history(other), []);
  const payment = paymentFor(order, "pay_TestFirst");
  provider.set(payment.id, { ...payment, captured: false, status: "authorized" });

  await api("/payments/verify", { token: other, json: proof(payment), status: 404 });
  await api("/payments/verify", { token, json: { ...proof(payment), razorpay_signature: "00".repeat(32) }, status: 400 });
  assert.equal((await api("/payments/verify", { token, json: proof(payment), status: 409 })).result.code, "PAYMENT_PENDING");
  await api("/payments/webhook", { ...capture(payment, "payment.authorized") });
  await api("/payments/webhook", { ...capture(payment), raw: JSON.stringify(JSON.parse(capture(payment).raw)), status: 400 });
  await api("/payments/webhook", { ...capture({ ...payment, amount: 1 }), status: 409 });
  assert.equal(await credits(), 3);

  provider.set(payment.id, payment);
  await Promise.all(Array.from({ length: 12 }, (_, index) => index % 2
    ? secondApi("/payments/webhook", capture(payment))
    : api("/payments/verify", { token, json: proof(payment) })));
  assert.equal(await credits(), 9);
  assert.equal((await history(token))[0].status, "paid");

  const backupOrder = await newOrder("quick_apply");
  const backup = paymentFor(backupOrder, "pay_TestBackup");
  await secondApi("/payments/webhook", capture(backup));
  await api("/payments/verify", { token, json: proof(backup) });
  assert.equal(await credits(), 11);

  const interruptedOrder = await newOrder("quick_apply");
  const interrupted = paymentFor(interruptedOrder, "pay_TestInterrupted");
  const update = Transaction.updateOne;
  const simulated = t.mock.method(Transaction, "updateOne", async () => { throw new Error("Simulated restart after wallet write"); });
  try {
    await api("/payments/webhook", { ...capture(interrupted), status: 500 });
    assert.equal(await credits(), 13);
    assert.equal((await history(token))[0].status, "created");
  } finally {
    simulated.mock.restore();
  }
  assert.equal(Transaction.updateOne, update);
  await secondApi("/payments/webhook", capture(interrupted));
  assert.equal((await history(token))[0].status, "paid");
  assert.equal(await credits(), 13);
});
