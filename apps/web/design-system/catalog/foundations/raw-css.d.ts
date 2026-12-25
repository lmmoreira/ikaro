// A stylesheet imported as text (`?raw`): the foundation entries read `globals.css` and Tailwind's
// theme in the browser, where there is no file system.
declare module '*.css?raw' {
  const css: string;
  export default css;
}
