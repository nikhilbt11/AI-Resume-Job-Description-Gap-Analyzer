import { model, Schema } from "mongoose";

export interface UserData {
  name: string;
  email: string;
  passwordHash: string;
  credits: number;
  freeScansUsed: number;
  createdAt: Date;
  chargedScanIds: string[];
  creditedOrderIds: string[];
}

const userSchema = new Schema<UserData>({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  credits: { type: Number, default: 3, min: 0 },
  freeScansUsed: { type: Number, default: 0, min: 0 },
  createdAt: { type: Date, default: Date.now },
  chargedScanIds: { type: [String], default: [], select: false },
  creditedOrderIds: { type: [String], default: [], select: false },
}, { strict: "throw" });

export const User = model<UserData>("User", userSchema);
