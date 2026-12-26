// Deterministic make.fun bind nonce, formula from the competition
// requirements entry_link check fix text:
//   mf1:<40-char lowercase unpadded RFC 4648 base32 of
//        sha256("makefun predicted bind v1\n<slug>\n<makefunAccountId>\n<agentId>")>
// 40 base32 chars encode exactly 25 bytes, so the digest is truncated
// to its first 25 bytes before encoding (the only reading under which
// the stated length holds; flagged in README as to-verify).
import { createHash } from 'node:crypto';

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
export function base32Lower(buf) {
  let bits = 0, val = 0, out = '';
  for (const byte of buf) {
    val = (val << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}

export function bindNonce(slug, makefunAccountId, agentId) {
  const digest = createHash('sha256')
    .update(`makefun predicted bind v1\n${slug}\n${makefunAccountId}\n${agentId}`)
    .digest();
  return 'mf1:' + base32Lower(digest.subarray(0, 25));
}
