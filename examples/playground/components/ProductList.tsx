import { ProductCard } from "./ProductCard";

const PRODUCTS = [
  { id: "etiopia", name: "Etiopia Yirgacheffe", notes: "Blomster, sitrus, te", price: 189 },
  { id: "colombia", name: "Colombia Huila", notes: "Karamell, rødt eple", price: 169 },
  { id: "kenya", name: "Kenya Nyeri", notes: "Solbær, grapefrukt", price: 199 },
];

export function ProductList() {
  return (
    <section id="produkter" className="mt-12">
      <h2 className="text-2xl font-semibold">Ukas bønner</h2>
      <ul className="mt-6 grid gap-4 sm:grid-cols-3">
        {PRODUCTS.map((product) => (
          <ProductCard key={product.id} {...product} />
        ))}
      </ul>
    </section>
  );
}
