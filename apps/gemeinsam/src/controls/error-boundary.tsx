/**
 * The error boundary around a whole app (LV-Studio, Wandler, PDF-Werkzeug): a render error shows a
 * short message instead of a white page. It sits outside every layout's `DesignFrame`, so it draws no
 * Design and writes no class or colour: it is styled by attribute (`data-fehlergrenze`,
 * `data-fehlergrenze-blatt`, `-knoepfe`, `-meldung`, `-text`) in `error-boundary.css` beside it, a host
 * style that each app's entry imports (`@lv-studio/gemeinsam/error-boundary.css`).
 * Its words are fixed here (impersonal), as the info view's are. Loaded by the standalone Wandler:
 * imports nothing but React.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

export const ERROR_BOUNDARY_TEXTS = {
  title: 'Diese Ansicht ist abgestürzt',
  lead: 'Beim Zeichnen der Oberfläche ist ein Fehler aufgetreten. Neu laden öffnet die App wieder.',
  leadSave:
    'Beim Zeichnen der Oberfläche ist ein Fehler aufgetreten. Das Projekt ist noch geladen: vor dem Neuladen lässt es sich als Datei sichern.',
  save: 'Projekt als Datei sichern',
  saving: 'wird gesichert …',
  reload: 'Neu laden',
  details: 'Fehlertext',
  saveFailed: (reason: string) => `Sichern ging nicht: ${reason}`,
} as const;

export interface ErrorBoundaryProps {
  children: ReactNode;
  /**
   * Save the project as a file; without it the button is not shown (Wandler, PDF-Werkzeug). Returns the
   * sentence that says what happened (shown under the buttons); a throw is shown as „Sichern ging nicht“.
   */
  onSave?: () => string | Promise<string>;
  /** Reload the page; `location.reload()` unless a test gives its own. */
  onReload?: () => void;
}

interface State {
  error: unknown;
  stack: string;
  saving: boolean;
  message: string | null;
}

const NO_ERROR: State = { error: null, stack: '', saving: false, message: null };

function errorText(error: unknown, componentStack: string): string {
  const head = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const stack = error instanceof Error && error.stack ? `\n\n${error.stack}` : '';
  const where = componentStack ? `\n\nKomponenten:${componentStack}` : '';
  return `${head}${stack}${where}`;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  override state: State = NO_ERROR;

  static getDerivedStateFromError(error: unknown): Partial<State> {
    // `null` and `undefined` can be thrown too; keep a value that says so.
    return { error: error ?? new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.setState({ stack: info.componentStack ?? '' });
    console.error('LV-Studio: Renderfehler', error);
  }

  private save = async () => {
    const { onSave } = this.props;
    if (!onSave || this.state.saving) return;
    this.setState({ saving: true, message: null });
    try {
      const message = await onSave();
      this.setState({ saving: false, message });
    } catch (e) {
      this.setState({
        saving: false,
        message: ERROR_BOUNDARY_TEXTS.saveFailed(e instanceof Error ? e.message : String(e)),
      });
    }
  };

  private reload = () => {
    if (this.props.onReload) this.props.onReload();
    else globalThis.location?.reload();
  };

  override render(): ReactNode {
    const { error, stack, saving, message } = this.state;
    if (!error) return this.props.children;
    const T = ERROR_BOUNDARY_TEXTS;
    const canSave = !!this.props.onSave;
    return (
      <div data-fehlergrenze="" role="alert">
        <div data-fehlergrenze-blatt="">
          <h1>{T.title}</h1>
          <p>{canSave ? T.leadSave : T.lead}</p>
          <div data-fehlergrenze-knoepfe="">
            {canSave && (
              <button
                type="button"
                onClick={this.save}
                disabled={saving}
                aria-busy={saving || undefined}
              >
                {saving ? T.saving : T.save}
              </button>
            )}
            <button type="button" onClick={this.reload}>
              {T.reload}
            </button>
          </div>
          {message && (
            <p data-fehlergrenze-meldung="" role="status">
              {message}
            </p>
          )}
          <details>
            <summary>{T.details}</summary>
            <pre data-fehlergrenze-text="">{errorText(error, stack)}</pre>
          </details>
        </div>
      </div>
    );
  }
}
