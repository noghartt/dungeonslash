// 12×12 icons: statuses, wounds, mind (afflictions, virtues, traumas), attributes and UI symbols.
// Hand-placed DSL (10×10 art + 1 px ink outline), shared legend so families stay consistent. Crisp at 1×.
//
// Families read by treatment as well as by symbol:
//   status      symbol only, in its damage/status colour (ART_DIRECTION §3)
//   wound       symbol only, flesh/bone/blood
//   mind        symbol on a 10 px disc: affliction = jagged blood disc, virtue = gold disc with rays,
//               negative trauma = violet disc, positive trauma = teal disc
//   attribute   symbol on a stone shield
//   ui          monochrome-ish symbol, transparent background

import type { AfflictionId, AttributeId, StatusId, TraumaId, VirtueId, WoundId } from '../../../data/ids';
import { AFFLICTIONS, POSITIVE_TRAUMAS, VIRTUES } from '../../../data/ids';
import { INK, PixelBuffer, bl, bn, finish, fl, go, ru, sk, sl, st, te, vi } from './kit';
import { parseSprite } from '../../pixel/sprite';

export const SMALL_PX = 12;

/** Shared legend: lowercase = dark/mid, uppercase = light of the same ramp. */
const LEGEND: Record<string, number> = {
  o: INK,
  a: bn(3), b: bn(5), B: bn(6), W: bn(7),
  r: bl(3), R: bl(5), Q: bl(6), q: bl(7), p: bl(1),
  y: go(3), Y: go(5), Z: go(6), z: go(7),
  s: sl(3), S: sl(5), T: sl(6), t: sl(8),
  c: te(3), C: te(5), D: te(7), d: te(1),
  g: sk(3), G: sk(5), H: sk(6), h: sk(7),
  v: vi(2), V: vi(4), X: vi(6), x: vi(5),
  l: ru(2), L: ru(4), m: ru(6), M: ru(7),
  k: st(2), K: st(4), n: st(6), N: st(8),
  f: fl(2), F: fl(4), e: fl(5),
};

function art(rows: string, extra: Record<string, number> = {}): PixelBuffer {
  const src = parseSprite(rows, { ...LEGEND, ...extra });
  const g = new PixelBuffer(SMALL_PX, SMALL_PX);
  g.blit(src, Math.floor((SMALL_PX - src.w) / 2), Math.floor((SMALL_PX - src.h) / 2));
  return finish(g);
}

// ---- statuses ---------------------------------------------------------------------------------------------------

