// @vitest-environment jsdom
/**
 * The Design's controls take a `tip` (NF8c): the explanation of a control is its tooltip and its accessible
 * description, the visible word (or `label`) stays its name, and no element is wrapped around it for the title.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { plainDesign } from './design-plain.js';
import { Segments } from './kit.js';

afterEach(() => cleanup());

const design = plainDesign('frame', 'fr');
const { ui } = design;
const draw = (part: React.ReactNode) => render(<DesignFrame value={design}>{part}</DesignFrame>);
const nothing = () => {};

describe('a tip on the Design’s controls', () => {
  it('a button: the tip is its tooltip and description, the word or the label its name', () => {
    draw(
      <>
        <ui.Button tip="Liest die Datei ein." onClick={nothing}>
          Datei lesen
        </ui.Button>
        <ui.Button label="Schließen" tip="Esc schließt" onClick={nothing}>
          ✕
        </ui.Button>
        <ui.Button label="Stand entfernen" onClick={nothing}>
          ✕
        </ui.Button>
      </>,
    );
    const read = screen.getByRole('button', { name: 'Datei lesen' });
    expect(read.getAttribute('title')).toBe('Liest die Datei ein.');
    const close = screen.getByRole('button', { name: 'Schließen' });
    expect(close.getAttribute('title')).toBe('Esc schließt');
    // Without a tip the label stays the tooltip, as before.
    expect(screen.getByRole('button', { name: 'Stand entfernen' }).getAttribute('title')).toBe('Stand entfernen');
    expect(read.parentElement?.hasAttribute('title')).toBe(false);
  });

  it('a switch: the tip on the switch itself', () => {
    draw(<ui.Switch on={false} label="Prüfpunkt ◆ am Ausgang" field="checkpoint" tip="Was dahinter läuft, gilt als „ungeprüft“." onSwitch={nothing} />);
    const sw = screen.getByRole('switch', { name: 'Prüfpunkt ◆ am Ausgang' });
    expect(sw.getAttribute('title')).toBe('Was dahinter läuft, gilt als „ungeprüft“.');
    expect(sw.hasAttribute('disabled')).toBe(false);
  });

  it('a switch that cannot act now: disabled, its reason as the tip', () => {
    draw(<ui.Switch on={false} label="Prüfpunkt ◆ am Ausgang" field="checkpoint" tip="Graph gesperrt" disabled onSwitch={nothing} />);
    const sw = screen.getByRole('switch', { name: 'Prüfpunkt ◆ am Ausgang' });
    expect(sw.hasAttribute('disabled')).toBe(true);
    expect(sw.getAttribute('title')).toBe('Graph gesperrt');
  });

  it('a labelled field: the tooltip on the whole label, the field describes itself by the tip', () => {
    draw(
      <>
        <ui.Input label="Muster" value="" onChange={nothing} tip="Platzhalter: {datum}" />
        <ui.Choice label="Listenart" name="art" value="a" options={[{ value: 'a', label: 'A' }]} onChoice={nothing} tip="Welche Spalten gelten." />
        <ui.Tick label="ohne Menge" on={false} onSwitch={nothing} tip="Positionen ohne Menge gehen mit." />
        <ui.TextField label="Synonyme" value="" onChange={nothing} tip="Eine Gruppe je Zeile." />
      </>,
    );
    const cases: [HTMLElement, string][] = [
      [screen.getByRole('textbox', { name: 'Muster' }), 'Platzhalter: {datum}'],
      [screen.getByRole('combobox', { name: /^Listenart/ }), 'Welche Spalten gelten.'],
      [screen.getByRole('checkbox', { name: 'ohne Menge' }), 'Positionen ohne Menge gehen mit.'],
      [screen.getByRole('textbox', { name: 'Synonyme' }), 'Eine Gruppe je Zeile.'],
    ];
    for (const [field, tip] of cases) {
      expect(field.getAttribute('aria-description')).toBe(tip);
      expect(field.closest('label')?.getAttribute('title')).toBe(tip);
      // One tooltip, not two nested ones.
      expect(field.hasAttribute('title')).toBe(false);
    }
  });

  it('a box alone in a cell carries the tip itself', () => {
    draw(<ui.Tick label="gewählt" onlyBox on={false} onSwitch={nothing} tip="Geht in die Summe ein." />);
    expect(screen.getByRole('checkbox', { name: 'gewählt' }).getAttribute('title')).toBe('Geht in die Summe ein.');
  });

  it('without a tip nothing is added', () => {
    draw(
      <>
        <ui.Input label="Name" value="" onChange={nothing} />
        <ui.Switch on={false} label="Prüfpunkt" field="checkpoint" onSwitch={nothing} />
      </>,
    );
    const field = screen.getByRole('textbox', { name: 'Name' });
    expect(field.hasAttribute('aria-description')).toBe(false);
    expect(field.closest('label')?.hasAttribute('title')).toBe(false);
    expect(screen.getByRole('switch', { name: 'Prüfpunkt' }).hasAttribute('title')).toBe(false);
  });

  it('the kit’s segments take a tip on their group', () => {
    render(<Segments label="automatisch verschieben" tip="Neue Positionen rücken nach." value="aus" options={[['aus', 'aus'], ['an', 'an']]} onChoose={nothing} />);
    expect(screen.getByRole('group', { name: 'automatisch verschieben' }).getAttribute('title')).toBe('Neue Positionen rücken nach.');
  });
});
