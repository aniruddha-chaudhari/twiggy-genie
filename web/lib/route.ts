import { useEffect, useState } from 'react';

/** Pages live in the URL hash, because the server only serves the app at `/`. */
export type Route = 'chat' | 'profile' | 'tokens';

function currentRoute(): Route {
  const name = window.location.hash.replace('#/', '');
  return name === 'profile' || name === 'tokens' ? name : 'chat';
}

export function goTo(route: Route) {
  window.location.hash = route === 'chat' ? '#/' : `#/${route}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(currentRoute);
  useEffect(() => {
    const update = () => setRoute(currentRoute());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return route;
}
