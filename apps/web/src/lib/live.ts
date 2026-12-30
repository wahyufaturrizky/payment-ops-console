import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

/** Subscribe to the API's Server-Sent Events and refresh the affected queries. */
export function useLiveUpdates() {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const es = new EventSource(`${import.meta.env.VITE_API_URL ?? "/api"}/stream`);
    let t: ReturnType<typeof setTimeout> | undefined;
    const keys = new Set<string>();
    const flush = () => { keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] })); keys.clear(); };
    const queue = (...k: string[]) => { k.forEach((x) => keys.add(x)); clearTimeout(t); t = setTimeout(flush, 250); };
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener("payment", () => queue("payments", "payment", "summary", "events", "accounts"));
    es.addEventListener("recon", () => queue("recon", "breaks", "summary"));
    es.addEventListener("atm", () => queue("atm", "summary", "accounts"));
    return () => { clearTimeout(t); es.close(); };
  }, [qc]);
  return connected;
}
