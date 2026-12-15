// @vitest-environment jsdom
import { useStack, useStore, useLeadTimeOwn } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { LeadTimeTrade } from '@lv-studio/termine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from '../controls/design.js';
import { closeHint, FloatingHint, setHintsOn } from '../controls/hint.js';
import { ConstructionServiceProgress } from './construction.js';
import { ScheduleTool } from './dates.js';
import { LeadTimePerTrade } from './lead-time.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.dates;

const PLAN = {
  format: 'bauablauf-plan/1',
  start: '2027-03-01',
  ende: '2027-10-11',
  statusdatum: '2027-05-19',
  basisplan: 'Vertrag',
  kalender: { bundesland: 'BY', schliesszeiten: [] },
  vorgaenge: [
    { id: 'v1', gewerk: 'Estrich', name: 'Estrich EG', start: '2027-08-03', ende: '2027-08-20', lose: ['08'], basisStart: '2027-07-20', basisEnde: '2027-08-06', istAnfang: null, istEnde: null, fortschritt: null },
    { id: 'v2', gewerk: 'Fliesen', name: 'Fliesen EG', start: '2027-08-06', ende: '2027-09-21', lose: ['8'], basisStart: '2027-08-01', basisEnde: '2027-09-21', istAnfang: null, istEnde: null, fortschritt: null },
    { id: 'v3', gewerk: 'Maler', name: 'Maler EG', start: '2027-08-18', ende: '2027-10-01', lose: ['9'], basisStart: '2027-08-18', basisEnde: '2027-10-01', istAnfang: null, istEnde: null, fortschritt: null },
  ],
};

let file: File | null = null;
const reported: string[] = [];
const WITH_FILE: Design = { ...BARE, services: { ...BARE.services, chooseFile: (_a, onFile) => file && onFile(file) } };

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.getState().closeProject();
  useStack.getState().newProject('2d', 'Eichenhain', ['Bodenbelag', 'Maler']);
  useStack.getState().aendere((s) => ({ ...s, trades: s.trades.map((g) => (g.name === 'Bodenbelag' ? { ...g, lot: '8' } : g)) }));
});
afterEach(() => {
  cleanup();
});

describe('Terminplan with a plan from Bauablauf-Studio (0061)', () => {
  it('one Los per Los of the plan, the calendar reported, Soll against Ist, and the earliest start only with a lead time', async () => {
    file = new File([JSON.stringify(PLAN)], 'Eichenhain_Plan.json');
    render(
      <DesignFrame value={WITH_FILE}>
        <ScheduleTool />
      </DesignFrame>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.load }));
      await new Promise((r) => setTimeout(r, 20));
    });
    const plan = useStack.getState().stack?.tools.dates as { vorgaenge: { gewerkName?: string; losNr?: string }[] };
    // Estrich and Fliesen both carry Los 8 → the project's Gewerk with Los 8
    expect(plan.vorgaenge.filter((v) => v.losNr === '8').map((v) => v.gewerkName)).toEqual(['Bodenbelag', 'Bodenbelag']);
    const report = document.querySelector('[data-terminbericht]')?.textContent ?? '';
    expect(report).toContain(t.lotWithoutLv('9'));
    expect(report).toContain('BY');
    expect(report).not.toContain('Kostenschätzung');

    expect(screen.getByText(t.targetActualTitle)).toBeTruthy();
    // The parts that read files from Bauablauf-Studio say so, in the fixed wording.
    expect(document.querySelector('[data-bauablauf-hinweis]')?.textContent).toBe('Liest Dateien aus Bauablauf-Studio (learnbymaking.com/bauablauf)');
    expect(screen.getAllByText(t.delay(14)).length).toBeGreaterThan(0);

    const emit = screen.getByRole('button', { name: t.exportEarly }) as HTMLButtonElement;
    expect(emit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(t.leadTimeOf('8')), { target: { value: '10' } });
    const state = useStack.getState().stack?.tools.constructionPlan as { vorlauf: Record<string, number> };
    expect(Object.values(state.vorlauf)).toEqual([10]);
  });

  it('one build (0065): no note that the Vergabeterminplan is elsewhere', () => {
    render(
      <DesignFrame value={WITH_FILE}>
        <ScheduleTool />
      </DesignFrame>,
    );
    expect(document.body.textContent).not.toContain('LV-Studio Plus');
  });
});

