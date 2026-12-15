// The normal file `pdf-werkzeug.html`: the tool without text recognition. It never imports the recognition
// (`@lv-studio/texterkennung`), statically or dynamically: `apps/frame/src/tool-frame.test.ts` walks this file's imports.
import { start } from './start.js';

start();
