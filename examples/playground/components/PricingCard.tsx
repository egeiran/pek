export function PricingCard({ name, price, perks, highlighted = false }: { name: string; price: number; perks: string[]; highlighted?: boolean }) {
  return (
    <div className={`card rounded-2xl border p-6 ${highlighted ? "border-indigo-500 bg-indigo-50" : "border-slate-200 bg-white"}`}>
      <h2 className="text-lg font-semibold">{name}</h2>
      <p className="mt-2 text-3xl font-bold">
        {price} kr<span className="text-base font-normal text-slate-500">/mnd</span>
      </p>
      <ul className="mt-4 space-y-1 text-sm text-slate-600">
        {perks.map((perk) => (
          <li key={perk}>• {perk}</li>
        ))}
      </ul>
      <button type="button" className="mt-6 w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-500">
        Velg {name}
      </button>
    </div>
  );
}
