import type { AccountSession, AccountUser } from "../../shared/account.js";
import { isRecord } from "./analysis";

const sessionKey = "resume-gap.account-session";

export function isUser(value: unknown): value is AccountUser {
  return isRecord(value) && typeof value.id === "string" && typeof value.name === "string" &&
    typeof value.email === "string" && typeof value.credits === "number" && Number.isInteger(value.credits) &&
    value.credits >= 0 && (value.bypassLimit === undefined || value.bypassLimit === true) &&
    (value.freeTrialCapped === undefined || value.freeTrialCapped === true) &&
    (value.needsGoogleLink === undefined || value.needsGoogleLink === true) &&
    (value.avatarUrl === undefined || typeof value.avatarUrl === "string");
}

export function isSession(value: unknown): value is AccountSession {
  return isRecord(value) && typeof value.token === "string" && value.token.length > 0 && isUser(value.user);
}

export function readSession(): AccountSession | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(sessionKey) ?? "null");
    return isSession(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeSession(session: AccountSession | null) {
  const value = session && JSON.stringify(session);
  if (localStorage.getItem(sessionKey) === value) return;
  if (value) localStorage.setItem(sessionKey, value);
  else localStorage.removeItem(sessionKey);
  window.dispatchEvent(new Event(sessionKey));
}

export function subscribeToSession(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (event.key === sessionKey || event.key === null)) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(sessionKey, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(sessionKey, listener);
  };
}

function tokenClaims(token: string) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims: unknown = JSON.parse(atob(payload));
    if (isRecord(claims) && typeof claims.sub === "string" && typeof claims.sid === "string") {
      return { userId: claims.sub, sessionId: claims.sid };
    }
  } catch {
    return undefined;
  }
}

// These claims only correlate requests with the same local login. The API verifies the JWT.
export function sameLogin(first: string, second: string) {
  if (first === second) return true;
  const a = tokenClaims(first);
  const b = tokenClaims(second);
  return !!a && !!b && a.userId === b.userId && a.sessionId === b.sessionId;
}
