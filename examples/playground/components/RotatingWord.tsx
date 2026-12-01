"use client";

import { useEffect, useState } from "react";

const WORDS = ["Etiopia", "Colombia", "Kenya", "Guatemala"];

/** Text that changes by itself (#8): a pin on it must stay on it when the word changes, also after a reload. */
export function RotatingWord() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => (i + 1) % WORDS.length), 2000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span data-testid="ukens-bonne" className="font-semibold text-indigo-700">
      {WORDS[index]}
    </span>
  );
}
