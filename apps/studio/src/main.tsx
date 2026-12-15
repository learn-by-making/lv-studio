// The normal file `lv-studio.html`: LV-Studio without text recognition. It never imports the recognition
// (`@lv-studio/texterkennung`, `@lv-studio/gemeinsam/texterkennung`), statically or dynamically:
// `apps/frame/src/tool-frame.test.ts` walks this file's imports, and the build stops if a trace of it is in the page.
import { start } from './start.js';

start();
