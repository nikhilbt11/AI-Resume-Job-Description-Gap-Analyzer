"use client";

import { GoogleOAuthProvider } from "@react-oauth/google";
import { createContext, useContext, useState, type ReactNode } from "react";

const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();
export const googleSignInEnabled = Boolean(clientId);
const GoogleScriptFailed = createContext(false);

export function GoogleAuthProvider({ children }: { children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (!clientId) return children;
  return (
    <GoogleOAuthProvider clientId={clientId} onScriptLoadError={() => setFailed(true)} onScriptLoadSuccess={() => setFailed(false)}>
      <GoogleScriptFailed.Provider value={failed}>{children}</GoogleScriptFailed.Provider>
    </GoogleOAuthProvider>
  );
}

export function useGoogleScriptFailure() {
  return useContext(GoogleScriptFailed);
}
