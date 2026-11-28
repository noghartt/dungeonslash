import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { events, scores } from './score';
import { MUSIC_TRACKS, SFX_IDS, audio } from './index';
describe('score transport', () => {
  it.each(MUSIC_TRACKS)('%s partitions any looping phrase into gapless lookahead windows', (id) => {
    const duration = ((scores[id].end * 60) / scores[id].bpm) * 2.4,
      all = events(id, 0, duration, 1),
      split = duration * 0.63;
    expect([...events(id, 0, split, 1), ...events(id, split, duration, 1)]).toEqual(all);
    expect(all.length).toBeGreaterThan(60);
    expect(scores[id].sections).toHaveLength(4);
    expect(scores[id].notes.every((n) => n.beat >= 0 && n.beat < scores[id].end && n.length > 0)).toBe(true);
    expect(
      all.every((e) => Number.isFinite(e.time) && e.duration > 0 && e.note.key > 12 && e.note.key < 110),
    ).toBe(true);
  });
  it('skips the processional opening on the second victory pass', () => {
    const s = scores.victory,
      spb = 60 / s.bpm;
    expect(
      events('victory', s.end * spb, (s.end + 4) * spb, 1).every(
        (e) => e.note.beat >= s.loop && e.note.beat < s.loop + 4,
      ),
    ).toBe(true);
  });
  it.each(['battle', 'boss'] as const)(
    '%s adds percussion then treble without moving existing voices',
    (id) => {
      const a = events(id, 0, 12, 0),
        b = events(id, 0, 12, 0.5),
        c = events(id, 0, 12, 1);
      expect(b.filter((e) => !e.note.layer)).toEqual(a);
      expect(c.length).toBeGreaterThan(b.length);
      expect(b.length).toBeGreaterThan(a.length);
    },
  );
  it('has a safe pre-gesture facade and unique canon', () => {
    audio.playMusic('boss');
    audio.stopMusic();
    audio.setVolume('sfx', 0);
    audio.setIntensity(0.8);
    audio.sfx('crit_hit');
    const adr = readFileSync(new URL('../../docs/adr/0003-procedural-audio.md', import.meta.url), 'utf8');
    for (const [label, ids] of [
      ['Track IDs', MUSIC_TRACKS],
      ['SFX IDs', SFX_IDS],
    ] as const) {
      const canon = adr
        .split(`${label}: \``)[1]!
        .split('`')[0]!
        .split(',')
        .map((s) => s.trim());
      expect(ids).toEqual(canon);
    }
  });
});
