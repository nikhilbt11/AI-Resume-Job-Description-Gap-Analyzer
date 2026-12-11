"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountSession } from "../../shared/account.js";
import type { CheckoutProof, CreditPack, Purchase } from "../../shared/payments.js";
import { currentUser, freeTrialLimitMessage } from "../lib/account";
import { errorMessage } from "../lib/api";
import { createOrder, getPacks, getPurchases, loadCheckout, verifyPayment } from "../lib/payments";
import { Panel } from "./account-panels";
import { ErrorBanner } from "./error-banner";

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const purchaseStatus = { created: "Pending", paid: "Paid", failed: "Failed" } as const;
const features = ["RAG Keyword Gap Analysis", "Anti-Hallucination Bullet Rewriter", "ATS-Friendly PDF & Word Export", "Saved Scan History"];

export function CreditPacks({ account, onClose, onSignIn, onBalance, onPurchased, onAccountError }: {
  account: AccountSession | null;
  onClose: () => void;
  onSignIn: () => void;
  onBalance: (credits: number) => void;
  onPurchased: (credits: number, added: number) => void;
  onAccountError: (failure: unknown) => void;
}) {
  const [tab, setTab] = useState<"packs" | "history">("packs");
  const [packs, setPacks] = useState<CreditPack[] | null>(null);
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [checkoutReady, setCheckoutReady] = useState(false);
  const [reload, setReload] = useState(0);
  const [phase, setPhase] = useState<"creating" | "checkout" | "verifying" | null>(null);
  const [proof, setProof] = useState<{ payment: CheckoutProof; added: number } | null>(null);
  const active = useRef<AbortController | null>(null);
  const checkout = useRef<InstanceType<NonNullable<Window["Razorpay"]>> | null>(null);
  const token = account?.token;

  useEffect(() => () => {
    active.current?.abort();
    const instance = checkout.current;
    checkout.current = null;
    instance?.close();
  }, []);

  useEffect(() => {
    if (tab !== "packs") return;
    const controller = new AbortController();
    void getPacks(controller.signal).then((data) => {
      if (!controller.signal.aborted) setPacks(data);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setCatalogError(errorMessage(failure, "Could not load credit packs."));
    });
    if (token) void loadCheckout().then(() => {
      if (!controller.signal.aborted) setCheckoutReady(true);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setCatalogError(errorMessage(failure, "Could not load checkout."));
    });
    return () => controller.abort();
  }, [reload, tab, token]);

  useEffect(() => {
    if (tab !== "history" || !token) return;
    const controller = new AbortController();
    void getPurchases(token, controller.signal).then((data) => {
      if (!controller.signal.aborted) setPurchases(data);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setHistoryError(errorMessage(failure, "Could not load billing history."));
    });
    void currentUser(token, controller.signal).then((profile) => {
      if (!controller.signal.aborted) onBalance(profile.credits);
    }).catch(() => { /* Billing history reports account and network errors. */ });
    return () => controller.abort();
  }, [onBalance, reload, tab, token]);

  async function confirm(payment: CheckoutProof, added: number) {
    if (active.current || !token) return;
    const controller = new AbortController();
    active.current = controller;
    setPhase("verifying");
    setCheckoutError("");
    try {
      const balance = await verifyPayment(token, payment, controller.signal);
      if (controller.signal.aborted) return;
      setProof(null);
      setPurchases(null);
      onPurchased(balance, added);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setCheckoutError(errorMessage(failure, "We could not confirm your payment. Try checking its status again."));
        onAccountError(failure);
      }
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setPhase(null);
    }
  }

  async function buy(pack: CreditPack) {
    if (active.current || checkout.current || proof) return;
    if (!account || !token) { onSignIn(); return; }
    const { user } = account;
    const controller = new AbortController();
    active.current = controller;
    setPhase("creating");
    setCheckoutError("");
    try {
      const Razorpay = await loadCheckout();
      const order = await createOrder(token, pack.id, controller.signal);
      if (controller.signal.aborted) return;
      let finished = false;
      let failed = false;
      const instance = new Razorpay({
        key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency,
        name: "Resume Gap", description: order.pack.credits + " resume credits",
        prefill: { name: user.name, email: user.email },
        handler(payment) {
          if (finished || checkout.current !== instance || controller.signal.aborted) return;
          finished = true;
          checkout.current = null;
          setProof({ payment, added: order.pack.credits });
          void confirm(payment, order.pack.credits);
        },
        modal: {
          ondismiss() {
            if (finished || checkout.current !== instance || controller.signal.aborted) return;
            finished = true;
            checkout.current = null;
            if (failed) setCheckoutError("Payment failed. You can try checkout again.");
            setPhase(null);
          },
        },
      });
      instance.on("payment.failed", () => { failed = true; });
      checkout.current = instance;
      active.current = null;
      setPhase("checkout");
      instance.open();
    } catch (failure) {
      checkout.current = null;
      if (!controller.signal.aborted) {
        setCheckoutError(errorMessage(failure, "Checkout could not be opened. Try again."));
        onAccountError(failure);
        setPhase(null);
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  function retry() {
    setCatalogError("");
    setHistoryError("");
    setReload((attempt) => attempt + 1);
  }

  return (
    <Panel title="Credit packs" className="pricing-panel" suspended={phase === "checkout"} onClose={() => { if (!phase) onClose(); }}>
      {account?.user.freeTrialCapped && account.user.credits === 0 && <ErrorBanner message={freeTrialLimitMessage} />}
      <p>1 Credit = 1 Full Resume Gap Analysis + AI Tailoring + Unlimited PDF/DOCX Exports</p>
      <div className="review-controls" role="group" aria-label="Billing view">
        <button className="review-button" type="button" aria-pressed={tab === "packs"} disabled={!!phase} onClick={() => setTab("packs")}>Credit Packs</button>
        {account && <button className="review-button" type="button" aria-pressed={tab === "history"} disabled={!!phase} onClick={() => setTab("history")}>Billing History</button>}
      </div>
      {phase === "creating" && <p role="status">Preparing checkout…</p>}
      {phase === "verifying" && <p role="status">Confirming payment…</p>}
      {checkoutError && <ErrorBanner message={checkoutError} />}
      {proof && !phase && (
        <button className="review-button" type="button" onClick={() => confirm(proof.payment, proof.added)}>Check payment again</button>
      )}
      {tab === "packs" ? (
        <>
          {catalogError ? <ErrorBanner message={catalogError} onRetry={retry} />
            : (!packs || (account && !checkoutReady)) && <p role="status">{packs ? "Loading secure checkout…" : "Loading credit packs…"}</p>}
          {packs && <ul className="credit-pack-list">
            {packs.map((pack) => <li key={pack.id} className="credit-pack" data-popular={!!pack.badge}>
              <div>
                <p className="pricing-badge">{pack.badge && <span className="pack-badge">{pack.badge}</span>}</p>
                <h3>{pack.name}</h3>
                <p className="pack-price"><strong>{rupees.format(pack.amount / 100)}</strong> / {pack.credits} credits</p>
                <p className="unit-price">{rupees.format(pack.amount / (100 * pack.credits))} per credit</p>
              </div>
              <ul className="plan-features">{features.map((feature) => <li key={feature}><span aria-hidden="true">✓</span>{feature}</li>)}</ul>
              <button className="primary" type="button" disabled={!!phase || !!proof || (!!account && !checkoutReady)}
                aria-label={(account ? "Buy Now · " : "Sign in to buy · ") + pack.name} onClick={() => buy(pack)}>{account ? "Buy Now" : "Sign in to buy"}</button>
            </li>)}
          </ul>}
          <p className="razorpay-security">Secured by Razorpay <span aria-hidden="true">•</span> UPI, Cards &amp; NetBanking</p>
        </>
      ) : (
        <>
          {historyError ? <ErrorBanner message={historyError} onRetry={retry} /> : !purchases && <p role="status">Loading billing history…</p>}
          {purchases?.length === 0 && <p>Your credit purchases will appear here.</p>}
          {!!purchases?.length && <ul className="scan-history">
            {purchases.map((purchase) => (
              <li key={purchase.orderId}>
                <h3>{purchase.credits} credits · {rupees.format(purchase.amount / 100)}</h3>
                <p>{purchaseStatus[purchase.status]} · {new Date(purchase.createdAt).toLocaleDateString()}</p>
              </li>
            ))}
          </ul>}
        </>
      )}
    </Panel>
  );
}
