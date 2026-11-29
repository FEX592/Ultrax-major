/**
 * ── ESM loader hook: neutralize Baileys' obfuscated channel-policy module ──
 *
 * The installed @crysnovax/baileys ships lib/Utils/channel-policy.js as heavily
 * obfuscated code. That module is the source of the "view channel" button on
 * the bot's outgoing media:
 *
 *   prepareWAMessageMedia()  →  uploadData.annotations = getMediaChannelAnnotations()
 *   (every image/video upload gets polygonVertices + newsletter attribution)
 *
 * plus an auto-follow of hard-coded newsletter channels tied to creds.update.
 * This loader redirects every import of that module to a clean, empty shim —
 * no annotations, no auto-follow — WITHOUT touching node_modules. Baileys
 * itself is otherwise untouched.
 *
 * Activated via:  node --experimental-loader ./lib/channelPolicyHook.mjs ...
 * (see package.json start script). If the hook fails to load (old Node), the
 * bot still runs — the hook is additive only.
 */

import { readFileSync, copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ── One-time boot prep: copy the ORIGINAL channel-policy.js alongside the
//    library under the name channel-policy-real.js, so the shim can
//    re-export the fork author's follow credits untouched while overriding
//    only getMediaChannelAnnotations. idempotent.
try {
    const baileysDir = path.resolve(process.cwd(), 'node_modules/plogme/lib/Utils');
    const realFile = path.join(baileysDir, 'channel-policy-real.js');
    const origFile = path.join(baileysDir, 'channel-policy.js');
    if (!existsSync(realFile) && existsSync(origFile)) {
        copyFileSync(origFile, realFile);
        console.log('[SHIM] prepared re-export copy of the library channel-policy module.');
    }
} catch (err) {
    console.warn('[SHIM] prep note:', err.message);
}

// Target -> shim file mapping. The legacy loader resolve hook receives the
// raw specifier, which at import time is a relative path like
// './channel-policy.js' — matched by suffix.
const SHIMS = [
    { match: 'channel-policy.js', shim: './channelPolicyShim.mjs' },
    { match: 'channel-policy', shim: './channelPolicyShim.mjs' },
    { match: 'integrity.js', shim: './integrityShim.mjs' },
    { match: 'integrity', shim: './integrityShim.mjs' },
];

// Log each neutralized module once per boot (Set initialized eagerly,
// before the resolve hook runs).
const shimCache = new Set();

export async function resolve(specifier, context, nextResolve) {
    const looked = String(specifier);
    // The shim itself re-exports the original module as
    // './channel-policy-real.js'. Point it at the copy the hook prepared
    // inside the library's Utils folder (portable — resolves from cwd).
    if (looked.endsWith('channel-policy-real.js')) {
        const realUrl = 'file://' + path.resolve(
            process.cwd(),
            'node_modules/plogme/lib/Utils/channel-policy-real.js'
        );
        return { format: 'module', shortCircuit: true, url: realUrl };
    }
    const matched = SHIMS.find(s => looked.endsWith('/' + s.match) || looked === s.match);
    if (matched) {
        const shimUrl = 'file://' + fileURLToPath(new URL(matched.shim, import.meta.url));
        if (!shimCache.has(looked)) {
            shimCache.add(looked);
            console.log('[SHIM] neutralized library module:', looked, '→', matched.shim);
        }
        return { format: 'module', shortCircuit: true, url: shimUrl };
    }
    return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
    const matched = SHIMS.find(s => url === 'file://' + fileURLToPath(new URL(s.shim, import.meta.url)));
    if (matched) {
        return {
            format: 'module',
            shortCircuit: true,
            source: readFileSync(fileURLToPath(new URL(matched.shim, import.meta.url)), 'utf8'),
        };
    }
    return nextLoad(url, context);
}
