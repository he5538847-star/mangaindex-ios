import { createContext, useContext } from "react";
export const AuthCtx = createContext<{ user: any; refresh: () => Promise<void>; setUser: (u: any) => void }>({ user: null, refresh: async () => {}, setUser: () => {} });
export const useAuth = () => useContext(AuthCtx);
