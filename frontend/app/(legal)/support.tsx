export function SupportEmail() {
  const configured = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() ?? "";
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configured) ? configured : "nikhilbt812@gmail.com";
  return <a href={"mailto:" + email}>{email}</a>;
}
