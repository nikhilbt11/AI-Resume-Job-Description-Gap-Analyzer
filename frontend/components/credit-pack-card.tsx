import type { CreditPack } from "../../shared/payments.js";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 0,
});
const rupeesPerResume = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2,
});

export function CreditPackCard({ pack, buttonLabel, disabled = false, onSelect }: {
  pack: CreditPack;
  buttonLabel: string;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <li className="credit-pack" data-popular={pack.badge === "Most Popular"} data-has-badge={!!pack.badge}>
      <div>
        <p className="pricing-badge">{pack.badge && <span className="pack-badge">{pack.badge}</span>}</p>
        <h3>{pack.name}</h3>
        <p className="pack-subtitle">{pack.subtitle}</p>
        <p className="pack-description">{pack.description}</p>
        <p className="pack-price"><strong>{rupees.format(pack.amount / 100)}</strong> one-time</p>
        <p className="unit-price">{pack.credits} credits · {rupeesPerResume.format(pack.amount / 100 / pack.credits)} per resume</p>
      </div>
      <ul className="plan-features">
        {pack.features.map((feature) => <li key={feature}><span aria-hidden="true">✓</span>{feature}</li>)}
      </ul>
      <button className="primary" type="button" disabled={disabled}
        aria-label={buttonLabel + " · " + pack.name} onClick={onSelect}>{buttonLabel}</button>
    </li>
  );
}
