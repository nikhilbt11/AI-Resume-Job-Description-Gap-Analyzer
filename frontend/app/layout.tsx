import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GoogleAuthProvider } from "../components/google-auth-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Resume Gap | Resume & job description analyzer",
  description: "Compare your resume with a job description and tailor it using your real experience.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><GoogleAuthProvider>{children}</GoogleAuthProvider></body>
    </html>
  );
}
