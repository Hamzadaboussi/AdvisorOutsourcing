/** The advisor's skills, in the owner's own words and groups. The AI reads the same list from the shipped "skills" instruction. */
export const SKILL_GROUPS: { title: string; items: [string, string][] }[] = [
  { title: 'Core gifts', items: [
    ['Psychic', 'Uses intuition and extrasensory perception to provide insights.'],
    ['Clairvoyant', 'Receives visions and insights about people or events beyond normal perception.'],
    ['Western Astrology', 'Analysis of birth charts, transits, and planetary influences.'],
    ['Human Design', 'Interpretation of an individual’s energy blueprint based on their birth data.'],
    ['Numerology', 'Understanding life paths and personal energies through numbers.'],
    ['Matrix of Destiny', 'Deep personality analysis based on numerological destiny codes.'],
  ] },
  { title: 'Tools', items: [['Tarot & Divination', ''], ['Energy & Spiritual Healing', ''], ['Past Life & Soul Work', '']] },
  { title: 'Divination tool', items: [
    ['Tarot Cards', 'Card reading for guidance and predictions.'],
    ['Runes', 'Ancient Norse divination system using runic symbols.'],
  ] },
  { title: 'Energy healing', items: [
    ['Chakra Balancing', 'Aligning and cleansing the body’s energy centers.'],
    ['Quantum Healing', 'Deep energy restructuring on a quantum level.'],
  ] },
  { title: 'Soul-based practice', items: [
    ['Past Life Regression (PLR)', 'Exploring past lives through hypnosis or meditation.'],
    ['Soul Contract Reading', 'Understanding spiritual agreements and life lessons.'],
  ] },
  { title: 'Witchcraft and shamanic work', items: [
    ['Traditional Witchcraft', 'Spellwork, ritual magic, and energy manipulation.'],
    ['Moon Magic & Lunar Cycles', 'Using moon phases for rituals and manifestations.'],
  ] },
  { title: 'Breathwork and altered states', items: [
    ['Holotropic Breathwork', 'A deep breathing technique to enter altered states of consciousness.'],
    ['Hypnosis & Hypnotherapy', 'Accessing the subconscious through suggestion.'],
  ] },
  { title: 'Coaching method', items: [
    ['Shadow Work', 'Exploring and integrating subconscious fears and emotional traumas.'],
    ['Lightwork & Energy Clearing', 'Removing energetic blocks and raising vibrational frequency.'],
  ] },
  { title: 'Sacred symbols and mystical teachings', items: [['Energy Coding & Light Language', 'Activating and transmitting energetic codes for transformation.']] },
  { title: 'Feminine and masculine energy healing', items: [['Divine Feminine Activation', 'Connecting with feminine energy for intuition and self-expression.']] },
  { title: 'Feminine archetypes and goddess work', items: [
    ['Maiden-Mother-Crone Cycles', 'Understanding the symbolic stages of womanhood.'],
    ['Dark Feminine Integration', 'Exploring the shadow aspects of feminine power and sensuality.'],
  ] },
  { title: 'Channeling method', items: [['Conscious Channeling', 'Transmitting messages from higher consciousness while staying fully aware.']] },
];
