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
    expect(
      all.every((e) => Number.isFinite(e.time) && e.duration > 0 && e.note.key > 12 && e.note.key < 110),
    ).toBe(true);
  });
  it('skips the processional opening on the second victory pass', () => {
    const s = scores.victory,
      spb = 60 / s.bpm;
    expect(
      events('victory', s.end * spb, (s.end + 4) * spb, 1).every((e) => e.note.beat >= 8 && e.note.beat < 12),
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
    expect(new Set(SFX_IDS).size).toBe(58);
  });
});
