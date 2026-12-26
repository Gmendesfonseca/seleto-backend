import { RequestMethod, Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { AppModule } from '../../src/app.module';
import { readInventory } from './route-inventory';

const metadata = (key: string, target: object) => Reflect.getMetadata(key, target);

function controllersOf(entry: unknown, seen = new Set<unknown>()): Type[] {
  const dynamic = entry as { module?: Type; imports?: unknown[]; controllers?: Type[] };
  const moduleClass = dynamic?.module ?? (entry as Type);
  if (typeof moduleClass !== 'function' || seen.has(entry)) return [];
  seen.add(entry);
  const imports = [...(metadata('imports', moduleClass) ?? []), ...(dynamic.imports ?? [])];
  return [
    ...(metadata('controllers', moduleClass) ?? []),
    ...(dynamic.controllers ?? []),
    ...imports.flatMap((imported) => controllersOf(imported, seen)),
  ];
}

function routesOf(controller: Type): string[] {
  const base: string = metadata(PATH_METADATA, controller);
  return Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
    const handler = controller.prototype[name];
    const method: RequestMethod | undefined =
      typeof handler === 'function' ? metadata(METHOD_METADATA, handler) : undefined;
    if (method === undefined) return [];
    const path = [base, metadata(PATH_METADATA, handler)]
      .join('/')
      .split('/')
      .filter(Boolean)
      .join('/');
    return [`${RequestMethod[method]} /${path}`];
  });
}

describe('route inventory (e2e)', () => {
  it('lists exactly the routes the application registers', () => {
    const registered = [...new Set(controllersOf(AppModule))].flatMap(routesOf).sort();
    const listed = readInventory()
      .map((row) => row.route)
      .sort();

    expect(registered.length).toBeGreaterThan(0);
    expect(listed).toEqual(registered);
  });
});
