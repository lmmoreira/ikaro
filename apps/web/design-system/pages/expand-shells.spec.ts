import { describe, expect, it } from 'vitest';
import { type ShellCatalog, SLOT_MARKER, expandPage } from './expand-shells';

const catalog: ShellCatalog = {
  variants: [
    {
      file: 'dashboard/manager-bookings.html',
      name: 'dashboard',
      attrs: { role: 'manager', route: '/dashboard/bookings' },
      slot: true,
    },
    {
      file: 'dashboard/staff-bookings.html',
      name: 'dashboard',
      attrs: { role: 'staff', route: '/dashboard/bookings' },
      slot: true,
    },
    {
      file: 'dashboard/manager-bookings-booking-1.html',
      name: 'dashboard',
      attrs: { role: 'manager', route: '/dashboard/bookings/booking-1' },
      slot: true,
    },
    { file: 'hotsite/footer.html', name: 'hotsite-footer', attrs: {}, slot: false },
  ],
  read: (file) =>
    ({
      'dashboard/manager-bookings.html': `<aside>manager</aside><main>${SLOT_MARKER}</main><nav>bottom</nav>`,
      'dashboard/staff-bookings.html': `<aside>staff</aside><main>${SLOT_MARKER}</main>`,
      'dashboard/manager-bookings-booking-1.html': `<aside>manager</aside><main>${SLOT_MARKER}</main>`,
      'hotsite/footer.html': '<footer>© 2026</footer>',
    })[file] ?? '',
};

const DIRECTIVE = '<!-- ds:include dashboard role=manager route=/dashboard/bookings -->';
const page = (content: string): string =>
  `<html><body>\n${DIRECTIVE}\n${content}\n<!-- /ds:include -->\n</body></html>`;

