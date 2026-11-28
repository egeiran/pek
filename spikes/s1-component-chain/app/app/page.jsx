// Server Component.
import { ProductList } from "../components/ProductList";
import { Footer } from "../components/Footer";

export default function HomePage() {
  return (
    <main>
      <h1>Produkter</h1>
      <ProductList />
      <Footer />
    </main>
  );
}
