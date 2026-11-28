import Link from "next/link";
import { NavMenu } from "./NavMenu";

export function Header() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link href="/" className="text-lg font-semibold tracking-tight" data-testid="logo">
          Kaffebaren
        </Link>
        <NavMenu />
      </div>
    </header>
  );
}
