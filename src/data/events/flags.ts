/**
 * What a story flag means to the player, for a disabled choice that needs it (#907: "Needs the dying hunter's
 * tin", never "Not here"). Keys are the `flag` / `requiresFlag` keys of src/data/events.
 */
export const FLAG_NEEDS: Readonly<Record<string, string>> = {
  dying_hunter_oath: "Needs the dying hunter's wax-sealed tin",
  pilgrim_ash_blessing: "Needs the pilgrims' ash-mark on your brow",
  ossuary_marrow_debt: "Needs the Bone-Scribe's marrow-brand",
  cathedral_blood_oath: 'Needs the crimson oath of the blood-choir',
  abbey_anchoress_word: "Needs the anchoress's word",
};
