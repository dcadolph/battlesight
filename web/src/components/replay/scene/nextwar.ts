// The end card's offer of the next battle in the same war. Pure, so the stage and the tests share
// it. The server chooses the battle; see NextByDate in internal/battles/next_in_war.go.

/** nextWarLead returns the words over the next battle's name: "Next in the" and the war's short
 * name when its record has one, else its full name. */
export function nextWarLead(war: string, short?: string): string {
  return `Next in the ${short?.trim() || war}`;
}
