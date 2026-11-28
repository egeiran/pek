// Server Component that renders a client component.
import { NavMenu } from "./NavMenu";

export function Header() {
  return (
    <header style={{ display: "flex", gap: 16, alignItems: "center" }}>
      <span className="logo">Pek</span>
      <NavMenu />
    </header>
  );
}
