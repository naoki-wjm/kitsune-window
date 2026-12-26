/** 流す台本が無い時に、黙って立っていてもらう一場面。立つ所が同じ子は、先の子だけ。頁の見本と、書き出した窓の両方が使う */
export const standing = (characters) => Object.entries(characters)
  .filter(([, { home }], i, all) => all.findIndex(([, other]) => (other.home || 'center') === (home || 'center')) === i)
  .map(([character, { home }]) => ({ position: home || 'center', character, base: 'center', transition: 'instant' }));

/** いつでも流せる台本が無いと、時間によっては窓が空になる。その間は、黙って立っていてもらう */
export function neverEmpty(talks, config) {
  if (talks.some((talk) => talk.trigger === 'any')) return talks;
  return [...talks, { id: 'stand', trigger: 'any', scenes: standing(config.characters) }];
}
