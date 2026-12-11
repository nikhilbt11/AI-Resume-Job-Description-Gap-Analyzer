import Link from "next/link";

export function LegalLinks() {
  return (
    <nav aria-label="Legal">
      <h2>Legal</h2>
      <Link href="/privacy-policy">Privacy Policy</Link>
      <Link href="/terms">Terms of Service</Link>
      <Link href="/refund-policy">Refund Policy</Link>
    </nav>
  );
}
