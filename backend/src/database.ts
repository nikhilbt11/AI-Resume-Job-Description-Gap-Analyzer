import mongoose from "mongoose";
import { HttpError } from "./api.js";
import { Scan } from "./models/scan.model.js";
import { User } from "./models/user.model.js";
import { Transaction } from "./models/transaction.model.js";

export async function connectDatabase(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
  await Promise.all([User.init(), Scan.init(), Transaction.init()]);
}

export function requireDatabase() {
  if (mongoose.connection.readyState !== 1) {
    throw new HttpError(503, "Account storage is unavailable. Try again shortly.");
  }
}

export function duplicateKey(error: unknown) {
  return error instanceof mongoose.mongo.MongoServerError && error.code === 11000;
}
