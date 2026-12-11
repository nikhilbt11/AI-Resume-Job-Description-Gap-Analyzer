import type { CreditPack, PackId } from "../../contracts/payments.js";

const packs = {
  starter: { id: "starter", name: "Starter", amount: 14900, currency: "INR", credits: 10 },
  pro: { id: "pro", name: "Pro", amount: 34900, currency: "INR", credits: 30, badge: "Most Popular" },
  unlimited_pack: { id: "unlimited_pack", name: "75-Credit Pack", amount: 69900, currency: "INR", credits: 75 },
} as const satisfies Record<PackId, CreditPack>;

export const creditPacks: readonly CreditPack[] = Object.values(packs);

export function findPack(id: unknown) {
  return typeof id === "string" && Object.hasOwn(packs, id) ? packs[id as PackId] : undefined;
}
