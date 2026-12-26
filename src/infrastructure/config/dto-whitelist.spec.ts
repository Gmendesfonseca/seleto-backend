import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';
import { ArgumentMetadata } from '@nestjs/common';
import { UpdateUserDto } from 'src/domain/users/dto/update-user.dto';
import { createValidationPipe } from './validation-pipe';

const SRC = join(__dirname, '../..');

const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
  .map((file) =>
    ts.createSourceFile(file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest, true),
  );

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

const classes = new Map<string, ts.ClassDeclaration>();
// Whole-object @Body() and @Query() parameters; a named one such as @Body('name') is not filtered.
const inputs: { kind: string; type: string; where: string }[] = [];

for (const source of sources) {
  walk(source, (node) => {
    if (ts.isClassDeclaration(node) && node.name) classes.set(node.name.text, node);
    if (!ts.isParameter(node)) return;
    for (const decorator of ts.getDecorators(node) ?? []) {
      const call = decorator.expression;
      if (!ts.isCallExpression(call)) continue;
      const kind = call.expression.getText();
      if (kind !== 'Body' && kind !== 'Query') continue;
      if (call.arguments.some(ts.isStringLiteral)) continue;
      inputs.push({
        kind,
        type: node.type?.getText() ?? 'any',
        where: `${source.fileName} ${node.parent.name?.getText()}`,
      });
    }
  });
}

function undecorated(declaration: ts.ClassDeclaration): string[] {
  const parent = declaration.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  )?.types[0];
  const inherited = parent ? undecorated(classes.get(parent.expression.getText())!) : [];
  return [
    ...inherited,
    ...declaration.members
      .filter(ts.isPropertyDeclaration)
      .filter((property) => !ts.getDecorators(property)?.length)
      .map((property) => `${declaration.name!.text}.${property.name.getText()}`),
  ];
}

describe('request whitelist', () => {
  const transform = (value: object, metadata: ArgumentMetadata) =>
    createValidationPipe().transform(value, metadata);

  it('types every body with a class, so the whitelist applies to it', () => {
    const bodies = inputs.filter((input) => input.kind === 'Body');

    expect(bodies.length).toBeGreaterThan(20);
    expect(bodies.filter((body) => !classes.has(body.type))).toEqual([]);
  });

  it('declares every input field with a decorator, or it would be dropped silently', () => {
    const missing = inputs
      .filter((input) => classes.has(input.type))
      .flatMap((input) => undecorated(classes.get(input.type)!));

    expect([...new Set(missing)]).toEqual([]);
  });

  it('drops status, type and verification flags from a user update', async () => {
    const body = {
      username: 'jane',
      name: 'Jane',
      status: 'ACTIVE',
      type: 'COMPANY',
      isVerified: true,
      is_verified: true,
      password: 'plain',
    };

    const result = await transform(body, { type: 'body', metatype: UpdateUserDto });

    expect({ ...result }).toEqual({ username: 'jane', name: 'Jane' });
  });
});
