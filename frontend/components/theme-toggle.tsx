"use client";

import { useEffect, useState } from "react";

const themeKey = "resume-gap.theme";

function setTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.dataset.theme === "dark");
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    setTheme(next);
    try { localStorage.setItem(themeKey, next ? "dark" : "light"); } catch { /* Keep the theme for this page. */ }
  }

  return (
    <button className="theme-toggle" type="button" onClick={toggle}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}>
      {dark ? (
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 14.8A8.5 8.5 0 1 1 9.2 3 6.7 6.7 0 0 0 21 14.8Z" /></svg>
      )}
      <span>{dark ? "Light" : "Dark"}</span>
    </button>
  );
}
