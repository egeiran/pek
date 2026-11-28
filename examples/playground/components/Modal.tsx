"use client";

import { useEffect, useRef } from "react";

/** A focus-trapping modal: useful for checking that Pek's popover still gets keystrokes. */
export function Modal({ onClose }: { onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="modal-title" className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <h2 id="modal-title" className="text-xl font-semibold">
          Bestill kaffe
        </h2>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          E-post
          <input ref={inputRef} type="email" placeholder="deg@eksempel.no" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
            Avbryt
          </button>
          <button type="button" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500">
            Send bestilling
          </button>
        </div>
      </div>
    </div>
  );
}
