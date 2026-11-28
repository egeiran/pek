"use client";

import { useState } from "react";

export function ProductCard({ id, name, notes, price }: { id: string; name: string; notes: string; price: number }) {
  const [added, setAdded] = useState(false);
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" data-testid={`product-${id}`}>
      <h3 className="font-semibold">{name}</h3>
      <p className="mt-1 text-sm text-slate-500">{notes}</p>
      <div className="mt-4 flex items-center justify-between">
        <span className="text-lg font-bold">{price} kr</span>
        <button
          type="button"
          onClick={() => setAdded(true)}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700"
        >
          {added ? "Lagt til ✓" : "Legg i kurv"}
        </button>
      </div>
    </li>
  );
}
