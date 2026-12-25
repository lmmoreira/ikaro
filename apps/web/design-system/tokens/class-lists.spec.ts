import { callAlternatives, classLists, classNames } from './class-lists';

describe('classLists', () => {
  it('reads single, double and template quotes and joins the strings of a cn() call', () => {
    const lists = classLists(
      "const a = 'text-muted-foreground'; const b = \"bg-muted\"; const c = cn('text-primary', cond && `bg-accent`);",
    );
    expect(lists).toContain('text-muted-foreground');
    expect(lists).toContain('bg-muted');
    expect(lists).toContain('text-primary bg-accent');
  });

  it('reads a template literal that spans lines', () => {
    expect(classLists('const a = `text-primary\n  bg-accent`;')).toContain(
      'text-primary\n  bg-accent',
    );
  });
});

describe('a template literal with interpolations', () => {
  const badge = "ok ? 'bg-violet-100 text-violet-700' : 'bg-gray-100 text-gray-700'";

  it('reads the literals inside ${...} as class lists of their own', () => {
    expect(classLists(`const c = \`px-2 \${${badge}}\`;`)).toEqual(
      expect.arrayContaining(['bg-violet-100 text-violet-700', 'bg-gray-100 text-gray-700']),
    );
  });

  it('gives the same lists as the cn() form', () => {
    const inCn = classLists(`cn('px-2', ${badge})`).join('|');
    expect(inCn).toContain('bg-violet-100 text-violet-700');
  });

  it('leaves no quote fragment in a class name', () => {
    expect(classNames(`const c = \`px-2 \${${badge}}\`;`).filter((n) => n.includes("'"))).toEqual(
      [],
    );
  });
});

describe('callAlternatives', () => {
  it('keeps the two branches of a ternary apart, so a pair that never coexists is not formed', () => {
    expect(callAlternatives("'p-2', on ? 'text-white' : 'bg-white'")).toEqual([
      'p-2 text-white',
      'p-2 bg-white',
    ]);
  });

  it('joins the fixed arguments with each branch of every ternary', () => {
    expect(callAlternatives("'a', x ? 'b' : 'c', y ? 'd' : 'e'")).toEqual([
      'a b d',
      'a b e',
      'a c d',
      'a c e',
    ]);
  });

  it('does not read an optional chain as a ternary', () => {
    expect(callAlternatives("'a', item?.name && 'b'")).toEqual(['a b']);
  });

  it('ignores a comma inside a nested call', () => {
    expect(callAlternatives("'a', fn(x, 'y'), 'z'")).toEqual(['a y z']);
  });
});

describe('classNames', () => {
  it('splits every literal into its class names, variants kept', () => {
    expect(classNames("const a = 'p-2 hover:bg-muted';")).toEqual(['p-2', 'hover:bg-muted']);
  });
});
