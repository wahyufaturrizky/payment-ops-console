import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CheckCircle2, AlertTriangle, Info, XCircle } from "lucide-react";
import { cn } from "./utils";

type Kind = "success" | "error" | "info" | "warn";
interface Toast { id: number; kind: Kind; title: string; body?: string }
const Ctx = createContext<(kind: Kind, title: string, body?: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Kind, title: string, body?: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-3), { id, kind, title, body }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5200);
  }, []);
  const icon = { success: CheckCircle2, error: XCircle, info: Info, warn: AlertTriangle };
  const color = { success: "text-ok", error: "text-bad", info: "text-cyan", warn: "text-warn" };
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="fixed right-5 bottom-5 z-50 flex w-96 flex-col gap-2">
        {items.map((t) => {
          const I = icon[t.kind];
          return (
            <div key={t.id} className="glass animate-in slide-in-from-right-4 fade-in flex gap-3 rounded-xl p-4">
              <I className={cn("mt-0.5 size-5 shrink-0", color[t.kind])} />
              <div className="min-w-0">
                <div className="font-semibold">{t.title}</div>
                {t.body && <div className="text-muted mt-0.5 text-sm break-words">{t.body}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
