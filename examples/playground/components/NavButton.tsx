import Link from "next/link";
import type { ReactNode } from "react";

export function NavButton({ href, children, variant = "plain" }: { href: string; children: ReactNode; variant?: "plain" | "primary" }) {
  const look =
    variant === "primary"
      ? "bg-indigo-600 text-white hover:bg-indigo-500"
      : "text-slate-700 hover:bg-slate-100";
  return (
    <Link href={href} className={`rounded-lg px-4 py-2 text-sm font-medium ${look}`}>
      {children}
    </Link>
  );
}
