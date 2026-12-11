import { randomUUID } from "node:crypto";
import { json, raw, Router } from "express";
import { rateLimit } from "express-rate-limit";
import Razorpay from "razorpay";
import type { CheckoutOrder, Purchase } from "../../contracts/payments.js";
import { HttpError, type ApiResponse } from "../api.js";
import { creditPacks, findPack } from "../config/pricing.js";
import { requireDatabase } from "../database.js";
import type { Auth } from "../middleware/auth.middleware.js";
import { Transaction } from "../models/transaction.model.js";
import { checkCapturedPayment, fulfillPayment, orderIdPattern, paymentIdPattern, record, validSignature } from "../services/payment.service.js";

export type PaymentConfig = { keyId?: string; keySecret?: string; webhookSecret?: string };

async function razorpayRequest<T>(action: string, run: () => Promise<T>) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("Razorpay request timed out")), 8_000);
    });
    return await Promise.race([run(), deadline]);
  } catch (failure) {
    const error = record(failure);
    console.error("[payments] Razorpay request failed", { action, status: error?.statusCode });
    throw new HttpError(502, "Razorpay is temporarily unavailable. Try again shortly.", "PAYMENT_PROVIDER_UNAVAILABLE");
  } finally {
    clearTimeout(timeout);
  }
}

export function createPaymentRouter(auth: Auth, config: PaymentConfig = {}) {
  const router = Router();
  const { keyId, keySecret, webhookSecret } = config;
  const gateway = keyId && keySecret ? new Razorpay({ key_id: keyId, key_secret: keySecret }) : undefined;
  const limited = (limit: number) => rateLimit({
    windowMs: 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (_request, _response, next) => next(new HttpError(429, "Too many payment requests. Try again shortly.")),
  });
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  router.get("/packs", (_request, response) => {
    response.json({ success: true, message: "Credit packs loaded.", data: creditPacks });
  });

  router.post("/webhook", raw({ type: "application/json", limit: "128kb", inflate: false }), async (request, response) => {
    if (!webhookSecret) throw new HttpError(503, "Razorpay webhook verification is unavailable.");
    const body: unknown = request.body;
    if (!Buffer.isBuffer(body)) throw new HttpError(415, "Send the raw webhook as application/json.");
    if (!validSignature(webhookSecret, body, request.get("X-Razorpay-Signature"))) {
      throw new HttpError(400, "Invalid Razorpay webhook signature.");
    }
    let event: Record<string, unknown> | undefined;
    try {
      event = record(JSON.parse(body.toString("utf8")));
    } catch {
      throw new HttpError(400, "Invalid Razorpay webhook payload.");
    }
    if (!event || typeof event.event !== "string") throw new HttpError(400, "Invalid Razorpay webhook payload.");
    if (event.event === "payment.captured") {
      const payment = record(record(record(event.payload)?.payment)?.entity);
      if (!payment || typeof payment.id !== "string" || !paymentIdPattern.test(payment.id)) {
        throw new HttpError(400, "The capture event is missing its payment ID.");
      }
      if (typeof payment.order_id === "string" && orderIdPattern.test(payment.order_id)) {
        requireDatabase();
        const order = await Transaction.findOne({ razorpayOrderId: payment.order_id }).lean();
        if (order) {
          checkCapturedPayment(payment, order, payment.id);
          await fulfillPayment(order, payment.id);
        }
      }
    }
    response.json({ success: true, message: "Webhook received.", data: null } satisfies ApiResponse<null>);
  });

  router.post("/create-order", auth.requireAuthMiddleware, limited(12), json({ limit: "8kb" }), async (request, response) => {
    const userId = request.user!.id;
    const pack = findPack(record(request.body)?.packId);
    if (!pack) throw new HttpError(400, "Select a valid credit pack.");
    if (!gateway || !keyId) throw new HttpError(503, "Checkout is currently unavailable.", "PAYMENTS_UNAVAILABLE");
    requireDatabase();
    const order = await razorpayRequest("create order", () => gateway.orders.create({
      amount: pack.amount, currency: pack.currency, receipt: randomUUID(),
    }));
    if (!orderIdPattern.test(order.id) || Number(order.amount) !== pack.amount || order.currency !== pack.currency) {
      throw new HttpError(502, "Razorpay returned an unexpected order.");
    }
    await Transaction.create({
      userId, razorpayOrderId: order.id, amountInr: pack.amount / 100, creditsAdded: pack.credits, status: "created",
    });
    response.status(201).json({
      success: true, message: "Checkout order created.",
      data: { orderId: order.id, amount: pack.amount, currency: pack.currency, keyId, pack },
    } satisfies ApiResponse<CheckoutOrder>);
  });

  router.post("/verify", auth.requireAuthMiddleware, limited(30), json({ limit: "8kb" }), async (request, response) => {
    const body = record(request.body);
    const orderId = body?.razorpay_order_id;
    const paymentId = body?.razorpay_payment_id;
    if (typeof orderId !== "string" || !orderIdPattern.test(orderId) ||
        typeof paymentId !== "string" || !paymentIdPattern.test(paymentId)) {
      throw new HttpError(400, "Provide valid Razorpay order and payment IDs.");
    }
    if (!gateway || !keySecret) throw new HttpError(503, "Payment verification is currently unavailable.");
    requireDatabase();
    const order = await Transaction.findOne({ userId: request.user!.id, razorpayOrderId: orderId }).lean();
    if (!order) throw new HttpError(404, "This credit purchase could not be found.");
    if (!validSignature(keySecret, order.razorpayOrderId + "|" + paymentId, body?.razorpay_signature)) {
      throw new HttpError(400, "Invalid Razorpay payment signature.");
    }
    if (order.razorpayPaymentId !== paymentId || order.status !== "paid") {
      const payment = await razorpayRequest("fetch payment", () => gateway.payments.fetch(paymentId));
      checkCapturedPayment(payment, order, paymentId);
    }
    const credits = await fulfillPayment(order, paymentId);
    response.json({ success: true, message: "Payment confirmed.", data: { credits } } satisfies ApiResponse<{ credits: number }>);
  });

  router.get("/history", auth.requireAuthMiddleware, async (request, response) => {
    requireDatabase();
    const rows = await Transaction.find({ userId: request.user!.id }).sort({ createdAt: -1, _id: -1 }).lean();
    const purchases = rows.map((row): Purchase => ({
      orderId: row.razorpayOrderId, amount: Math.round(row.amountInr * 100), currency: "INR",
      credits: row.creditsAdded, status: row.status, createdAt: row.createdAt.toISOString(),
    }));
    response.json({ success: true, message: "Billing history loaded.", data: purchases } satisfies ApiResponse<Purchase[]>);
  });
  return router;
}
