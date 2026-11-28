// Server Component (no "use client").
import { Header } from "../components/Header";

export const metadata = { title: "Pek S1 fixture" };

export default function RootLayout({ children }) {
  return (
    <html lang="no">
      <body style={{ fontFamily: "system-ui", margin: 24 }}>
        <Header />
        {children}
      </body>
    </html>
  );
}
