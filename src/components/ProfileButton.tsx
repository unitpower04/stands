import { Link } from "react-router";
import { useStore } from "../lib/store";
import { Avatar } from "../pages/FriendsPage";

/** Runder Knopf oben rechts → Profil & Einstellungen */
export function ProfileButton() {
  const { profile } = useStore();
  return (
    <Link to="/einstellungen" aria-label="Profil und Einstellungen" className="shrink-0 rounded-full ring-2 ring-line transition hover:ring-accent">
      <Avatar name={profile?.display_name || "?"} size={34} />
    </Link>
  );
}
