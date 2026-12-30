import { LeetifyProfileLookup } from './components/LeetifyProfileLookup'
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { KeycloakProfile } from 'keycloak-js';
import { meQuery } from './api/users';
import { Avatar } from './components/Avatar';
import { ConsentOnboarding } from './components/ConsentOnboarding';
import { DemosPanel } from './components/DemosPanel';
import { ProfileCard } from './components/ProfileCard';
import { SteamIdOnboarding } from './components/SteamIdOnboarding';
import { UserServiceStatus } from './components/UserServiceStatus'
import keycloak, { initializeKeycloak } from './keycloak';

function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<KeycloakProfile | null>(null);
  // True from the moment the user confirms "Delete account" until they leave for Keycloak.
  const [deletingAccount, setDeletingAccount] = useState(false);
  // Only after login, so the request carries a token. Creates the user on first login, so it must
  // not run (e.g. when the window gets focus) once the account is being deleted.
  const me = useQuery({ ...meQuery(), enabled: authenticated && !deletingAccount });

  useEffect(() => {
    // Initialize Keycloak
    // Share initialization across React StrictMode effect runs.
    initializeKeycloak().then(authenticated => {
      setAuthenticated(authenticated);

      if (authenticated) {
        // Load user profile
        keycloak.loadUserProfile().then(profile => {
          setUser(profile);
        });
      }
    });
  }, []);

  const logout = () => {
    keycloak.logout();
  };

  if (!authenticated || me.isPending) {
    return <div>Loading...</div>;
  }

  if (me.isError) {
    return (
      <div role="alert">
        Could not reach the user service. <button onClick={() => me.refetch()}>Retry</button>
      </div>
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
      <div>
        <h1>Welcome, {user?.firstName} {user?.lastName}!</h1>
        <p>Email: {user?.email}</p>
        <p>Username: {user?.username}</p>
        <p>Roles: {roles.length > 0 ? roles.join(', ') : 'none'}</p>

        <h2>Your Access Token</h2>
        <pre style={{ fontSize: '10px', overflow: 'auto' }}>
          {keycloak.token}
        </pre>

        <button onClick={logout}>Logout</button>
      </div>

      <header className="sticky top-0 z-10 flex h-15 items-center gap-8 border-b border-border bg-elevated/85 px-4 backdrop-blur sm:px-8">
        <a href="/" className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight">
          <span
            aria-hidden="true"
            className="grid size-7.5 place-items-center rounded-lg bg-accent text-sm text-white"
          >
            MP
          </span>
          MapPick
        </a>
        <nav className="flex gap-6">
          <a href="/" aria-current="page" className="font-medium text-text">
            Dashboard
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-sm font-semibold sm:inline">{username}</span>
          <Avatar url={me.data.avatarUrl} name={username} className="size-9" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-275 flex-1 px-4 py-6 sm:px-8 sm:py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-extrabold tracking-tight">Dashboard</h1>
          <p className="mt-1.5 text-muted">Find the best CS2 map for you and your squad.</p>
        </div>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-5">
          <ProfileCard
            me={me.data}
            username={username}
            roles={roles}
            onDeletingAccount={setDeletingAccount}
          />
          <UserServiceStatus />
          {/* TODO(demo): demo-only lookup, replace with the import flow (see LeetifyProfileLookup). */}
          <LeetifyProfileLookup />
        </div>
        {/* Always set here: onboarding is not done before a Steam64 ID is linked. */}
        {me.data.steam64Id && <DemosPanel steam64Id={me.data.steam64Id} />}
      </main>

      <footer className="border-t border-border px-8 py-6 text-center text-sm text-muted">
        MapPick · M7011E
      </footer>
    </div>
  )
}

export default App
