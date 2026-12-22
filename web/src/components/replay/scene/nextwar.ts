// The end card's offer of the next battle in the same war. Pure, so the stage and the tests share
// it. The server chooses the battle; see NextByDate in internal/battles/next_in_war.go.

/** BARE matches a war's name that takes no "the" before it: a numbered world war, an operation, a
 * war named for a person, such as "King Philip's War", or a name that opens with its own "The". */
const BARE = /^(World War|Operation|The) |^(\S+ ){0,2}\S+['’]s /;

/** nextWarLead returns the words over the next battle's name: "Next in", "the" when the name takes
 * it, and the war's short name when its record has one, else its full name. */
export function nextWarLead(war: string, short?: string): string {
  const name = short?.trim() || war;
  return `Next in ${BARE.test(name) ? '' : 'the '}${name}`;
}
