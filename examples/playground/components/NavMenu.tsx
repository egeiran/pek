import { NavButton } from "./NavButton";

export function NavMenu() {
  return (
    <nav className="flex items-center gap-2" aria-label="Hovedmeny">
      <NavButton href="/">Hjem</NavButton>
      <NavButton href="/pricing">Priser</NavButton>
      <NavButton href="/pricing#kontakt" variant="primary">
        Kom i gang
      </NavButton>
    </nav>
  );
}