const STATUS_ROWS: Record<StatusId, string> = {
  bleed: `
    ...Q....
    ..QQR...
    ..QqR...
    .QqQRR..
    .QQRRR..
    QQRRRRr.
    QRRRRrr.
    .RRRrr..
    ..rrr...`,
  blight: `
    ..GGGG..
    .GHHGGG.
    GHhGooGG
    GGooGooG
    GGGGGGGg
    .GgoGog.
    .gGgGgg.
    ..g.g.g.`,
  burn: `
    ....z.....
    ...zY..Y..
    ...ZY..YY.
    ..YZZY.YZ.
    .YZzZYYZY.
    .YZzzZZZY.
    YYZzzzZZYy
    yYZZzzZZYy
    .yYZZZZYy.
    ..yyYYyy..`,
  frostbite: `
    ....D.....
    .D..D..D..
    ..D.D.D...
    ...DCD....
    DDDCtCDDD.
    ...DCD....
    ..D.D.D...
    .D..D..D..
    ....D.....`,
  shocked: `
    .....tT.
    ....tT..
    ...tT...
    ..tTTTt.
    .tTTTt..
    ....tT..
    ...tT...
    ..tT....
    .tT.....`,
  stun: `
    .W..W..W..
    WBW.B.WBW.
    .W..W..W..
    ..sSSSs...
    .sTtTTSs..
    .soooooo..
    .sTTTTSs..
    .sTTTTSs..
    ..sSSSs...`,
  blind: `
    N.........
    .N........
    ..NKKKK...
    .KkNWWkK..
    KkWoNoWkK.
    .KkWWNkK..
    ..KKKKN...
    .......N..
    ........N.`,
  marked: `
    ....q.....
    ..QQqQQ...
    .Q..q..R..
    .Q.QQQ.R..
    qqqQ.Rqqq.
    .Q.QRR.R..
    .Q..q..R..
    ..RRqRR...
    ....q.....`,
  guard: `
    TTTTTTTTT
    TttTTTTSs
    TtTTTTTSs
    TTTTTTSSs
    .TTTTTSs.
    .TTTTSSs.
    ..TTSSs..
    ...TSs...
    ....s....`,
  riposte: `
    t.......t
    .t.....t.
    ..t...t..
    ...t.t...
    ....T....
    ...s.s...
    .YYs.sYY.
    ..l...l..
    .l.....l.`,
  regen: `
    ...GGG...
    ...GHG...
    ...GHG...
    GGGGHGGGG
    GHHHhHHHG
    GGGGHGGGG
    ...GHG...
    ...GHG...
    ...GGG...`,
  hallowed: `
    ..zzzzz...
    .z.....z..
    ..zzzzz...
    ...ZYZ....
    ..ZzZzZ...
    ..ZZYZZ...
    ...ZZZ....
    ..Z.Z.Z...
    .Z..Z..Z..`,
  frenzy: `
    .q.....q.
    qQq...qQq
    .QQQQQQQ.
    .QoWQWoQ.
    .QQQQQQQ.
    .QWoWoWQ.
    ..QWWWQ..
    ...QQQ...`,
  // post-MVP drowned abbey (ADR 0029): the last breath going up, the water closing over
  drowning: `
    ...D......
    ..D.D..D..
    ...D..D.D.
    .......D..
    .CC...CC..
    C..CCC..CC
    dCCCcCCCcd
    dcCCCCcCCd
    .dccccccd.`,
};

// ---- wounds -----------------------------------------------------------------------------------------------------

const WOUND_ROWS: Record<WoundId, string> = {
  fracture: `
    .BB.......
    BWBB......
    .BBbB.....
    ...bBb....
    ....Q.....
    .....Qb...
    ....bBBb..
    .....bBWB.
    ......BBB.
    .......B..`,
  mangled: `
    ..FFFF....
    .FeFFFF...
    .FFQRFFf..
    ..FQWRRf..
    ..RWBRQ...
    ...RBR.R..
    ..R.BR....
    ...RWR..R.
    ....B.....`,
  severed: `
    .FFFF.....
    FeFFFF....
    FFFFFf....
    .FFFFf....
    .QRQRR....
    .RBWBR....
    ..RRR.....
    ..R.R.....
    ..Q...R...
    .......R..`,
  concussion: `
    ..bbbbb...
    .bBWBBBb..
    bBWBBoBBb.
    bBBBoBBBb.
    bBBoBBBBb.
    .bBBoBBb..
    ..bBBQb...
    ...bbQ....
    .....Q....`,
  eyeInjured: `
    ...Q......
    ...QQ.....
    ..BBQBB...
    .BWBQoWB..
    BWBoQooBB.
    .BBBQoBB..
    ..BBBQB...
    .....QR...
    ......R...`,
  eyeLost: `
    ..FFFFF...
    .FFfffFF..
    FFfooofFF.
    FfoooooFf.
    FfoorooFf.
    Ffooooofl.
    .FfoooFf..
    ..FfRfF...
    ....R.....`,
  infection: `
    ...GG.....
    ..GhHG....
    ..GHHG..g.
    .GHHGGG.Gg
    .GHGGGg...
    .GGGGgg.g.
    ..Gggg..Gg
    .g..g.....
    ...g......`,
  sepsis: `
    .rr..rr...
    rRRr.rRrr.
    rRgRrRRgr.
    rRRgggRRr.
    .rRggRRr..
    ..rgRgr.G.
    ...rRr..g.
    ....r.....`,
  deathsDoorRecovery: `
    .lllllll.
    .lLLLLLl.
    .lLmmmLl.
    .lLWBWLl.
    .lLBoBLl.
    .lLWBWLl.
    .lLmmmLY.
    .lLLLLLl.
    .lllllll.`,
};

