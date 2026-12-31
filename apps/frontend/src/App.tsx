import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import type { KeycloakProfile } from 'keycloak-js';
import { meQuery } from './api/users';
import { AppHeader } from './components/AppHeader';
import { ConsentOnboarding } from './components/ConsentOnboarding';
import { DemosPanel } from './components/DemosPanel';
import { MapDetailPage } from './components/MapDetailPage';
import { MatchesPage } from './components/MatchesPage';
import { MatchesTabs } from './components/MatchesTabs';
import { MapsPage } from './components/MapsPage';
import { ProfileCard } from './components/ProfileCard';
import { SteamIdOnboarding } from './components/SteamIdOnboarding';
import keycloak, { initializeKeycloak } from './keycloak';
import { usePage } from './usePage';

/** A full-screen, centred message, used while loading and when a service can't be reached. */
function CenteredScreen({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-svh place-items-center px-4 text-center">
      <div className="flex max-w-md flex-col items-center gap-4">{children}</div>
    </main>
  );
}

const retryButtonClass =
  'min-h-11 cursor-pointer rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

function App() {
  const [authenticated, setAuthenticated] = useState(false);
  // True if keycloak.init() failed (e.g. Keycloak is down). Without this we would show
  // "Loading" forever.
  const [loginFailed, setLoginFailed] = useState(false);
  const [user, setUser] = useState<KeycloakProfile | null>(null);
  // True from the moment the user confirms "Delete account" until they leave for Keycloak.
  const [deletingAccount, setDeletingAccount] = useState(false);
  // Only after login, so the request carries a token. Creates the user on first login, so it must
  // not run (e.g. when the window gets focus) once the account is being deleted.
  const me = useQuery({ ...meQuery(), enabled: authenticated && !deletingAccount });
  const { page, map, navigate } = usePage();

  useEffect(() => {
    // Initialize Keycloak
    // Share initialization across React StrictMode effect runs.
    initializeKeycloak()
      .then(authenticated => {
        setAuthenticated(authenticated);

        if (authenticated) {
          // Load user profile
          keycloak.loadUserProfile().then(profile => {
            setUser(profile);
          });
        }
      })
      .catch(() => setLoginFailed(true));
  }, []);

  if (loginFailed) {
    return (
      <CenteredScreen>
        <h1 role="alert" className="text-2xl font-extrabold tracking-tight">
          Could not reach the login service
        </h1>
        <p className="text-muted">Check your connection, then try again.</p>
        <button type="button" onClick={() => window.location.reload()} className={retryButtonClass}>
          Try again
        </button>
      </CenteredScreen>
    );
  }

  if (!authenticated || me.isPending) {
    return (
      <CenteredScreen>
        <p role="status" className="text-muted">
          Loading…
        </p>
      </CenteredScreen>
    );
  }

  if (me.isError) {
    return (
      <CenteredScreen>
        <h1 role="alert" className="text-2xl font-extrabold tracking-tight">
          Could not reach the user service
        </h1>
        <p className="text-muted">Try again in a moment.</p>
        <button type="button" onClick={() => me.refetch()} className={retryButtonClass}>
          Try again
        </button>
      </CenteredScreen>
    );
  }

  // New users must finish onboarding before they can use the app: first consent, then
  // a Steam64 ID. The user-service decides the step (and enforces the order itself).
  if (me.data.onboardingStep === 'consent') {
    return <ConsentOnboarding />;
  }
  if (me.data.onboardingStep === 'steam64_id') {
    return <SteamIdOnboarding />;
  }

  // Realm roles come from the access token (realm_access.roles). Hide Keycloak's
  // built-in roles so only our own app roles (user, admin) are shown.
  // Display only: the backend must still check roles itself on every request.
  const builtInRoles = ['offline_access', 'uma_authorization', 'default-roles-mappick'];
  const roles = (keycloak.tokenParsed?.realm_access?.roles ?? []).filter(
    role => !builtInRoles.includes(role),
  );
  const username = user?.username ?? '';

  return (
    <div className="flex min-h-svh flex-col">
      <AppHeader
        // A map's details page belongs under Maps, and the demos tab under Matches, so those stay
        // marked in the header.
        page={page === 'map' ? 'maps' : page === 'demos' ? 'matches' : page}
        onNavigate={navigate}
        username={username}
        avatarUrl={me.data.avatarUrl}
      />

      <main className="mx-auto w-full max-w-280 flex-1 px-6 pt-10 pb-12">
        {/* Always set here: onboarding is not done before a Steam64 ID is linked. */}
        {page === 'maps' && me.data.steam64Id && <MapsPage steam64Id={me.data.steam64Id} />}
        {/* key: a new map starts fresh (e.g. "Show all" closed again), not with the last map's state. */}
        {page === 'map' && map && me.data.steam64Id && (
          <MapDetailPage key={map} steam64Id={me.data.steam64Id} mapName={map} />
        )}

        {(page === 'matches' || page === 'demos') && (
          <>
            <h1 className="text-[44px] leading-[1.05] font-extrabold tracking-tighter">Matches</h1>
            <MatchesTabs current={page} />
            {/* Always set here: onboarding is not done before a Steam64 ID is linked. */}
            {page === 'matches' && me.data.steam64Id && <MatchesPage steam64Id={me.data.steam64Id} />}
            {page === 'demos' && me.data.steam64Id && <DemosPanel steam64Id={me.data.steam64Id} />}
          </>
        )}

        {page === 'settings' && (
          <div className="flex max-w-160 flex-col gap-6">
            <h1 className="text-3xl font-extrabold tracking-tight">Settings</h1>
            <ProfileCard
              me={me.data}
              username={username}
              roles={roles}
              onDeletingAccount={setDeletingAccount}
            />
          </div>
        )}
      </main>
    </div>
  )
}

export default App
