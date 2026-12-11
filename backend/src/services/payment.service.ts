import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "../api.js";
import { duplicateKey } from "../database.js";
import { Transaction, type TransactionData } from "../models/transaction.model.js";
import { User } from "../models/user.model.js";

export const orderIdPattern = /^order_[a-zA-Z0-9]{1,48}$/;
export const paymentIdPattern = /^pay_[a-zA-Z0-9]{1,48}$/;

export function validSignature(secret: string, data: string | Buffer, signature: unknown) {
  if (typeof signature !== "string" || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const digest = createHmac("sha256", secret).update(data).digest();
  return timingSafeEqual(digest, Buffer.from(signature, "hex"));
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value)) : undefined;
}

export function checkCapturedPayment(value: unknown, order: TransactionData, paymentId: string) {
  const payment = record(value);
  if (!payment || payment.id !== paymentId || payment.order_id !== order.razorpayOrderId ||
      payment.amount !== Math.round(order.amountInr * 100) || payment.currency !== "INR") {
    throw new HttpError(409, "The payment details do not match this credit purchase.", "PAYMENT_MISMATCH");
  }
  if (payment.status !== "captured" || payment.captured !== true || payment.amount_refunded !== 0) {
    throw new HttpError(409, "Payment capture has not been confirmed. Check its status again shortly.", "PAYMENT_PENDING");
  }
}

async function wallet(userId: TransactionData["userId"]) {
  const user = await User.findById(userId).select("credits").lean();
  if (!user) throw new HttpError(404, "The payment account could not be found.");
  return user.credits;
}

export async function fulfillPayment(order: TransactionData, paymentId: string) {
  const owner = { razorpayOrderId: order.razorpayOrderId, userId: order.userId };
  let claimed;
  try {
    claimed = await Transaction.findOneAndUpdate(
      { ...owner, status: { $in: ["created", "paid"] }, razorpayPaymentId: { $in: [null, paymentId] } },
      { $set: { razorpayPaymentId: paymentId } },
      { returnDocument: "after" },
    ).lean();
  } catch (error) {
    if (!duplicateKey(error)) throw error;
    throw new HttpError(409, "This payment already belongs to another order.", "PAYMENT_MISMATCH");
  }
  if (!claimed) throw new HttpError(409, "This order already has a different payment.", "PAYMENT_MISMATCH");
  if (claimed.status === "paid") return wallet(order.userId);

  // Keep the grant receipt and credit increment in one MongoDB document update.
  // Both delivery paths can retry after this write and finish marking the order paid.
  const grant = await User.updateOne({ _id: order.userId, creditedOrderIds: { $ne: order.razorpayOrderId } }, {
    $inc: { credits: claimed.creditsAdded },
    $addToSet: { creditedOrderIds: order.razorpayOrderId },
  });
  if (!grant.modifiedCount && !await User.exists({ _id: order.userId, creditedOrderIds: order.razorpayOrderId })) {
    throw new HttpError(404, "The payment account could not be found.");
  }
  await Transaction.updateOne({ ...owner, status: "created", razorpayPaymentId: paymentId }, { $set: { status: "paid" } });
  return wallet(order.userId);
}
