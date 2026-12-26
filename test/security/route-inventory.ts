import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface InventoryRow {
  route: string;
  accessClass: string;
}

export function readInventory(): InventoryRow[] {
  const doc = readFileSync(join(__dirname, '../../docs/security/route-ownership.md'), 'utf8');
  return [...doc.matchAll(/^\| `((?:GET|POST|PUT|PATCH|DELETE) [^`]+)` \| (\w+) \|/gm)].map(
    ([, route, accessClass]) => ({ route, accessClass }),
  );
}

// A literal segment wins over a parameter: /vacancies/reorder is not /vacancies/:id.
export function matchRoute(rows: InventoryRow[], method: string, url: string): string | undefined {
  const path = url.split('?')[0];
  const params = (route: string) => route.split(':').length;
  return rows
    .filter(({ route }) => {
      const [verb, pattern] = route.split(' ');
      return (
        verb === method.toUpperCase() &&
        new RegExp(`^${pattern.replace(/:\w+/g, '[^/]+')}$`).test(path)
      );
    })
    .sort((a, b) => params(a.route) - params(b.route))[0]?.route;
}
