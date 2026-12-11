import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "../../components/brand";
import { LegalLinks } from "../../components/legal-links";

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="legal-shell">
      <header className="site-header">
        <div className="site-width nav-inner">
          <Link href="/" className="brand"><BrandMark /> ResumeGap</Link>
          <Link href="/" className="sign-in">Back to workspace</Link>
        </div>
      </header>
      <main className="site-width legal-content">{children}</main>
      <footer className="site-footer">
        <div className="site-width footer-columns"><LegalLinks /></div>
      </footer>
    </div>
  );
}
