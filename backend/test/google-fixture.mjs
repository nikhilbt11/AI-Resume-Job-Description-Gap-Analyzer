import { generateKeyPairSync } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";

export function googleFixture(t) {
  const clientId = "fixture.apps.googleusercontent.com";
  const picture = "https://lh3.googleusercontent.com/photo";
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  t.mock.method(OAuth2Client.prototype, "getFederatedSignonCertsAsync", async () => ({
    certs: { fixture: publicKey.export({ type: "spki", format: "pem" }) },
    format: "PEM",
  }));
  // Keep the library's signature, issuer, audience, and expiry checks in the test.
  function credential(email, sub = email, options = {}) {
    return jwt.sign({ email, sub, email_verified: options.verified ?? true, hd: options.hostedDomain,
      name: "Google Fixture", picture }, options.key ?? privateKey, {
      algorithm: "RS256", keyid: "fixture", issuer: "https://accounts.google.com",
      audience: options.audience ?? clientId, expiresIn: options.expiresIn ?? 600,
    });
  }
  return { clientId, picture, credential };
}
