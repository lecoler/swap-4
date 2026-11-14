import { keccak256, stringToHex } from 'viem';
import { legIdentity, stringifyCandidates, type CandidateQuoteGroup } from './layered-types';

const hash = (value: unknown) => keccak256(stringToHex(JSON.stringify(value)));

/** Same allowed routes, independent of source IDs, leg numbering and branch order.
 * Hash the DAG bottom-up; never enumerate its Cartesian product. The caller owns
 * the set for one amount/context round, not for later price refreshes. */
export function candidateGroupIdentity({ legs, group }: CandidateQuoteGroup): string {
  const identities = legs.map(legIdentity), tails: string[] = new Array(group.nodes.length);
  for (let i = group.nodes.length - 1; i >= 0; i--) {
    const node = group.nodes[i], leg = identities[Number(node.leg)];
    if (!leg || node.next.some(n => n <= BigInt(i) || !tails[Number(n)])) throw Error('CANDIDATE_GROUP_SHAPE');
    tails[i] = hash([leg, [...new Set(node.next.map(n => tails[Number(n)]))].sort()]);
  }
  const roots = group.roots.map(n => tails[Number(n)]);
  if (roots.some(n => !n)) throw Error('CANDIDATE_GROUP_SHAPE');
  return hash([group.currencies.map(t => t.toLowerCase()), [...new Set(roots)].sort()]);
}

/** Owned by one quote round. Value fingerprints also detect edited legs/DAGs;
 * weak keys release retired groups and never retain a cross-user quote. */
export function createCandidateGroupIdentity(): (group: CandidateQuoteGroup) => string {
  const entries = new WeakMap<CandidateQuoteGroup['group'], { fingerprint: string; key: string }>();
  return (value) => {
    const fingerprint = stringifyCandidates([value.legs, value.group]), cached = entries.get(value.group);
    if (cached?.fingerprint === fingerprint) return cached.key;
    const key = candidateGroupIdentity(value);
    entries.set(value.group, { fingerprint, key });
    return key;
  };
}

export function uniqueCandidateGroups<T extends CandidateQuoteGroup>(groups: readonly T[], delivered: Set<string>, identify = candidateGroupIdentity): T[] {
  return groups.filter(group => {
    const key = identify(group);
    if (delivered.has(key)) return false;
    delivered.add(key);return true;
  });
}
