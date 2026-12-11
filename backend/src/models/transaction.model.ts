import { model, Schema, type Types } from "mongoose";

export interface TransactionData {
  userId: Types.ObjectId;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amountInr: number;
  creditsAdded: number;
  status: "created" | "paid" | "failed";
  createdAt: Date;
}

const transactionSchema = new Schema<TransactionData>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  razorpayOrderId: { type: String, required: true, unique: true },
  razorpayPaymentId: { type: String, default: null },
  amountInr: { type: Number, required: true, min: 0 },
  creditsAdded: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ["created", "paid", "failed"], default: "created" },
  createdAt: { type: Date, default: Date.now },
}, { strict: "throw" });

transactionSchema.index({ razorpayPaymentId: 1 }, {
  unique: true, partialFilterExpression: { razorpayPaymentId: { $type: "string" } },
});
transactionSchema.index({ userId: 1, createdAt: -1 });
export const Transaction = model<TransactionData>("Transaction", transactionSchema);
