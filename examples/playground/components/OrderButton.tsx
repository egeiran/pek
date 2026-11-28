"use client";

import { useState } from "react";
import { Modal } from "./Modal";

export function OrderButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-xl bg-white px-6 py-3 text-base font-semibold text-indigo-700 shadow-sm hover:bg-indigo-50"
      >
        Bestill nå
      </button>
      {open && <Modal onClose={() => setOpen(false)} />}
    </>
  );
}
