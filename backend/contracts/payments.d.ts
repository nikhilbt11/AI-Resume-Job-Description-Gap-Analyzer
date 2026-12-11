export type PackId = "starter" | "pro" | "unlimited_pack";

export interface CreditPack {
  id: PackId;
  name: string;
  amount: number;
  currency: "INR";
  credits: number;
  badge?: "Most Popular";
}

export interface CheckoutOrder {
  orderId: string;
  amount: number;
  currency: "INR";
  keyId: string;
  pack: CreditPack;
}

export interface CheckoutProof {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface Purchase {
  orderId: string;
  amount: number;
  currency: "INR";
  credits: number;
  status: "created" | "paid" | "failed";
  createdAt: string;
}
