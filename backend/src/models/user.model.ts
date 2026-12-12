import { model, Schema } from "mongoose";

export interface UserData {
  name: string;
  email: string;
  canonicalEmail?: string;
  signupIp?: string;
  deviceId?: string;
  trialIpSlot?: number;
  trialDeviceSlot?: number;
  freeTrialCapped?: boolean;
  googleId?: string;
  avatarUrl?: string;
  authProvider: "local" | "google";
  credits: number;
  freeScansUsed: number;
  createdAt: Date;
  chargedScanIds: string[];
  creditedOrderIds: string[];
  refreshSessions?: { id: string; expiresAt: Date }[];
}

const userSchema = new Schema<UserData>({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  canonicalEmail: { type: String, trim: true, lowercase: true, select: false },
  signupIp: { type: String, select: false },
  deviceId: { type: String, select: false },
  trialIpSlot: { type: Number, enum: [0, 1], select: false },
  trialDeviceSlot: { type: Number, enum: [0, 1], select: false },
  freeTrialCapped: { type: Boolean, default: false },
  googleId: { type: String, select: false },
  avatarUrl: { type: String },
  authProvider: { type: String, enum: ["local", "google"], default: "local" },
  credits: { type: Number, default: 0, min: 0 },
  freeScansUsed: { type: Number, default: 0, min: 0 },
  createdAt: { type: Date, default: Date.now },
  chargedScanIds: { type: [String], default: [], select: false },
  creditedOrderIds: { type: [String], default: [], select: false },
  refreshSessions: {
    type: [new Schema({ id: { type: String, required: true }, expiresAt: { type: Date, required: true } }, { _id: false })],
    default: undefined,
    select: false,
  },
}, { strict: "throw" });

userSchema.index({ canonicalEmail: 1 }, {
  unique: true, partialFilterExpression: { canonicalEmail: { $type: "string" } },
});
userSchema.index({ googleId: 1 }, {
  unique: true, partialFilterExpression: { googleId: { $type: "string" } },
});
// A successful User insert claims both slots together. Zero-credit accounts have no slots.
userSchema.index({ signupIp: 1, trialIpSlot: 1 }, {
  unique: true, partialFilterExpression: { trialIpSlot: { $exists: true } },
});
userSchema.index({ deviceId: 1, trialDeviceSlot: 1 }, {
  unique: true, partialFilterExpression: { trialDeviceSlot: { $exists: true } },
});

export const User = model<UserData>("User", userSchema);
