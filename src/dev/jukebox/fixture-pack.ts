// The jukebox's fixture pack (`?pack=fixture`): synthesized test tones under ./fixture, so the v2 path is testable
// whatever `assets/v2/audio` holds. The deploy build (`DS_DEPLOY=1`) aliases this module to `fixture-pack.none.ts`,
// so the fixture's files do not ship (vite.config.ts).
import { audioPackPath, buildAudioPack, type AudioPack } from '../../audio/pack';

export function fixturePack(): AudioPack | undefined {
  const index = import.meta.glob<string>('./fixture/audio.json', { eager: true, query: '?raw', import: 'default' });
  const oggs = import.meta.glob<string>('./fixture/**/*.ogg', { eager: true, query: '?url', import: 'default' });
  const files = new Map(Object.entries(oggs).map(([k, url]) => [audioPackPath(k.replace(/^\.\/fixture\//, '')), url]));
  return buildAudioPack(Object.values(index)[0], files);
}
