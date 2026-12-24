import { type FormEvent, useState } from 'react';
import { Brand } from '../components/Brand.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { api } from '../lib/api.js';
import { goTo } from '../lib/route.js';
import { useAction } from '../lib/useAction.js';
import { PixelScene } from '../pixels/PixelScene.js';
import { Sprite } from '../pixels/Sprite.js';

export function AuthPage({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const form = useAction();
  const demo = useAction();
  const signingUp = mode === 'signup';
  const busy = form.busy || demo.busy;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email'));
    const password = String(data.get('password'));
    void form.run(async () => {
      if (signingUp) {
        await api.signUp({ name: String(data.get('name')), email, password });
        goTo('profile'); // a new user needs an address and food rules first
      } else {
        await api.logIn({ email, password });
      }
      await onSignedIn();
    });
  }

  function tryDemo() {
    void demo.run(async () => {
      await api.tryDemo();
      goTo('chat');
      await onSignedIn();
    });
  }

  const formErrorText = form.error === 'UNAUTHORIZED' ? 'That email and password do not match.'
    : form.error === 'CONFLICT' ? 'That email already has an account. Log in instead.'
    : form.error === 'RATE_LIMITED' ? 'Too many tries. Wait a minute, then try again.'
    : undefined;

  return (
    <main className="auth">
      <section className="pitch">
        <Brand />
        <h1>Tell Genie what you’re craving.</h1>
        <p>It finds the food, sticks to your diet, allergies and budget, and orders only when you say yes.</p>
        <button type="button" className="button dark large" disabled={busy} onClick={tryDemo}>
          {demo.busy ? 'Setting up…' : 'Try demo'}
        </button>
        <p className="mono">No sign-up needed. Restaurants and delivery are simulated.</p>
        <ErrorNote code={demo.error} text={demo.error === 'RATE_LIMITED' ? 'Too many demos were started just now. Try again in a minute.' : undefined} />
      </section>

      <div className="scene">
        <PixelScene />
        <span className="floating-genie"><Sprite name="genie" size={96} /></span>
        <section className="auth-form" aria-labelledby="auth-title">
        <h2 id="auth-title">{signingUp ? 'Create an account' : 'Log in'}</h2>
        <form onSubmit={submit}>
          {signingUp && <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>}
          <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          <label>
            Password
            <input name="password" type="password" required minLength={signingUp ? 8 : undefined}
              autoComplete={signingUp ? 'new-password' : 'current-password'} aria-describedby={signingUp ? 'password-hint' : undefined} />
          </label>
          {signingUp && <p id="password-hint" className="hint">At least 8 characters.</p>}
          <ErrorNote code={form.error} text={formErrorText} />
          <button type="submit" className="button dark wide" disabled={busy}>{signingUp ? 'Create account' : 'Log in'}</button>
        </form>
        <button type="button" className="link-button" onClick={() => { setMode(signingUp ? 'login' : 'signup'); form.clearError(); }}>
          {signingUp ? 'I already have an account' : 'Create an account instead'}
        </button>
        </section>
      </div>
    </main>
  );
}