describe('Leistungsstand from Bauablauf-Studio in the Abrechnung (0061, 22d)', () => {
  const COSTS = {
    format: 'bauablauf-kosten/1',
    stichtag: '2027-05-19',
    basisplan: 'Vertrag',
    leistungsmeldung: [
      { los: '1', oz: '1.01.0010', einheit: 'm³', menge: 259.2, sollMenge: 259.2, istMenge: 200, prozent: 77, ep: 255 },
      { los: '1', oz: '1.09.0010', einheit: 'm²', istMenge: 5, ep: 10 },
    ],
    wochen: [{ kw: '2027-W09', von: '2027-03-01', bis: '2027-03-07', sollBasisKum: 1000, sollAktuellKum: 1000, evKum: 900, acKum: null }],
  };

  it('shows the state of work next to the contract, never as its quantity; dates in German', async () => {
    const agreement = {
      quelle: 'Test',
      auftragnehmer: 'Musterbau GmbH',
      datum: '2027-03-15',
      positionen: [{ oz: '1.01.0010', kurztext: 'Bodenplatte', einheit: 'm³', menge: 250, ep: 262.5 }],
    };
    useStore.setState({ construction: { ...useStore.getState().construction, vertrag: agreement } });
    file = new File([JSON.stringify({ format: 'bauablauf-plan/1', vorgaenge: [], kosten: COSTS })], 'Plan.json');
    render(
      <DesignFrame value={WITH_FILE}>
        <ConstructionServiceProgress />
      </DesignFrame>,
    );
    expect(screen.getByText(TEXTS.construction.serviceNo)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: TEXTS.construction.readService }));
      await new Promise((r) => setTimeout(r, 0));
    });
    const part = document.querySelector('[data-bau-leistung]') as HTMLElement;
    expect(part.querySelector('[data-bauablauf-hinweis]')?.textContent).toContain('Liest Dateien aus Bauablauf-Studio');
    expect(part.textContent).toContain('Stand 19.05.2027');
    expect(part.textContent).toContain('OZ, die das Auftrags-LV nicht hat: 1.09.0010');
    expect(part.textContent).toContain('07.03.2027');
    // The contract keeps its own quantity.
    expect(useStore.getState().construction.vertrag?.positionen[0]?.menge).toBe(250);
  });

  it('a file that is not JSON is named, not read', async () => {
    file = new File(['kein json'], 'kaputt.json');
    render(
      <DesignFrame value={{ ...WITH_FILE, services: { ...WITH_FILE.services, reportMessage: (x) => reported.push(x) } }}>
        <ConstructionServiceProgress />
      </DesignFrame>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: TEXTS.construction.readService }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(reported).toContain(TEXTS.construction.serviceNoJson('kaputt.json'));
  });
});

