import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import Layout from "./components/Layout";
import { StoreProvider, useStore } from "./lib/store";
import AddVisitPage from "./pages/AddVisitPage";
import AuthPage from "./pages/AuthPage";
import FriendPage from "./pages/FriendPage";
import FriendsPage from "./pages/FriendsPage";
import MapPage from "./pages/MapPage";
import ProfilePage from "./pages/ProfilePage";
import StatsPage from "./pages/StatsPage";
import VisitsPage from "./pages/VisitsPage";

function Gate() {
  const { session, authReady } = useStore();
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
        <Route path="profil" element={<ProfilePage />} />
        <Route path="statistik" element={<StatsPage />} />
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
