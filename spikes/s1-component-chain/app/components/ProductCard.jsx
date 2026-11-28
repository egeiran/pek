"use client";

export function ProductCard({ name }) {
  return (
    <div className="card" style={{ border: "1px solid #ccc", padding: 12 }}>
      <strong>{name}</strong>
      <button data-testid={`buy-${name}`}>Kjøp</button>
    </div>
  );
}
