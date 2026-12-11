const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");
const guestKey = "resume-gap.guest-id";
const guestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function request(path: string, signal: AbortSignal, init?: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = window.setTimeout(abort, 5000);

  try {
    const response = await fetch(`${apiUrl}${path}`, { ...init, signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`API returned HTTP ${response.status}.`);

    const result: unknown = await response.json();
    if (!result || typeof result !== "object" ||
        !("success" in result) || result.success !== true || !("data" in result)) {
      throw new Error("Unexpected API response.");
    }
    return result.data;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export async function checkHealth(signal: AbortSignal) {
  const data = await request("/api/health", signal);
  if (!data || typeof data !== "object" || !("status" in data) || data.status !== "ok") {
    throw new Error("Unexpected health response.");
  }
}

export async function checkGuest(signal: AbortSignal): Promise<0 | 1> {
  const savedId = localStorage.getItem(guestKey);
  const guestId = savedId && guestIdPattern.test(savedId) ? savedId.toLowerCase() : crypto.randomUUID();
  if (guestId !== savedId) localStorage.setItem(guestKey, guestId);

  const data = await request("/api/guest/session", signal, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guestId }),
  });
  if (!data || typeof data !== "object" || !("guestId" in data) || data.guestId !== guestId ||
      !("scansRemaining" in data) || (data.scansRemaining !== 0 && data.scansRemaining !== 1)) {
    throw new Error("Unexpected guest session response.");
  }
  return data.scansRemaining;
}
