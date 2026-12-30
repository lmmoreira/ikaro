// What the dependency cruise leaves out of the graph. `dist` is excluded only at a project's own
// root: an edge into a sibling package resolves to ../../packages/<name>/dist, and dropping it
// would blind every rule about that import.
module.exports =
  '^dist(/|$)|(^|/)(node_modules|[.]next|storybook-static)(/|$)|(^|/)(vitest|playwright|eslint)[.]config[.][cm]?[jt]s$|(^|/)design-system/(run-ts[.]mjs|tokens/generate-tokens[.]mjs|css/compile-css[.]mjs|css/build-prototype-css[.]ts|pages/expand-pages[.]mjs|catalog/config/main[.]ts|catalog/stories[.]ts)$|(^|/)next-env[.]d[.]ts$';
