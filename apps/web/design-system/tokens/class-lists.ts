// The class lists a source file builds, read from its string literals. Shared by the contrast
// sweep (`contrast.spec.ts`) and the foundation source scans (`catalog/foundations/source-scans.ts`).
// A static reader, not a renderer: a class built from a variable, or a background inherited from an
// ancestor, is not seen.

const LITERAL = /'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g;

// A template literal reads as its own text plus the literals inside its `${...}` expressions, so
// `\`px-2 ${ok ? 'bg-a text-b' : 'bg-c text-d'}\`` yields the outer classes and both branches.
function templateStrings(template: string): string[] {
  const inner: string[] = [];
  let outside = '';
  let index = 0;
  while (index < template.length) {
    if (!template.startsWith('${', index)) {
      outside += template[index];
      index += 1;
      continue;
    }
    let depth = 1;
    let end = index + 2;
    while (depth > 0 && end < template.length) {
      if (template[end] === '{') depth += 1;
      if (template[end] === '}') depth -= 1;
      end += 1;
    }
    inner.push(...strings(template.slice(index + 2, end - 1)));
    outside += ' ';
    index = end;
  }
  return [outside, ...inner];
}

function strings(text: string): string[] {
  return [...text.matchAll(LITERAL)].flatMap(([, single, double, template]) =>
    template === undefined ? [single ?? double ?? ''] : templateStrings(template),
  );
}

// The text between the parentheses of a call that starts at `open` (the index after `(`).
function callBody(source: string, open: number): string {
  let depth = 1;
  let index = open;
  while (depth > 0 && index < source.length) {
    if (source[index] === '(') depth += 1;
    if (source[index] === ')') depth -= 1;
    index += 1;
  }
  return source.slice(open, index - 1);
}

// The arguments of a call, split on the commas that sit outside every bracket and string.
function topLevelArguments(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char;
    } else if ('([{'.includes(char)) {
      depth += 1;
    } else if (')]}'.includes(char)) {
      depth -= 1;
    } else if (char === ',' && depth === 0) {
      parts.push(body.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(body.slice(start));
  return parts;
}

// The index of the `:` that closes the `? a : b` of one conditional argument, outside brackets and strings.
function ternaryColon(argument: string): number {
  let depth = 0;
  let quote: string | null = null;
  let seenQuestion = false;
  for (let index = 0; index < argument.length; index += 1) {
    const char = argument[index];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char;
    } else if ('([{'.includes(char)) {
      depth += 1;
    } else if (')]}'.includes(char)) {
      depth -= 1;
    } else if (depth === 0 && char === '?' && argument[index + 1] !== '.') {
      seenQuestion = true;
    } else if (depth === 0 && seenQuestion && char === ':') {
      return index;
    }
  }
  return -1;
}

const MAX_ALTERNATIVES = 64;

// Every class list one `cn(...)` or `clsx(...)` call can draw. The strings of the arguments apply to
// the same element, except that the two branches of a ternary argument (`a ? 'x' : 'y'`) never
// coexist: each branch is its own alternative, so a pair that only appears by joining both is not
// reported.
export function callAlternatives(body: string): string[] {
  let alternatives: string[][] = [[]];
  for (const argument of topLevelArguments(body)) {
    const colon = ternaryColon(argument);
    const branches =
      colon === -1
        ? [strings(argument)]
        : [strings(argument.slice(0, colon)), strings(argument.slice(colon + 1))];
    alternatives = alternatives
      .flatMap((base) => branches.map((branch) => [...base, ...branch]))
      .slice(0, MAX_ALTERNATIVES);
  }
  return alternatives.map((parts) => parts.join(' '));
}

// Every class list a source file builds: each quoted string (single, double or template quote, over
// several lines), plus the alternatives of each `cn(...)` or `clsx(...)` call.
export function classLists(source: string): string[] {
  const lists = strings(source);
  for (const call of source.matchAll(/\b(?:cn|clsx)\(/g)) {
    lists.push(...callAlternatives(callBody(source, call.index + call[0].length)));
  }
  return lists;
}

// Every class name in the file, with its variant prefixes (`hover:`, `md:`) kept.
export function classNames(source: string): string[] {
  return strings(source).flatMap((list) => list.split(/\s+/).filter((name) => name !== ''));
}
