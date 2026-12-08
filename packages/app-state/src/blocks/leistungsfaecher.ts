import { serviceFanResult } from '@lv-studio/leistungsfaecher';
import { defineBehaviour } from './behaviour.js';

export const leistungsfaecherBehaviour = defineBehaviour('leistungsfaecher', {
  /**
   * Leistungsfächer: positions and notes, together.
   *
   * Both outputs or neither. Taking the positions without the notes would
   * leave the Nebenleistungen nowhere — and a bidder who never reads which
   * services the unit prices are meant to cover prices a risk premium
   * instead. The block cannot emit one without the other.
   */
  runner: (context) => () => {
    const { positions, notes } = serviceFanResult(context.services, {
      titleKey: '00',
      titleName: 'Allgemeine Leistungen',
    });
    if (positions.proposals.length === 0 && notes === '') {
      throw new Error('Keine Leistungen aktiv.');
    }
    const out: Record<string, unknown[]> = {};
    if (positions.proposals.length > 0) out.positions = [positions];
    if (notes !== '') out.text = [notes];
    return out;
  },
});
