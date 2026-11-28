"use client";
import { useState } from "react";
import { ProductCard } from "./ProductCard";

export function ProductList() {
  const [items] = useState(["Basis", "Pro", "Team"]);
  return (
    <ul style={{ display: "flex", gap: 12, listStyle: "none", padding: 0 }}>
      {items.map((name) => (
        <li key={name}>
          <ProductCard name={name} />
        </li>
      ))}
    </ul>
  );
}
