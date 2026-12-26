// What the compiled prototype stylesheet defines, for the specs that check generated HTML against it.

// Every `.class` a selector of the stylesheet names, with the CSS escapes (`\:`, `\/`, `\[`) undone.
export function classesInStylesheet(css: string): Set<string> {
  const names = new Set<string>();
  for (const match of css.matchAll(/\.((?:\\.|[A-Za-z0-9_-])+)/g)) {
    names.add(match[1].replace(/\\(.)/g, '$1'));
  }
  return names;
}

// Classes that carry no rule on purpose: Tailwind marker classes, the icon library's own names and
// react-day-picker's hook classes (`rdp-weeks`, `rdp-range_start`): the app styles the grid through
// its `classNames` map, so a hook the map does not name stays as a bare marker.
export const UNSTYLED_BY_DESIGN = /^(group|peer|lucide(-[a-z0-9-]+)?|rdp-[a-z_]+)$/;

// The classes of `html` that the stylesheet does not define: an element carrying one renders without
// the rule its author meant.
export function unresolvedClasses(html: string, known: ReadonlySet<string>): string[] {
  const missing = new Set<string>();
  for (const match of html.matchAll(/class="([^"]*)"/g)) {
    // The serialiser escapes `&`, `<` and `>` in an attribute (`[&>svg]:size-4`).
    const attribute = match[1].replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
    for (const name of attribute.split(/\s+/).filter(Boolean)) {
      // `group/name` and `group-hover/name` style names are modifiers of a marker class.
      if (!known.has(name) && !UNSTYLED_BY_DESIGN.test(name) && !name.startsWith('group/')) {
        missing.add(name);
      }
    }
  }
  return [...missing];
}
