import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import Landing from "./Landing";
import { AuthProvider } from "./platform/AuthContext";
import { MODULOS } from "./platform/config";

// A plataforma (ArcGIS) só é descarregada quando o utilizador entra.
const Login = lazy(() => import("./platform/pages/Login"));
const PlatformLayout = lazy(() => import("./platform/PlatformLayout"));
const VisaoGeral = lazy(() => import("./platform/pages/VisaoGeral"));
const Analise = lazy(() => import("./platform/pages/Analise"));
const Localizacao = lazy(() => import("./platform/pages/Localizacao"));
const Alertas = lazy(() => import("./platform/pages/Alertas"));
const Repositorio = lazy(() => import("./platform/pages/Repositorio"));
const Cadastro = lazy(() => import("./platform/pages/Cadastro"));
const Guia = lazy(() => import("./platform/pages/Guia"));
const Utilizadores = lazy(() => import("./platform/pages/Utilizadores"));

function Loading() {
    return (
        <div className="h-screen flex items-center justify-center bg-[#2b2b35] text-white/80 font-sans">
            <div className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                A carregar…
            </div>
        </div>
    );
}

export function App() {
    return (
        <BrowserRouter>
            <AuthProvider>
            <Suspense fallback={<Loading />}>
                <Routes>
                    <Route path="/" element={<Landing />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/app" element={<PlatformLayout />}>
                        <Route index element={<VisaoGeral />} />
                        <Route path="analise" element={<Analise />} />
                        <Route path="localizacao" element={<Localizacao />} />
                        <Route path="alertas" element={<Alertas />} />
                        <Route path="repositorio" element={MODULOS.repositorio ? <Repositorio /> : <Navigate to="/app" replace />} />
                        <Route path="cadastro" element={<Cadastro />} />
                        <Route path="guia" element={<Guia />} />
                        <Route path="utilizadores" element={<Utilizadores />} />
                    </Route>
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </Suspense>
            </AuthProvider>
        </BrowserRouter>
    );
}
