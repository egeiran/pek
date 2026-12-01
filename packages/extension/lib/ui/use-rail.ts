// The rail's edge (#30), one for every site: read once, followed live (another tab may move it), saved on a move.
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_EDGE, normalizeEdge, RAIL_KEY, type Edge } from "../rail";

export function useRailEdge(): [Edge, (edge: Edge) => void] {
  const [edge, setEdge] = useState<Edge>(DEFAULT_EDGE);
  useEffect(() => {
    void browser.storage.local.get(RAIL_KEY).then((stored) => setEdge(normalizeEdge(stored[RAIL_KEY])));
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === "local" && changes[RAIL_KEY]) setEdge(normalizeEdge(changes[RAIL_KEY].newValue));
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);
  const move = useCallback((next: Edge) => {
    setEdge(next);
    void browser.storage.local.set({ [RAIL_KEY]: { edge: next } });
  }, []);
  return [edge, move];
}