// ---- mind -------------------------------------------------------------------------------------------------------

/** Symbols for the mind family (placed on a category disc). 8×8, `#` = light, `+` = mid, `o` = ink. */
const MIND_SYMBOLS: Record<TraumaId | AfflictionId | VirtueId, string> = {
  // afflictions
  paranoid: `
    ........
    .######.
    ##+oo+##
    #+oo#+.#
    ##+oo+##
    .######.
    ...#....
    ..#.#...`,
  hopeless: `
    .##..##.
    ####+###
    ###++###
    .##+.##.
    ..#++#..
    ...#+...
    ...+....
    ..+.....`,
  masochistic: `
    #.#..#.#
    .##..##.
    ..####..
    .##++##.
    ##+##+##
    .######.
    ..####..
    ...##...`,
  frenzied: `
    ..####..
    .######.
    ##o##o##
    ########
    #o#o#o##
    .#o#o#o.
    ..####..
    ........`,
  fearful: `
    .######.
    ##o##o##
    #oo##oo#
    ########
    ##++++##
    #+o##o+#
    .##++##.
    ..####..`,
  irrational: `
    .######.
    #......#
    #.####.#
    #.#..#.#
    #.#.##.#
    #.#....#
    #.######
    #.......`,
  // virtues
  stalwart: `
    .######.
    ##++++##
    #+####+#
    #+####+#
    #+####+#
    .#+##+#.
    ..#++#..
    ...##...`,
  courageous: `
    ...##...
    ...##...
    ...##...
    ...##...
    .######.
    ...++...
    ...++...
    ...##...`,
  focused: `
    ...##...
    ..#..#..
    .#.##.#.
    ##.##.##
    .#.##.#.
    ..#..#..
    ...##...
    ........`,
  vigorous: `
    .##..##.
    ########
    ###++###
    ##++++##
    .##++##.
    ..####..
    ...##...
    ........`,
  powerful: `
    .#.#.#..
    ########
    ########
    #######+
    .######+
    .######.
    .##++##.
    .######.`,
  // negative traumas
  hemophobia: `
    ...#....
    ..###...
    ..###...
    .##+##..
    .#####..
    ..###.o.
    .....o.o
    ......o.`,
  claustrophobia: `
    ########
    #......#
    #.####.#
    #.#..#.#
    #.#..#.#
    #.####.#
    #......#
    ########`,
  nyctophobia: `
    ..####..
    .##+....
    ##+.....
    ##+..#..
    ##+.....
    ##+...#.
    .##+....
    ..####..`,
  ossophobia: `
    ##....##
    ###..###
    .######.
    ..####..
    ..####..
    .######.
    ###..###
    ##....##`,
  night_terrors: `
    ..###...
    .##.....
    ##..+.+.
    ##......
    ##..#.#.
    .##.#.#.
    ..###...
    ........`,
  tremors: `
    +.#.#.+.
    .######.
    +######+
    .######.
    +.####.+
    ..####..
    ..####..
    ........`,
  kleptomania: `
    ...###..
    ..#+++#.
    ..#+#+#.
    ..#+++#.
    #..###..
    ##..##..
    .######.
    ..####..`,
  phantom_limb: `
    ..+.+.+.
    .+.....+
    ..+.+.+.
    ...+.+..
    ..+...+.
    ...+.+..
    ..######
    ...#####`,
  survivors_guilt: `
    ..####..
    .#....#.
    .#.##.#.
    .#.##.#.
    .#....#.
    .#....#.
    ########
    ++++++++`,
  flagellant_urge: `
    ##......
    .##.....
    ..##.+..
    ...#+.+.
    ..+.#..+
    .+...+..
    +...+...
    ...+....`,
  // positive traumas
  hardened: `
    .######.
    ##++++##
    #+####+#
    #+#++#+#
    #+#++#+#
    #+####+#
    ##++++##
    .######.`,
  eagle_eye: `
    ........
    ..####..
    .#oooo#.
    ##o##o##
    .#oooo#.
    ..####..
    ....+...
    ...+....`,
  iron_gut: `
    ..####..
    .#++++#.
    #+####+#
    #+#oo#+#
    #+####+#
    #+####+#
    .#++++#.
    ..####..`,
  night_owl: `
    #......#
    ##....##
    ########
    #oo##oo#
    #oo##oo#
    ###++###
    .######.
    ..#..#..`,
  bloodlust: `
    ########
    #o#o#o##
    .#.#.#..
    ........
    ...#....
    ..###...
    ..###...
    ...#....`,
  lucky: `
    .##..##.
    ####+###
    ###++###
    .######.
    .######.
    ###++###
    ####+###
    .##..##.`,
  quick_reflexes: `
    ....##..
    ...##...
    ..##....
    .######.
    ...##...
    ..##....
    .##.....
    ##......`,
  steady_hands: `
    .#.#.#..
    .#.#.#..
    .######.
    .######+
    .######.
    ..####..
    ..####..
    ........`,
};

