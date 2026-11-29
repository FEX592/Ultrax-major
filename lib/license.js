'use strict';
/**
 * lib/license.js — License verification via GitHub Gist
 *
 * How it works:
 *  - On startup, bot fetches your public Gist and checks if its LICENSE_KEY is active
 *  - Checks again every 6 hours while running
 *  - If license is missing or revoked, bot DMs owner then shuts down after 60s grace
 *
 * Setup:
 *  1. Create a PUBLIC GitHub Gist with a file called "licenses.json"
 *  2. Set GIST_ID in your .env to the Gist ID (from the URL)
 *  3. Set LICENSE_KEY in your .env to this bot instance's key
 *  4. Add an entry to your Gist: { "licenses": { "YOUR_KEY": { "active": true } } }
 *
 * To revoke: set "active": false in the Gist — bot will shut down within 6 hours
 */

const axios = require('axios');
const fs    = require('fs');
const path  = require('path');

const GIST_ID      = process.env.GIST_ID      || '';
const LICENSE_KEY  = process.env.LICENSE_KEY  || '';
const CHECK_EVERY  = 6 * 60 * 60 * 1000; // 6 hours
const GRACE_MS     = 60 * 1000;           // 60s grace before shutdown

let _sock      = null;
let _interval  = null;
let _ownerJid  = null;

async function fetchLicense() {
    if (!GIST_ID || !LICENSE_KEY) {
        console.log('[LICENSE] ⚠️  No GIST_ID or LICENSE_KEY set — skipping check');
        return true;
    }

    try {
        const res = await axios.get(`https://api.github.com/gists/${GIST_ID}`, {
            timeout: 15000,
            headers: { 'Accept': 'application/vnd.github.v3+json', 'User-Agent': 'MajorBot' }
        });

        const files   = res.data?.files || {};
        const file    = files['licenses.json'] || Object.values(files)[0];
        const content = file?.content;
        if (!content) throw new Error('licenses.json not found in Gist');

        const data    = JSON.parse(content);
        const license = data?.licenses?.[LICENSE_KEY];

        if (!license) {
            console.log('[LICENSE] ❌ Key not found in Gist:', LICENSE_KEY);
            return false;
        }
        if (license.active === false) {
            console.log('[LICENSE] ❌ License REVOKED for key:', LICENSE_KEY);
            return false;
        }

        console.log('[LICENSE] ✅ License valid — key:', LICENSE_KEY);
        return true;
    } catch (err) {
        // On network error: allow bot to keep running (benefit of the doubt)
        console.log('[LICENSE] ⚠️  Check failed (network?) — allowing:', err.message);
        return true;
    }
}

async function handleRevoked() {
    console.log('[LICENSE] 🔴 License revoked — shutting down in 60s');

    if (_sock && _ownerJid) {
        try {
            await _sock.sendMessage(_ownerJid, {
                text: '🔴 *License Revoked*\n\nYour MajorBot license has been revoked or expired.\n\nBot will shut down in 60 seconds.\nContact the bot provider to renew.'
            });
        } catch (_) {}
    }

    setTimeout(() => {
        console.log('[LICENSE] 🔴 Shutting down — license invalid');
        process.exit(0);
    }, GRACE_MS);
}

async function checkLicense() {
    const valid = await fetchLicense();
    if (!valid) await handleRevoked();
    return valid;
}

/**
 * Call this on bot startup
 * sock     — Baileys socket (for DM notification)
 * ownerNum — owner's phone number (to DM on revoke)
 */
async function initLicense(sock, ownerNum) {
    _sock     = sock;
    _ownerJid = ownerNum + '@s.whatsapp.net';

    const valid = await checkLicense();
    if (!valid) return false;

    // Periodic re-check every 6 hours
    if (_interval) clearInterval(_interval);
    _interval = setInterval(checkLicense, CHECK_EVERY);

    return true;
}

module.exports = { initLicense, checkLicense };
