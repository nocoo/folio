export type Route =
  | { page: 'list' }
  | { page: 'likes' }
  | { page: 'marks' }
  | { page: 'model'; id: string }
  | { page: 'album'; id: string }
  | { page: 'settings' };

export function parseRoute(hash: string): Route {
  const cleaned = hash.replace(/^#/, '').replace(/^\/+/, '');
  if (!cleaned) return { page: 'list' };
  const parts = cleaned.split('/').map((part) => decodeURIComponent(part));
  if (parts[0] === 'likes' || parts[0] === 'favorites')
    return { page: 'likes' };
  if (parts[0] === 'marks') return { page: 'marks' };
  if (parts[0] === 'settings') return { page: 'settings' };
  if (parts[0] === 'models' && parts[1]) return { page: 'model', id: parts[1] };
  if (parts[0] === 'albums' && parts[1]) return { page: 'album', id: parts[1] };
  return { page: 'list' };
}

export function formatRoute(route: Route): string {
  switch (route.page) {
    case 'list':
      return '#/';
    case 'likes':
      return '#/likes';
    case 'marks':
      return '#/marks';
    case 'settings':
      return '#/settings';
    case 'model':
      return `#/models/${encodeURIComponent(route.id)}`;
    case 'album':
      return `#/albums/${encodeURIComponent(route.id)}`;
  }
}