type MindKind = 'affliction' | 'virtue' | 'negative' | 'positive';

export function mindKind(id: string): MindKind {
  if ((AFFLICTIONS as readonly string[]).includes(id)) return 'affliction';
  if ((VIRTUES as readonly string[]).includes(id)) return 'virtue';
  return (POSITIVE_TRAUMAS as readonly string[]).includes(id) ? 'positive' : 'negative';
}

const MIND_LOOK: Record<MindKind, { disc: number; rim: number; light: number; mid: number }> = {
  affliction: { disc: bl(2), rim: bl(4), light: bl(7), mid: bl(5) },
  virtue: { disc: go(2), rim: go(5), light: go(7), mid: go(5) },
  negative: { disc: vi(1), rim: vi(3), light: vi(6), mid: vi(4) },
  positive: { disc: te(1), rim: te(4), light: te(7), mid: te(5) },
};

function mindArt(id: TraumaId | AfflictionId | VirtueId): PixelBuffer {
  const kind = mindKind(id);
  const look = MIND_LOOK[kind];
  const g = new PixelBuffer(SMALL_PX, SMALL_PX);
  // the category disc
  g.fillEllipse(1, 1, 10, 10, look.disc);
  g.strokeEllipse(1, 1, 10, 10, look.rim);
  if (kind === 'affliction') {
    // jagged: notches on the rim
    for (const [x, y] of [[1, 5], [10, 6], [5, 1], [6, 10]] as const) g.set(x, y, 0);
  }
  if (kind === 'virtue') {
    // rays at the diagonals
    for (const [x, y] of [[0, 0], [11, 0], [0, 11], [11, 11]] as const) g.set(x, y, look.mid);
  }
  const sym = parseSprite(MIND_SYMBOLS[id], { '#': look.light, '+': look.mid, o: INK });
  g.blit(sym, 2, 2);
  return finish(g);
}

// ---- attributes -------------------------------------------------------------------------------------------------

