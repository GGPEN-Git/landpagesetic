import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Papel, type Utilizador } from "./api";

interface AuthState {
    user: Utilizador | null;
    loading: boolean;
    refresh: () => Promise<Utilizador | null>;
    login: (username: string, password: string) => Promise<Utilizador>;
    logout: () => Promise<void>;
    pode: (...papeis: Papel[]) => boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<Utilizador | null>(null);
    const [loading, setLoading] = useState(true);

    const refresh = useCallback(async () => {
        try {
            const { user } = await api<{ user: Utilizador }>("/auth/me");
            setUser(user);
            return user;
        } catch {
            setUser(null);
            return null;
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        refresh();
        const expirada = () => setUser(null);
        window.addEventListener("sigpip:sessao-expirada", expirada);
        return () => window.removeEventListener("sigpip:sessao-expirada", expirada);
    }, [refresh]);

    const login = useCallback(async (username: string, password: string) => {
        const { user } = await api<{ user: Utilizador }>("/auth/login", { body: { username, password } });
        setUser(user);
        return user;
    }, []);

    const logout = useCallback(async () => {
        await api("/auth/logout", { body: {} }).catch(() => undefined);
        setUser(null);
    }, []);

    const pode = useCallback((...papeis: Papel[]) => !!user && papeis.includes(user.papel), [user]);

    return <Ctx.Provider value={{ user, loading, refresh, login, logout, pode }}>{children}</Ctx.Provider>;
}

export function useAuth() {
    const c = useContext(Ctx);
    if (!c) throw new Error("useAuth fora do AuthProvider");
    return c;
}
