import { OrderButton } from "./OrderButton";

export function Hero() {
  return (
    <section className="rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 px-8 py-14 text-white">
      <h1 className="text-4xl font-bold tracking-tight">Ferskbrent kaffe, levert på døra</h1>
      <p className="mt-3 max-w-xl text-indigo-100">
        Velg bønner, maling og hvor ofte du vil ha dem. Vi brenner hver tirsdag.
      </p>
      <div className="mt-8 flex gap-3">
        <OrderButton />
        <a href="#produkter" className="rounded-xl px-6 py-3 text-base font-semibold text-white ring-1 ring-white/40 hover:bg-white/10">
          Se utvalget
        </a>
      </div>
    </section>
  );
}