const ATTRIBUTE_ROWS: Record<AttributeId, string> = {
  STR: `
    ...FFF....
    ..FeeFF...
    ..FeFFf...
    ...FFFf...
    .FFFFFf...
    FeeeFFFf..
    FeFFFFFff.
    .FFFFFFff.
    ..ffffff..`,
  AGI: `
    .......HH.
    ......HhG.
    .....HhG..
    ....HhGG..
    ...HhGG...
    ..HhGG....
    .HGGG.....
    .GGg......
    G.........`,
  VIT: `
    .QQ...QQ.
    QqQQ.QQRR
    QqQQQQRRr
    QQQQQRRRr
    .QQQRRRr.
    ..QRRRr..
    ...RRr...
    ....r....`,
  INT: `
    .CCC.CCC.
    CDDDCDDDC
    CDccCccDC
    CDDDCDDDC
    CDccCccDC
    CDDDCDDDC
    CCCCcCCCC
    ....c....`,
  WIL: `
    ....X.....
    ...XX.....
    ...XxX....
    ..XxVxX...
    ..XVWVX...
    ..XVWVx...
    ...XVx....
    ..BBBBB...
    ..bbbbb...`,
  PER: `
    ..........
    ...ZZZZ...
    .ZZyyyyZZ.
    ZZyYooYyZZ
    ZyYoozoYyZ
    ZZyYooYyZZ
    .ZZyyyyZZ.
    ...ZZZZ...`,
  LCK: `
    ...CCCC...
    ..CDDDCc..
    .CDCCCDCc.
    .CDCdDCCc.
    .CDCDCCCc.
    .CDCCCCCc.
    ..CcCCCc..
    ...cccc...`,
};

function attributeArt(id: AttributeId): PixelBuffer {
  return art(ATTRIBUTE_ROWS[id]);
}

// ---- UI symbols ---------------------------------------------------------------------------------------------

export type UiName =
  | 'gold' | 'light' | 'ration' | 'torch' | 'lock' | 'key' | 'rotate' | 'weight' | 'skull' | 'heart' | 'essence' | 'stress'
  | 'eye' | 'hand' | 'search' | 'flee' | 'pause' | 'play' | 'speed' | 'close' | 'check' | 'warn' | 'arrow_up' | 'arrow_down'
  | 'arrow_left' | 'arrow_right' | 'plus' | 'minus' | 'info' | 'sort' | 'trash' | 'bag' | 'sword' | 'shield' | 'scroll'
  | 'level' | 'xp' | 'depth' | 'hunger' | 'bell'
  // post-MVP title extras (ADR 0028)
  | 'github';

const ARROW = `
    ....W.....
    ...WBB....
    ..WBBBb...
    .WBBBBBb..
    WBBBBBBBb.
    ...BBb....
    ...BBb....
    ...BBb....
    ...bbb....`;

