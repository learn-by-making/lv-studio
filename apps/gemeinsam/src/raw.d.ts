/** Vite's `?raw` import: the file as a string, bundled — never fetched. */
declare module '*?raw' {
  const content: string;
  export default content;
}
