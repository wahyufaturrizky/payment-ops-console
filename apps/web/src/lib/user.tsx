import { createContext, useContext, useState, type ReactNode } from "react";
import { getApiUser, setApiUser } from "./api";

const Ctx = createContext<{ user: string; setUser: (u: string) => void }>({ user: "ops.maker", setUser: () => {} });

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, set] = useState(getApiUser());
  const setUser = (u: string) => { setApiUser(u); set(u); };
  return <Ctx.Provider value={{ user, setUser }}>{children}</Ctx.Provider>;
}
export const useUser = () => useContext(Ctx);