describe('expandPage', () => {
  it('wraps the author content in the generated chrome', () => {
    const out = expandPage(page('<p>hello</p>'), catalog);
    expect(out).toContain('<!-- ds:chrome --><aside>manager</aside><main><!-- /ds:chrome -->');
    expect(out).toContain('<!-- ds:content -->\n<p>hello</p>\n<!-- /ds:content -->');
    expect(out).toContain('<!-- ds:chrome --></main><nav>bottom</nav><!-- /ds:chrome -->');
  });

  it('is idempotent: expanding twice equals expanding once', () => {
    const once = expandPage(page('<p>hello</p>'), catalog);
    expect(expandPage(once, catalog)).toBe(once);
  });

  it('keeps the author content byte for byte, whitespace and markup included', () => {
    const content = '  <ul>\n\t<li class="x">a &amp; b</li>\n  </ul>\n\n  <!-- a comment -->';
    const once = expandPage(page(content), catalog);
    const again = expandPage(once, catalog);
    expect(again).toContain(`<!-- ds:content -->\n${content}\n<!-- /ds:content -->`);
  });

  it('keeps a content marker written inside the author content, on the first and every later expansion', () => {
    const content =
      "<script>const sample = '<!-- ds:content -->keep<!-- /ds:content -->';</script><p>text</p>";
    const once = expandPage(page(content), catalog);
    expect(once).toContain(content);
    expect(expandPage(once, catalog)).toBe(once);
  });

  it('replaces only the chrome when a shell changed', () => {
    const once = expandPage(page('<p>keep me</p>'), catalog);
    const changed: ShellCatalog = {
      ...catalog,
      read: (file) => catalog.read(file).replace('manager', 'MANAGER'),
    };
    const next = expandPage(once, changed);
    expect(next).toContain('<aside>MANAGER</aside>');
    expect(next).not.toContain('<aside>manager</aside>');
    expect(next).toContain('<p>keep me</p>');
  });

  it('matches attributes in any order and picks the right variant', () => {
    const out = expandPage(
      page('x').replace(
        DIRECTIVE,
        '<!-- ds:include dashboard route=/dashboard/bookings role=staff -->',
      ),
      catalog,
    );
    expect(out).toContain('<aside>staff</aside>');
  });

  // A drill-down page names its fixture route exactly: a list route and its detail route are two
  // shells, and a route the generator has no fixture for is refused, never matched by prefix.
  it('picks a drill-down variant by its exact route, not by the list route it hangs from', () => {
    const detail = expandPage(
      page('x').replace('route=/dashboard/bookings', 'route=/dashboard/bookings/booking-1'),
      catalog,
    );
    expect(detail).toContain('<aside>manager</aside><main>');
    expect(detail).not.toContain('<nav>bottom</nav>');
    expect(expandPage(page('x'), catalog)).toContain('<nav>bottom</nav>');
  });

  it('refuses a drill-down route with no fixture, naming the routes it has', () => {
    expect(() =>
      expandPage(
        page('x').replace('route=/dashboard/bookings', 'route=/dashboard/bookings/booking-2'),
        catalog,
      ),
    ).toThrow(/no such shell[\s\S]*route=\/dashboard\/bookings\/booking-1/);
  });

  it('replaces the whole region of a fragment', () => {
    const out = expandPage(
      'a\n<!-- ds:include hotsite-footer -->\nold\n<!-- /ds:include -->\nb',
      catalog,
    );
    expect(out).toBe(
      'a\n<!-- ds:include hotsite-footer -->\n<!-- ds:chrome --><footer>© 2026</footer><!-- /ds:chrome -->\n<!-- /ds:include -->\nb',
    );
    expect(expandPage(out, catalog)).toBe(out);
  });

  it('leaves a page without a directive untouched', () => {
    expect(expandPage('<p>plain</p>', catalog)).toBe('<p>plain</p>');
  });

  it('expands several includes in one page', () => {
    const two = `${page('one')}\n${page('two').replace('role=manager', 'role=staff')}`;
    const out = expandPage(two, catalog);
    expect(out).toContain('<aside>manager</aside>');
    expect(out).toContain('<aside>staff</aside>');
    expect(expandPage(out, catalog)).toBe(out);
  });

  describe('refuses a page it cannot expand safely', () => {
    it('an unknown shell, naming the known ones', () => {
      expect(() =>
        expandPage(page('x').replace('dashboard role=manager', 'dashboard role=owner'), catalog),
      ).toThrow(/no such shell[\s\S]*role=manager/);
      expect(() => expandPage(page('x').replace('dashboard', 'nothing'), catalog)).toThrow(
        /no such shell/,
      );
    });

    it('an attribute that is not key=value', () => {
      expect(() => expandPage(page('x').replace('role=manager', 'manager'), catalog)).toThrow(
        /not key=value/,
      );
    });

    it('a directive without its closing marker', () => {
      expect(() => expandPage(`${DIRECTIVE}\nx`, catalog)).toThrow(/no matching/);
    });

    it('a closing marker without a directive', () => {
      expect(() => expandPage('x\n<!-- /ds:include -->', catalog)).toThrow(/without a ds:include/);
    });

    it('a directive or a closing marker written slightly wrong, so a shell is never silently absent', () => {
      expect(() =>
        expandPage('<!-- ds:include dashboard-->\nx\n<!-- /ds:include -->', catalog),
      ).toThrow(/malformed/);
      expect(() => expandPage('<!-- ds:include dashboard', catalog)).toThrow(/malformed/);
      expect(() => expandPage(`${page('x')}\n<!--/ds:include-->`, catalog)).toThrow(/malformed/);
    });

    it('nested includes', () => {
      expect(() => expandPage(page(page('x')), catalog)).toThrow(/cannot be nested/);
    });

    it('a generated frame with a missing or broken content marker, so a re-run cannot swallow author content', () => {
      const expanded = expandPage(page('x'), catalog);
      expect(() => expandPage(expanded.replace('<!-- /ds:content -->', ''), catalog)).toThrow(
        /malformed/,
      );
      expect(() => expandPage(expanded.replace('<!-- ds:content -->', ''), catalog)).toThrow(
        /malformed/,
      );
    });

    it('a shell file that has no content slot', () => {
      const broken: ShellCatalog = { ...catalog, read: () => '<main></main>' };
      expect(() => expandPage(page('x'), broken)).toThrow(/expected one/);
    });
  });
});
