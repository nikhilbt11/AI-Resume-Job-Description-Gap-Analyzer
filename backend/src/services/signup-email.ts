import { domainToASCII } from "node:url";

const disposableDomains = new Set([
  "10minutemail.com", "burnermail.io", "dispostable.com", "emailondeck.com", "fakeinbox.com",
  "getnada.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamailblock.com",
  "maildrop.cc", "mailinator.com", "mailnesia.com", "moakt.com", "sharklasers.com", "spam4.me",
  "temp-mail.org", "temp-mail.io", "tempmail.com", "tempmailo.com", "throwawaymail.com",
  "trashmail.com", "trashmail.net", "yopmail.com", "yopmail.fr",
]);

export function signupEmail(email: string) {
  const at = email.lastIndexOf("@");
  const local = email.slice(0, at);
  const rawDomain = email.slice(at + 1).toLowerCase();
  const domain = /^[\p{L}\p{N}\p{M}.-]+$/u.test(rawDomain) ? domainToASCII(rawDomain) : "";
  const gmail = domain === "gmail.com" || domain === "googlemail.com";
  const mailbox = gmail ? local.split("+", 1)[0].replaceAll(".", "") : local;
  const labels = domain.split(".");
  const valid = at > 0 && mailbox.length > 0 && Buffer.byteLength(local) <= 64 && domain.length <= 253 &&
    labels.length >= 2 && labels.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));

  return {
    canonicalEmail: valid ? mailbox.toLowerCase() + "@" + (gmail ? "gmail.com" : domain) : undefined,
    disposable: labels.some((_, index) => disposableDomains.has(labels.slice(index).join("."))),
  };
}
