import { existsSync } from "node:fs";
import { createApp } from "./app.js";
import { connectDatabase } from "./database.js";
import { getGoogleRedirectUri } from "./routes/auth.route.js";

if (existsSync(".env")) process.loadEnvFile();

const port = Number(process.env.PORT ?? 5000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer from 1 through 65535.");
}

const frontendUrl = new URL(process.env.FRONTEND_URL ?? "http://localhost:3000").origin;
const googleRedirectUri = getGoogleRedirectUri();
const mongoUri = process.env.MONGODB_URI?.trim();
const jwtSecret = process.env.JWT_SECRET?.trim();
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
}
if (jwtSecret && Buffer.byteLength(jwtSecret) < 32) {
  throw new Error("JWT_SECRET must be at least 32 bytes.");
}
if (mongoUri) {
  try {
    await connectDatabase(mongoUri);
    console.log("MongoDB connected.");
  } catch {
    console.error("MongoDB startup failed. Check MONGODB_URI and database availability.");
    process.exit(1);
  }
}
if (!mongoUri || !jwtSecret) {
  console.log("Guest Mode is available. Configure MONGODB_URI and JWT_SECRET to enable accounts.");
}

const app = createApp(frontendUrl, {
  geminiApiKey: process.env.GEMINI_API_KEY,
  jwtSecret,
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim(),
  googleRedirectUri,
  trustProxyHops,
  payments: {
    keyId: process.env.RAZORPAY_KEY_ID?.trim(),
    keySecret: process.env.RAZORPAY_KEY_SECRET?.trim(),
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET?.trim(),
  },
  bypassGuestLimit: process.env.NODE_ENV !== "production" && process.env.DEV_BYPASS_LIMIT === "true",
});

app.listen(port, () => {
  console.log(`Resume Gap API listening on http://localhost:${port}`);
  console.log(`GOOGLE_REDIRECT_URI=${googleRedirectUri}`);
});
