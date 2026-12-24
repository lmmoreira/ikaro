import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTER_FONT_FILE, buildPrototypeCss } from './build-prototype-css';

export interface GeneratedFile {
  /** Path below the repository's top-level `design-system/` folder. */
  readonly path: string;
  readonly content: string | Buffer;
}

// The stylesheet and the font it points at, as a pure function of the app's sources and the vendored
// font: `compile-css.mjs` writes it, `css.spec.ts` compares it with what is committed.
//
// The font is the file the app itself serves. `next/font/google` downloads Google's build of Inter
// (latin subset, variable weight) at build time, and it differs from every `@fontsource-variable/inter`
// release, so it is vendored in `css/fonts/` (SIL OFL, licence beside it) and pinned by hash in
// `css.spec.ts`. To refresh it after the app's Inter changes: save the latin `.woff2` the running app
// requests for Inter (browser network panel, `/_next/static/media/…`), replace `css/fonts/inter-latin.woff2`,
// update the hash in `css.spec.ts`, then run `pnpm design-system:css`.
export interface CssFileInputs {
  readonly webRoot: string;
  readonly repoRoot: string;
}

export async function generateCssFiles({
  webRoot,
  repoRoot,
}: CssFileInputs): Promise<GeneratedFile[]> {
  const vendoredFonts = join(webRoot, 'design-system', 'css', 'fonts');
  const globalsPath = join(webRoot, 'app', 'globals.css');
  const css = await buildPrototypeCss({
    globalsPath,
    globalsCss: readFileSync(globalsPath, 'utf8'),
    base: webRoot,
    hotsiteDefaultsCss: readFileSync(
      join(repoRoot, 'design-system', 'tokens', 'hotsite-defaults.css'),
      'utf8',
    ),
  });
  return [
    { path: 'css/prototype.css', content: css },
    {
      path: `fonts/${INTER_FONT_FILE}`,
      content: readFileSync(join(vendoredFonts, INTER_FONT_FILE)),
    },
    { path: 'fonts/OFL.txt', content: readFileSync(join(vendoredFonts, 'OFL.txt'), 'utf8') },
  ];
}