const UI_ROWS: Record<UiName, string> = {
  gold: `
    ..yyyyy...
    .yZZZZYy..
    yZzYYYYYy.
    yZYZZZYYy.
    yZYZyYYYy.
    yZYYYYYYy.
    yYYYYYYyy.
    .yYYYYyy..
    ..yyyyy...`,
  light: `
    ....z.....
    ...zZ.....
    ...ZzZ....
    ..ZzzZY...
    ..YZzZY...
    .sTTTTTs..
    .TYZzZYs..
    .TyYZYys..
    .sSSSSSs..`,
  ration: `
    ...LLLL...
    ..LmmmmL..
    .LmMmMmLl.
    .LmmmmmLl.
    .LLLLLLll.
    nNNNNNNNn.
    .nnnnnnn..`,
  torch: `
    ...z......
    ..zZY.....
    ..ZzZY....
    ..YZZY....
    ..kLlk....
    ...Ll.....
    ...Ll.....
    ...Ll.....
    ...ll.....`,
  lock: `
    ...TTT....
    ..T...s...
    ..T...s...
    .YYYYYYy..
    .YZZZZYy..
    .YZooZYy..
    .YZZoZYy..
    .YYYYYYy..
    ..yyyyy...`,
  key: `
    .ZZZ......
    Z...Z.....
    Z.o.Z.....
    Z...ZZZZZY
    .ZZZ...Y.Y
    .......Y.Y`,
  rotate: `
    ...BBBB...
    ..B....B..
    .B......B.
    .B.....BBB
    .B......B.
    .B........
    ..B....B..
    ...BBBB...`,
  weight: `
    ...SSS....
    ..S...S...
    ..TSSSTs..
    .TttTTTs..
    .TtTTTTs..
    .TTTTTSs..
    .SSSSSSs..
    ..sssss...`,
  skull: `
    ..WWWWW...
    .WBBBBBW..
    WBBBBBBBb.
    WBooBooBb.
    WBooBooBb.
    .BBBoBBb..
    ..bBBBb...
    ..bobob...`,
  heart: `
    .QQ...QQ.
    QqQQ.QQRR
    QqQQQQRRr
    QQQQQRRRr
    .QQQRRRr.
    ..QRRRr..
    ...RRr...
    ....r....`,
  essence: `
    ....D.....
    ...DC.....
    ...DCC....
    ..DDCCc...
    .DDCCCCc..
    .DCCCCCc..
    .DCCCCcc..
    ..CCCcc...
    ...ccc....`,
  stress: `
    ..XXXXX...
    .X..X..X..
    X..XxX..X.
    X.Xx.xX.X.
    X..XxX..X.
    .X..X...X.
    ..X...XX..
    ...XXX....`,
  eye: `
    ...BBBB...
    .BBWWWWBB.
    BWWoCCoWWB
    BWWoCDoWWB
    .BBWooWBB.
    ...BBBB...`,
  hand: `
    ..F.F.....
    .FeFeF....
    .FeFeFF...
    .FeFeFeF..
    FFFFFFeF..
    FeFFFFFF..
    .FFFFFFf..
    ..FFFFf...
    ..FFFFf...`,
  search: `
    ..TTTT....
    .T....s...
    T..CC..s..
    T.CDC..s..
    T..CC..s..
    .T....s...
    ..TTTTLL..
    ......LLl.
    .......Ll.`,
  flee: `
    ....BB....
    ....BB....
    ..BBBB....
    .B.BBBBB..
    ...BBB....
    ..BB.BB...
    .BB...B...
    BB....BB..`,
  pause: `
    .BBB.BBB.
    .BWb.BWb.
    .BWb.BWb.
    .BWb.BWb.
    .BWb.BWb.
    .BWb.BWb.
    .bbb.bbb.`,
  play: `
    .B.......
    .WB......
    .WBB.....
    .WBBB....
    .WBBBb...
    .WBBb....
    .WBb.....
    .Wb......
    .b.......`,
  speed: `
    B...B....
    WB..WB...
    WBB.WBB..
    WBBBWBBB.
    WBBbWBBb.
    WBb.WBb..
    Wb..Wb...
    b...b....`,
  close: `
    QQ....QQ
    QqQ..QqR
    .QqQQqR.
    ..QqqR..
    ..QqqR..
    .QqRRqR.
    QqR..QqR
    RR....RR`,
  check: `
    .......GG
    ......GHG
    .....GHG.
    G...GHG..
    GH.GHG...
    .GHHG....
    ..GG.....`,
  warn: `
    ....Y.....
    ...YZY....
    ...YoY....
    ..YZoZY...
    ..YZoZY...
    .YZZZZZY..
    .YZZoZZY..
    YYYYYYYYy.`,
  arrow_up: ARROW,
  arrow_down: ARROW,
  arrow_left: ARROW,
  arrow_right: ARROW,
  plus: `
    ...BB....
    ...BB....
    ...BB....
    BBBWWBBB.
    BBBWWBBb.
    ...BB....
    ...BB....
    ...bb....`,
  minus: `
    BBBBBBBB
    BWWWWWWb
    bbbbbbbb`,
  info: `
    ..BBBBB...
    .BB.W.BB..
    BB.....BB.
    BB.WWW.BB.
    BB..W..BB.
    BB..W..Bb.
    .BB.W.Bb..
    ..bbbbb...`,
  sort: `
    BBBBBBBB.
    .........
    BBBBBB...
    .........
    BBBB.....
    .........
    BB.......`,
  trash: `
    ...nnn....
    .NNNNNNN..
    .nnnnnnn..
    .nNnNnNk..
    .nNnNnNk..
    .nNnNnNk..
    .nNnNnNk..
    ..kkkkk...`,
  bag: `
    ...LL.....
    ..LmmL....
    ...LL.....
    ..LmmLL...
    .LmMmmLl..
    LmMmmmmLl.
    LmmmmmmLl.
    LLmmmmLll.
    .lllllll..`,
  sword: `
    .......tT
    ......tTs
    .....tTs.
    ....tTs..
    .y.tTs...
    ..yTs....
    ..lys....
    .ll.y....
    ll.......`,
  shield: `
    TTTTTTTT.
    TtTQQTSs.
    TtTQQTSs.
    TQQQQQQs.
    TTTQQTSs.
    .TTQQSs..
    ..TTSs...
    ...Ss....`,
  scroll: `
    .BBBBBBB.
    BbBBBBBbb
    .bWWWWWb.
    .bBaaaBb.
    .bWWWWWb.
    .bBaaBBb.
    .bWWWWWb.
    BbBBBBBbb
    .bbbbbbb.`,
  level: `
    ....Z....
    ...ZzZ...
    ..ZzZzZ..
    .ZZ.Z.ZZ.
    ....Z....
    ...ZzZ...
    ..ZZ.ZZ..
    .Z.....Z.`,
  xp: `
    ...ZZZ...
    ..ZzzZZ..
    .ZzZZZZY.
    .ZZZZZZY.
    .ZZZZZYy.
    ..ZYYYy..
    ...yyy...`,
  depth: `
    BBB......
    bbB......
    ..BBB....
    ..bbB....
    ....BBB..
    ....bbB..
    ......BBB
    ......bbb`,
  hunger: `
    .........
    BBBBBBBBB
    bWWWWWWWb
    .bBBBBBb.
    ..bBBBb..
    ...bbb...`,
  bell: `
    ....y.....
    ...ZZY....
    ..ZzZYy...
    ..ZZYYy...
    ..ZZYYy...
    .ZZZYYYy..
    ZZZZYYYyy.
    ....Y.....`,
  // post-MVP title extras (ADR 0028): the GitHub mark, a bone disc with the cat cut out (ears, head, neck, tail)
  github: `
    ...WWWW...
    .WoWWWWoB.
    .WooooooB.
    WWooooooBB
    WBooooooBb
    WBooooooBb
    WBBooooBBb
    .BoBooBBb.
    .BBoooBbb.
    ...BooBb..`,
};

