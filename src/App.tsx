import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import Layout from "./components/Layout";
import { StoreProvider, useStore } from "./lib/store";
import AddVisitPage from "./pages/AddVisitPage";
import AuthPage from "./pages/AuthPage";
import FinderPage from "./pages/FinderPage";
import FriendPage from "./pages/FriendPage";
import FriendsPage from "./pages/FriendsPage";
import MapPage from "./pages/MapPage";
import { Datenschutz, Impressum } from "./pages/LegalPages";
import SettingsPage from "./pages/SettingsPage";
import StatsPage from "./pages/StatsPage";
import AchievementsPage from "./pages/AchievementsPage";
import VisitsPage from "./pages/VisitsPage";

function Gate() {
  const { session, authReady } = useStore();
  const { pathname } = useLocation();
  // Rechtstexte sind auch ohne Anmeldung erreichbar (App-Store, Registrierung)
  if (!session && pathname === "/datenschutz") return <Datenschutz back="/" />;
  if (!session && pathname === "/impressum") return <Impressum back="/" />;
  if (!authReady) return <Splash />;
  if (!session) return <AuthPage />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<MapPage />} />
        <Route path="spiele" element={<VisitsPage />} />
        <Route path="spiele/neu" element={<AddVisitPage />} />
        <Route path="freunde" element={<FriendsPage />} />
        <Route path="freunde/:id" element={<FriendPage />} />
        <Route path="einstellungen" element={<SettingsPage />} />
        <Route path="einstellungen/:section" element={<SettingsPage />} />
        <Route path="profil" element={<Navigate to="/einstellungen" replace />} />
        <Route path="datenschutz" element={<Navigate to="/einstellungen/datenschutz" replace />} />
        <Route path="impressum" element={<Navigate to="/einstellungen/impressum" replace />} />
        <Route path="statistik" element={<StatsPage />} />
        <Route path="erfolge" element={<AchievementsPage />} />
        <Route path="finden" element={<FinderPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function Splash() {
  return (
    <div className="flex h-full items-center justify-center">
      <img src="/icon.svg" alt="" className="h-16 w-16 animate-pulse rounded-2xl" />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <Gate />
      </BrowserRouter>
    </StoreProvider>
  );
}
