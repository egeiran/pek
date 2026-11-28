"use client";
import { memo, forwardRef } from "react";

// memo(forwardRef(...)) on purpose: exercises both unwrap paths in the chain reader.
export const NavButton = memo(
  forwardRef(function NavButton({ label }, ref) {
    return (
      <button ref={ref} className="px-4 nav-button" data-testid={`nav-${label}`}>
        {label}
      </button>
    );
  }),
);
