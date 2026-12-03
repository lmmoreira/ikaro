/** `<base>/ikaro`: the folder every cache of this repository lives in (see the `.cjs`). */
export function jestCacheRoot(): string;

/** `<base>/ikaro/jest/<name>`: the Jest cache of one config, never under `os.tmpdir()`. */
export function jestCacheDirectory(name: string): string;
