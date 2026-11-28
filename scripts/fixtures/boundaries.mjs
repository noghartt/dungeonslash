// Fixture repositories for check:boundaries, written to a temp dir by selftest.mjs.
// (Kept as strings: .ts files under scripts/ would be picked up by tsc through tsconfig `include`.)
export const BOUNDARY_FIXTURES = {
  "bad": {
    "index.html": "<script type=\"module\" src=\"/src/main.tsx\"></script>\n",
    "src/core/rng.ts": "export const x = 1;\n",
    "src/data/items.ts": "import {\n  something,\n} from '../ui/theme';\nexport const sneaky = `${navigator.userAgent}`;\nexport default { a: 1 };\n",
    "src/render/draw.ts": "export const d = 1;\n",
    "src/sim/combat/engine.ts": "import { d } from '../../render/draw';\nimport type { Panel } from '@/ui/panel';\nimport { h } from 'preact';\nexport * from '../../audio/synth';\nconst lazy = () => import('../../app/router');\nexport const roll = () => Math.random();\nexport const now = () => Date.now() + new Date().getTime() + performance.now();\nexport const el = () => document.getElementById('x') ?? window.innerWidth;\n// boundaries:allow math-random\nexport const allowedRoll = () => Math.random();\nexport const s = localStorage.getItem('k');\nexport default function engine() { return d; }\nimport '/src/render/draw';\nexport const gd = globalThis.document;\nexport const gr = globalThis . Math . random();\n",
    "src/ui/panel.ts": "export default function Panel() { return null; }\n"
  },
  "good": {
    "index.html": "<script type=\"module\" src=\"/src/main.tsx\"></script>\n",
    "src/core/rng.ts": "export function makeRng(seed: number) { return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; }\n",
    "src/data/things.ts": "export interface Thing { n: number }\nexport const THINGS: Thing[] = [{ n: 1 }];\n",
    "src/main.tsx": "export default function App() { return null; }\n",
    "src/sim/combat/engine.ts": "import { makeRng } from '../../core/rng';\nimport type { Thing } from '@/data/things';\n// Math.random, document, window and Date.now are only mentioned in this comment\n/* and this block comment: localStorage navigator */\nconst text = 'window.document Math.random() Date.now()';\nconst tpl = `uses ${makeRng(1)()} but window and document in text only`;\nconst o = { window: 1, document: 2 };\nexport const f = (t: Thing) => o.window + t.n + text.length + tpl.length + new Date(0).getTime();\n",
    "src/ui/panel.ts": "import { f } from '../sim/combat/engine';\nexport const g = f;\ndocument.title = 'ui may touch the DOM';\n"
  }
};
