import Link from "next/link";

export default function BottomNav({ active }: { active: "home" | "account" }) {
  return (
    <nav className="bottomnav" aria-label="Main">
      <Link href="/home" aria-current={active === "home" ? "page" : undefined}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z" />
          <path d="M8 3v18" />
        </svg>
        Library
      </Link>
      <Link href="/home?scan=1">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Scan
      </Link>
      <Link href="/account" aria-current={active === "account" ? "page" : undefined}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </svg>
        Account
      </Link>
    </nav>
  );
}
