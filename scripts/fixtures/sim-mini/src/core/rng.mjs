// Mini RNG state: { a } advanced by the mini sim.
export function seedRng(seed) { return { a: (Number(seed) >>> 0) || 1 }; }
