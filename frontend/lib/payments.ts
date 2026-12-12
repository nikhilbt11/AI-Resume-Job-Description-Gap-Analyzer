import type { CheckoutOrder, CheckoutProof, CreditPack, PackId, Purchase } from "../../shared/payments.js";
import { request } from "./api";
import { isRecord } from "./analysis";

function isPack(value: unknown): value is CreditPack {
  return isRecord(value) && (value.id === "quick_apply" || value.id === "job_hunt" || value.id === "career_sprint") &&
    typeof value.name === "string" && typeof value.subtitle === "string" && typeof value.description === "string" &&
    typeof value.amount === "number" && Number.isInteger(value.amount) &&
    typeof value.credits === "number" && Number.isInteger(value.credits) && value.credits > 0 && value.currency === "INR" &&
    (value.badge === undefined || value.badge === "Most Popular" || value.badge === "Best Value") &&
    Array.isArray(value.features) && value.features.every((feature: unknown) => typeof feature === "string");
}

function isPurchase(value: unknown): value is Purchase {
  return isRecord(value) && typeof value.orderId === "string" && Number.isInteger(value.amount) &&
    Number.isInteger(value.credits) && value.currency === "INR" && typeof value.createdAt === "string" &&
    (value.status === "created" || value.status === "paid" || value.status === "failed");
}

export function getPacks(signal: AbortSignal): Promise<CreditPack[]> {
  return request("/api/payments/packs", signal).then((data) => {
    if (!Array.isArray(data) || !data.every(isPack)) throw new Error("Unexpected credit packs response.");
    return data;
  });
}

export async function createOrder(token: string, packId: PackId, signal: AbortSignal): Promise<CheckoutOrder> {
  const data = await request("/api/payments/create-order", signal, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ packId }),
  });
  if (!isRecord(data) || typeof data.orderId !== "string" || typeof data.keyId !== "string" ||
      !isPack(data.pack) || data.pack.id !== packId || data.amount !== data.pack.amount || data.currency !== "INR") {
    throw new Error("Unexpected checkout order response.");
  }
  return { orderId: data.orderId, keyId: data.keyId, pack: data.pack, amount: data.pack.amount, currency: data.currency };
}

export async function verifyPayment(token: string, proof: CheckoutProof, signal: AbortSignal) {
  const data = await request("/api/payments/verify", signal, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(proof),
  });
  if (!isRecord(data) || typeof data.credits !== "number" || !Number.isInteger(data.credits) || data.credits < 0) {
    throw new Error("Unexpected credit balance response.");
  }
  return data.credits;
}

export function getPurchases(token: string, signal: AbortSignal): Promise<Purchase[]> {
  return request("/api/payments/history", signal, { headers: { Authorization: "Bearer " + token } }).then((data) => {
    if (!Array.isArray(data) || !data.every(isPurchase)) throw new Error("Unexpected billing history response.");
    return data;
  });
}

type CheckoutOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: "INR";
  name: string;
  description: string;
  prefill: { name: string; email: string };
  handler: (proof: CheckoutProof) => void;
  modal: { ondismiss: () => void };
};

type Checkout = {
  open(): void;
  close(): void;
  on(event: "payment.failed", handler: () => void): void;
};

type CheckoutConstructor = new (options: CheckoutOptions) => Checkout;
declare global {
  interface Window {
    Razorpay?: CheckoutConstructor;
  }
}

let checkoutScript: Promise<CheckoutConstructor> | undefined;
export function loadCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  checkoutScript ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      checkoutScript = undefined;
      reject(new Error("Razorpay Checkout could not load. Check your connection and try again."));
    };
    const timer = window.setTimeout(fail, 12_000);
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.Razorpay) resolve(window.Razorpay);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return checkoutScript;
}
