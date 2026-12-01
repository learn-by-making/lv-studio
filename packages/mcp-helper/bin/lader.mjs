// Resolve hook for running the TypeScript sources with Node's built-in type
// stripping (Node >= 22.18 / 23.6), without tsx or a bundler: the workspace
// packages import `./x.js` while the file on disk is `./x.ts`.
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (err) {
    if (specifier.endsWith('.js') && (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('file:'))) {
      return next(specifier.slice(0, -3) + '.ts', context);
    }
    throw err;
  }
}`),
  import.meta.url,
);
