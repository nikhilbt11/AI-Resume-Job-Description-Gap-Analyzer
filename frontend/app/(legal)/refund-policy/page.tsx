import type { Metadata } from "next";
import { SupportEmail } from "../support";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy",
  description: "ResumeGap’s policy for consumed scan credits, checkout cancellations, and duplicate or failed payments.",
  alternates: { canonical: "/refund-policy" },
};

export default function RefundPolicy() {
  return (
    <article>
      <h1>Refund &amp; Cancellation Policy</h1>
      <p className="legal-date">Effective December 12, 2026</p>
      <p>ResumeGap credit packs are one-time digital purchases. Credits are added after Razorpay confirms a captured payment.</p>
      <section>
        <h2>Cancellation and credit use</h2>
        <p>You can close checkout before completing payment. A credit is consumed once a full analysis and AI tailoring run completes. Used credits are generally ineligible for refunds. If you want to cancel a completed purchase with unused credits, contact support with your purchase details so we can review the request. Any rights required by applicable law still apply.</p>
      </section>
      <section>
        <h2>Duplicate, failed, or missing payments</h2>
        <p>If you were charged twice, a payment failed but your account was debited, or credits are missing after a successful payment, contact support with your sign-in email, Razorpay order or payment ID, amount, and payment date. ResumeGap aims to investigate and resolve verified cases within <strong>5–7 business days</strong> after receiving those details.</p>
        <p>Depending on the issue, the resolution may be a wallet correction, a refund to the original payment method, or confirmation of a bank reversal. Your bank or payment provider determines when a refund or reversal appears on your statement.</p>
      </section>
      <section>
        <h2>Payment support</h2>
        <p>Email <SupportEmail /> for help with a purchase or refund request.</p>
        <p>Keep full card numbers, banking passwords, and one-time codes out of support messages.</p>
      </section>
    </article>
  );
}
