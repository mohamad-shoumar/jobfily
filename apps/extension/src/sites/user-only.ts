/**
 * Questions only the user may answer, whatever the profile says: agreeing to something, vouching for
 * something, signing, and the riddles that tell people from machines.
 */
const USER_ONLY = [
  /\bi (?:hereby |also |further )?(?:agree|consent|certify|acknowledge|confirm|declare|attest|accept|understand|authori[sz]e|have read)\b/,
  /\bi(?: a|')m consenting\b/,
  /\b(?:agree|consent) to (?:allow|receive|receiving|the|our)\b/,
  /\b(?:do )?you (?:agree|consent|accept|acknowledge)\b/,
  /\b(?:truthful|true|complete) and (?:accurate|correct|complete)\b/,
  /\b(?:review|read|accept) the\b.*\b(?:privacy|policy|notice|terms|agreement)\b/,
  /\bsignature\b|\btype your (?:full |legal )*name\b/,
  /\bif you(?: are|'re)(?: an?)? (?:ai|llm|bot|robot|language model|automated)\b/,
  /\b(?:submitted|written|completed|filled(?: in| out)?) by a (?:human|person|bot)\b/,
  /\b(?:not a|are you a|you are a|you're a) (?:robot|human|bot)\b/,
];
const AGREES =
  /^i (?:agree|consent|accept|acknowledge|certify|confirm|understand|have read)\b|\bi (?:do not |don't )?(?:agree|consent)\b/;

const plain = (text: string) => text.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim();

export function isUserOnly(question: string, options: string[] = []): boolean {
  const asked = plain(question);
  return (
    USER_ONLY.some((pattern) => pattern.test(asked)) ||
    options.some((option) => AGREES.test(plain(option)))
  );
}
