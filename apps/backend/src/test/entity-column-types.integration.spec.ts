// @tier standard

import 'reflect-metadata';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { getMetadataArgsStorage } from 'typeorm';

// Jest compiles TypeScript file by file, without type information (`tsconfig.jest.json`). A property
// typed with a type alias, a union or an imported enum then reflects as `Object` instead of the
// `String` the full compiler resolves it to. A column that declares no `type` takes the reflected
// one (TypeORM's `@Column` copies it into `options.type`), so it would end up as `Object`, which no
// database column can be: every column of such a property must declare its `type`.
const SRC = join(__dirname, '..');

function entityFiles(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      entityFiles(path, found);
    } else if (name.endsWith('.entity.ts')) {
      found.push(path);
    }
  }
  return found;
}

describe('TypeORM column types under per-file compilation', () => {
  beforeAll(async () => {
    await Promise.all(entityFiles(SRC).map((file) => import(file)));
  });

  it('loads every entity of the backend', () => {
    expect(getMetadataArgsStorage().columns.length).toBeGreaterThan(300);
  });

  it('gives no column the reflected type Object', () => {
    const offenders = getMetadataArgsStorage()
      .columns.filter((column) => Object.is(column.options.type, Object))
      .map((column) => `${(column.target as { name: string }).name}.${column.propertyName}`);

    expect(offenders).toEqual([]);
  });
});
