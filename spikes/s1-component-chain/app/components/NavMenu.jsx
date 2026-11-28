"use client";
import { NavButton } from "./NavButton";

export function NavMenu() {
  return (
    <nav style={{ display: "flex", gap: 8 }}>
      {["Hjem", "Priser", "Om"].map((label) => (
        <NavButton key={label} label={label} />
      ))}
    </nav>
  );
}
