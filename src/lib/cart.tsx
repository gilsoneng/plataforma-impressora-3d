import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

const KEY = "carrinho-v1";

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

interface Cart { ids: string[]; add: (id: string) => void; remove: (id: string) => void; clear: () => void }
const Ctx = createContext<Cart>({ ids: [], add: () => {}, remove: () => {}, clear: () => {} });

export function CartProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>(read);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* armazenamento indisponível */ }
  }, [ids]);
  const add = useCallback((id: string) => setIds((s) => (s.includes(id) ? s : [...s, id])), []);
  const remove = useCallback((id: string) => setIds((s) => s.filter((x) => x !== id)), []);
  const clear = useCallback(() => setIds([]), []);
  return <Ctx.Provider value={{ ids, add, remove, clear }}>{children}</Ctx.Provider>;
}

export const useCart = () => useContext(Ctx);
