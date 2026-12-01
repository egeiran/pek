import { PricingCard } from "@/components/PricingCard";
import { RotatingWord } from "@/components/RotatingWord";

export default function PricingPage() {
  return (
    <>
      <h1 className="text-3xl font-bold">Abonnement</h1>
      <p className="mt-2 text-slate-600">
        Ukens bønne: <RotatingWord />
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <PricingCard name="Smak" price={149} perks={["250 g annenhver uke", "Fri frakt"]} />
        <PricingCard name="Hverdag" price={269} perks={["500 g hver uke", "Fri frakt", "Velg maling"]} highlighted />
        <PricingCard name="Kontor" price={899} perks={["2 kg hver uke", "Fri frakt", "Egen kontaktperson"]} />
      </div>
      <section id="kontakt" className="mt-12 rounded-2xl bg-white p-6 ring-1 ring-slate-200">
        <h2 className="text-xl font-semibold">Spørsmål?</h2>
        <p className="mt-2 text-slate-600">Send oss en linje på hei@kaffebaren.example.</p>
      </section>
    </>
  );
}
