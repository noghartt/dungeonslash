import { describe, expect, it } from 'vitest';
import { humaniseTermId, stripTerms, termIds } from './text';

describe('tour text markup fallback', () => {
  it('strips {t:id|label} to the label and {t:id} to a humanised id', () => {
    expect(stripTerms('Your {t:light|light} burns.')).toBe('Your light burns.');
    expect(stripTerms('{t:attr_str} and {t:stat_critChance} and {t:deaths_door}')).toBe('Strength and crit chance and deaths door');
    expect(stripTerms('{t:status_bleed|}')).toBe('bleed');
    expect(stripTerms('no markup {here}')).toBe('no markup {here}');
  });

  it('humanises ids and lists the ids a text marks', () => {
    expect(humaniseTermId('attr_lck')).toBe('Luck');
    expect(humaniseTermId('stat_dodge')).toBe('dodge');
    expect(humaniseTermId('flea_market')).toBe('flea market');
    expect(termIds('{t:a|x} {t:b}')).toEqual(['a', 'b']);
  });
});