describe('Vorlauf je Gewerk (0062)', () => {
  beforeEach(() => {
    localStorage.clear();
    useLeadTimeOwn.getState().newLoad();
  });

  it('the table in the eigene Einstellungen: a total in weeks, a breakdown whose overlap is not counted twice, kept outside the project', async () => {
    render(
      <DesignFrame value={WITH_FILE}>
        <LeadTimePerTrade />
      </DesignFrame>,
    );
    expect(screen.getByText(t.leadTimeEmpty)).toBeTruthy();
    // The project's Gewerke can be added at once.
    fireEvent.click(screen.getByRole('button', { name: t.leadTimeFromProject(2) }));
    expect(useLeadTimeOwn.getState().table.gewerke.map((g) => g.gewerk)).toEqual(['Bodenbelag', 'Maler']);
    const total = screen.getByLabelText(t.leadTimeTotalOf('Maler'));
    fireEvent.change(total, { target: { value: '2 W' } });
    fireEvent.blur(total);
    expect(screen.getByText('14 Tage (2 W)')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: t.leadTimeBreakDown(0) })[0] as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: t.leadTimeRowAdd }));
    fireEvent.click(screen.getByRole('button', { name: t.leadTimeRowAdd }));
    const g = () => useLeadTimeOwn.getState().table.gewerke[0] as LeadTimeTrade;
    fireEvent.change(screen.getByLabelText(t.leadTimeProcessOf('Bodenbelag', 1)), { target: { value: 'Bemusterung' } });
    const d1 = screen.getByLabelText(t.leadTimeDurationOf('Bodenbelag', 1));
    fireEvent.change(d1, { target: { value: '3 W' } });
    fireEvent.blur(d1);
    // The second row starts after the first by default; set it to day 7 after the award instead: overlap.
    fireEvent.change(screen.getByLabelText(t.leadTimeToOf('Bodenbelag', 2)), { target: { value: '' } });
    const b2 = screen.getByLabelText(t.leadTimeStartOf('Bodenbelag', 2));
    fireEvent.change(b2, { target: { value: '7' } });
    fireEvent.blur(b2);
    const d2 = screen.getByLabelText(t.leadTimeDurationOf('Bodenbelag', 2));
    fireEvent.change(d2, { target: { value: '10' } });
    fireEvent.blur(d2);
    expect(g().schritte.map((s) => [s.vorgang, s.nach, s.beginn, s.dauer])).toEqual([
      ['Bemusterung', null, 0, 21],
      ['', null, 7, 10],
    ]);
    // 21 + 10 would be 31 days; overlapping, the latest end is day 21.
    expect(screen.getByText(t.leadTimeAssembly('21 Tage (3 W)'))).toBeTruthy();
    expect(localStorage.getItem('lv-studio:vorlauf-je-gewerk')).toContain('Bemusterung');
    expect(JSON.stringify(useStack.getState().stack)).not.toContain('Bemusterung');
  });

  it('an entry of days that cannot be read keeps the old value; the format comes as a hint at the field, silent with hints off (NF8b)', () => {
    act(() => setHintsOn(true));
    useLeadTimeOwn.getState().change(() => [{ id: 'm', gewerk: 'Maler', tage: null, schritte: [] }]);
    render(
      <DesignFrame value={WITH_FILE}>
        <LeadTimePerTrade />
        <FloatingHint words={{ label: 'Hinweis', hide: 'ausblenden', hideTip: '', hideAll: 'alle ausblenden', hideAllTip: '' }} />
      </DesignFrame>,
    );
    // No sentence about the format on the surface.
    expect(document.body.textContent).not.toContain(t.leadTimeFormat);
    const total = screen.getByLabelText(t.leadTimeTotalOf('Maler')) as HTMLInputElement;
    const shown = () => document.querySelector('[data-hint="vorlauf.tage-format"] [data-hint-text]');
    fireEvent.change(total, { target: { value: 'bald' } });
    fireEvent.blur(total);
    expect(total.value).toBe('');
    expect(shown()?.textContent).toBe(t.leadTimeFormat);
    act(() => closeHint());
    act(() => setHintsOn(false));
    fireEvent.change(total, { target: { value: 'bald' } });
    fireEvent.blur(total);
    expect(shown()).toBeNull();
    act(() => setHintsOn(true));
  });

  it('a Los takes the value from the eigene Einstellungen over and keeps that state; a later change there is reported, not applied', async () => {
    useLeadTimeOwn.getState().change(() => [{ id: 'b', gewerk: 'Bodenbelag', tage: 21, schritte: [] }]);
    file = new File([JSON.stringify(PLAN)], 'Eichenhain_Plan.json');
    render(
      <DesignFrame value={WITH_FILE}>
        <ScheduleTool />
      </DesignFrame>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.load }));
      await new Promise((r) => setTimeout(r, 20));
    });
    const field = screen.getByLabelText(t.leadTimeOf('8')) as HTMLInputElement;
    expect(field.value).toBe('21');
    expect(document.body.textContent).toContain('eigene, Stand');
    expect((screen.getByRole('button', { name: t.exportEarly }) as HTMLButtonElement).disabled).toBe(false);

    await act(async () => {
      useLeadTimeOwn.getState().change((gs) => gs.map((x) => ({ ...x, tage: 28 })));
    });
    expect(field.value).toBe('21');
    expect(screen.getByText(t.leadTimeOwnChanged('Bodenbelag', '28 Tage (4 W)', '21 Tage (3 W)'))).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.adoptLeadTime }));
    });
    expect((screen.getByLabelText(t.leadTimeOf('8')) as HTMLInputElement).value).toBe('28');
  });
});
