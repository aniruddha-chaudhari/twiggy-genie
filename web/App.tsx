import { useEffect, useState } from 'react';
import type { Profile } from '../src/contract.js';
import { ErrorNote } from './components/ErrorNote.js';
import { Header } from './components/Header.js';
import { api } from './lib/api.js';
import { errorCode, type WebErrorCode } from './lib/errors.js';
import { useGenie } from './lib/genie.js';
import { goTo, useRoute } from './lib/route.js';
import { AuthPage } from './pages/AuthPage.js';
import { GeniePage } from './pages/GeniePage.js';
import { ProfilePage } from './pages/ProfilePage.js';
import { TokensPage } from './pages/TokensPage.js';

/** Finds out who is signed in, then shows either the login page or the app. */
export function App() {
  // undefined = still checking, null = signed out
  const [profile, setProfile] = useState<Profile | null>();
  const [error, setError] = useState<WebErrorCode | null>(null);

  async function loadProfile() {
    setError(null);
    try {
      setProfile(await api.me());
    } catch (err) {
      const code = errorCode(err);
      if (code === 'UNAUTHORIZED') setProfile(null);
      else setError(code);
    }
  }

  useEffect(() => { void loadProfile(); }, []);

  if (error) return <main className="splash"><ErrorNote code={error} onRetry={loadProfile} /></main>;
  if (profile === undefined) return <main className="splash" role="status">Loading…</main>;
  if (profile === null) return <AuthPage onSignedIn={loadProfile} />;
  // The key gives each user a fresh chat.
  return <SignedIn key={profile.id} profile={profile} onProfile={setProfile} />;
}

function SignedIn({ profile, onProfile }: { profile: Profile; onProfile: (profile: Profile | null) => void }) {
  const route = useRoute();
  const genie = useGenie(); // lives here so the chat survives a visit to another page

  async function logOut() {
    await api.logOut().catch(() => undefined);
    goTo('chat');
    onProfile(null);
  }

  return (
    <div className="app">
      <Header route={route} profile={profile} onLogOut={logOut} />
      {route === 'chat' && <GeniePage genie={genie} profile={profile} />}
      {route === 'profile' && <ProfilePage profile={profile} onSaved={onProfile} />}
      {route === 'tokens' && <TokensPage />}
    </div>
  );
}
