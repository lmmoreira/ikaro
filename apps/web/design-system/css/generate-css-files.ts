import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTER_FONT_FILE, buildPrototypeCss } from './build-prototype-css';

export interface GeneratedFile {
  /** Path below the repository's top-level `design-system/` folder. */
  readonly path: string;
  readonly content: string | Buffer;
}

// The stylesheet and the font it points at, as a pure function of the app's sources and the font
// package: `compile-css.mjs` writes it, `generated-files.spec.ts` compares it with what is committed.
export interface CssFileInputs {
  readonly webRoot: string;
  readonly repoRoot: string;
  /** The directory of the `@fontsource-variable/inter` package. */
  readonly fontPackageDirectory: string;
}

export async function generateCssFiles({
  webRoot,
  repoRoot,
  fontPackageDirectory,
}: CssFileInputs): Promise<GeneratedFile[]> {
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
      content: readFileSync(join(fontPackageDirectory, 'files', 'inter-latin-wght-normal.woff2')),
    },
    { path: 'fonts/OFL.txt', content: readFileSync(join(fontPackageDirectory, 'LICENSE'), 'utf8') },
  ];
}
