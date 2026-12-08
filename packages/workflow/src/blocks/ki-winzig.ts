import { aiBlock } from './ai-block.js';

export const kiWinzigBlock = aiBlock('ki-winzig', 'KIW', 'KI winzig (im Browser)', {
  short: 'Geplant: ein kleines Modell im Browser, nichts verlässt den Rechner',
  long: 'Geplant, noch ohne Laufzeit: das Modell soll in der Seite über WebGPU rechnen. Die Gewichte müssten einmal als Datei gewählt werden, denn ein Laden aus dem Netz bräche die Kein-Netz-Regel. Ob ein kleines Modell reicht, misst erst der Eval-Harness.',
});