function rotate90(src: PixelBuffer, turns: number): PixelBuffer {
  let g = src;
  for (let t = 0; t < ((turns % 4) + 4) % 4; t++) {
    const out = new PixelBuffer(g.h, g.w);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) out.set(g.h - 1 - y, x, g.get(x, y));
    g = out;
  }
  return g;
}

function uiArt(name: UiName): PixelBuffer {
  const rows = UI_ROWS[name];
  if (name.startsWith('arrow_')) {
    const base = parseSprite(rows, LEGEND);
    const turns = name === 'arrow_up' ? 0 : name === 'arrow_right' ? 1 : name === 'arrow_down' ? 2 : 3;
    const rot = rotate90(base, turns);
    const g = new PixelBuffer(SMALL_PX, SMALL_PX);
    g.blit(rot, Math.floor((SMALL_PX - rot.w) / 2), Math.floor((SMALL_PX - rot.h) / 2));
    return finish(g);
  }
  return art(rows);
}

// ---- public (DOM-free) ------------------------------------------------------------------------------------------

export function statusArt(id: StatusId): PixelBuffer {
  return art(STATUS_ROWS[id] ?? STATUS_ROWS.marked);
}
export function woundArt(id: WoundId): PixelBuffer {
  return art(WOUND_ROWS[id] ?? WOUND_ROWS.mangled);
}
export function mindIconArt(id: TraumaId | AfflictionId | VirtueId): PixelBuffer {
  return mindArt(id);
}
export function attributeIconArt(id: AttributeId): PixelBuffer {
  return attributeArt(id);
}
export function uiIconArt(name: UiName): PixelBuffer {
  return uiArt(name);
}
export const SMALL_IDS = { status: STATUS_ROWS, wound: WOUND_ROWS, mind: MIND_SYMBOLS, attribute: ATTRIBUTE_ROWS, ui: UI_ROWS };
