import mongoose from "mongoose";
import { HttpError } from "./api.js";
import { Scan } from "./models/scan.model.js";
import { User } from "./models/user.model.js";
import { Transaction } from "./models/transaction.model.js";
import { signupEmail } from "./services/signup-email.js";

export async function connectDatabase(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
  await Promise.all([User.init(), Scan.init(), Transaction.init()]);
  const legacy = User.find({ canonicalEmail: { $exists: false } }).select("email").sort({ _id: 1 }).lean().cursor();
  for await (const { _id, email } of legacy) {
    const { canonicalEmail } = signupEmail(email);
    if (!canonicalEmail) continue;
    try {
      await User.updateOne({ _id, canonicalEmail: { $exists: false } }, { $set: { canonicalEmail } });
    } catch (error) {
      // An existing alias keeps its exact login. The canonical index already reserves its mailbox.
      if (!duplicateKey(error)) throw error;
    }
  }
}

export function requireDatabase() {
  if (mongoose.connection.readyState !== 1) {
    throw new HttpError(503, "Account storage is unavailable. Try again shortly.");
  }
}

export function duplicateKey(error: unknown): error is mongoose.mongo.MongoServerError {
  return error instanceof mongoose.mongo.MongoServerError && error.code === 11000;
}
