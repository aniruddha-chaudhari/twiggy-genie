import type { Profile } from '../../src/contract.js';
import type { Route } from '../lib/route.js';
import { Brand } from './Brand.js';

const LINKS: { route: Route; href: string; label: string }[] = [
  { route: 'chat', href: '#/', label: 'Order' },
  { route: 'profile', href: '#/profile', label: 'Profile' },
  { route: 'tokens', href: '#/tokens', label: 'Connect' },
];

export function Header({ route, profile, onLogOut }: { route: Route; profile: Profile; onLogOut: () => void }) {
  return (
    <header className="header">
      <a className="brand-link" href="#/"><Brand /></a>
      <nav aria-label="Main">
        {LINKS.map((link) => (
          <a key={link.route} href={link.href} aria-current={route === link.route ? 'page' : undefined}>{link.label}</a>
        ))}
      </nav>
      <span className="who">{profile.name}</span>
      <button type="button" className="link-button" onClick={onLogOut}>Log out</button>
    </header>
  );
}
