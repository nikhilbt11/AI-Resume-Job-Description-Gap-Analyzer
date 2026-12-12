import type { CreditPack, PackId } from "../../contracts/payments.js";

const packs = {
  quick_apply: {
    id: "quick_apply", name: "Quick Apply", subtitle: "Starter", description: "A focused pack for your next two applications.",
    amount: 4900, currency: "INR", credits: 2,
    features: ["Full AI ATS bullet optimization", "Live Resume Studio access", "Clean single-column PDF + DOCX export"],
  },
  job_hunt: {
    id: "job_hunt", name: "Job Hunt Pack", subtitle: "Save 33% per resume", description: "Our recommended pack for an active job search.",
    amount: 9900, currency: "INR", credits: 6, badge: "Most Popular",
    features: ["Full AI ATS bullet optimization", "Live Resume Studio access", "Clean single-column PDF + DOCX export"],
  },
  career_sprint: {
    id: "career_sprint", name: "Career Sprint", subtitle: "Best value for multiple roles",
    description: "Built for active job seekers applying across multiple roles.",
    amount: 19900, currency: "INR", credits: 15, badge: "Best Value",
    features: ["Full AI ATS bullet optimization", "Live Resume Studio access", "Clean single-column PDF + DOCX export"],
  },
} as const satisfies Record<PackId, CreditPack>;

export const creditPacks: readonly CreditPack[] = Object.values(packs);

export function findPack(id: unknown) {
  return typeof id === "string" && Object.hasOwn(packs, id) ? packs[id as PackId] : undefined;
}
