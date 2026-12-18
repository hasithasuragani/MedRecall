import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

type Tone = "success" | "error" | "info";
type ToastItem = { id: number; title: string; body?: string; tone: Tone };
type ToastFn = (t: { title: string; body?: string; tone?: Tone }) => void;

const ToastContext = createContext<ToastFn>(() => {});
const ICON = { success: CheckCircle2, error: AlertTriangle, info: Info };
const TONE = { success: "text-teal-600", error: "text-red-600", info: "text-ink-3" };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const toast = useCallback<ToastFn>(
    ({ title, body, tone = "success" }) => {
      const id = Date.now() + Math.random();
      setItems((l) => [...l.slice(-2), { id, title, body, tone }]);
      window.setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );
  const value = useMemo(() => toast, [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(360px,calc(100vw-32px))] flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => {
          const Icon = ICON[t.tone];
          return (
            <div key={t.id} className="toast-in pointer-events-auto flex items-start gap-3 rounded-card border border-line bg-surface p-4 shadow-float">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${TONE[t.tone]}`} strokeWidth={1.5} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{t.title}</p>
                {t.body && <p className="mt-0.5 text-[13px] leading-5 text-ink-2">{t.body}</p>}
              </div>
              <button onClick={() => dismiss(t.id)} className="-m-1 rounded-[6px] p-1 text-ink-3 transition-colors hover:bg-raised hover:text-ink" aria-label="Dismiss">
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext);
