import { buildHotsiteDefaults } from './build-hotsite-defaults';
import { buildIkTokens } from './ik-tokens';
import { readSemanticTokens } from './read-semantic-tokens';
import { type TokenFile, renderTokenFiles } from './render-token-files';

export interface TokenInputs {
  readonly globalsCss: string;
  readonly tailwindThemeCss: string;
}

// The whole pipeline as a pure function of the two stylesheets; `generate-tokens.mjs` only reads
// them and writes the result, so the same call is what the specs run.
export function generateTokenFiles({ globalsCss, tailwindThemeCss }: TokenInputs): TokenFile[] {
  const semantic = readSemanticTokens(globalsCss);
  return renderTokenFiles({
    semantic,
    hotsite: buildHotsiteDefaults(),
    ik: buildIkTokens(semantic, tailwindThemeCss),
  });
}
