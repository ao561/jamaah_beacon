// Makes the pair of keys that notifications are signed with, once: node scripts/push-keys.mjs <file>
//
// Writes them to a new file for `supabase secrets set --env-file <file>`, without showing the private one.
// Delete the file afterwards, and never commit it. Making a new pair later turns notifications off on every
// phone, because each one only accepts messages signed with the key it was given.

import { writeFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) throw new Error('Say which file to write: node scripts/push-keys.mjs <file>');

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
// Only for this user, and never over a pair that already exists.
writeFileSync(file, `PUSH_PUBLIC_KEY=${publicKey}\nPUSH_PRIVATE_KEY=${d}\n`, { mode: 0o600, flag: 'wx' });
console.log(`Saved to ${file}. The public key, for VITE_PUSH_PUBLIC_KEY:\n${publicKey}`);
