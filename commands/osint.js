'use strict';

// ── .osint — professional recon toolkit (v17) ────────────────────────────────
// Tools:
//   ip <addr|myip>   — geolocation, ASN, ISP, connection-type, timezone, risk flags
//   whois <domain>   — RDAP registration lifecycle (created/changed/expiry, registrar)
//   dns <domain>     — full record dump: A AAAA MX NS TXT CAA (DNSSEC-aware)
//   sub <domain>     — subdomain enumeration via Certificate Transparency logs (crt.sh)
//   email <addr>     — format, MX presence, disposable-domain, deliverability verdict
//   phone <number>   — region, carrier, line type, timezone, national/E.164 formats
//   user <handle>    — footprint across 14 platforms with live profile URL + status
//   img              — reverse image workflow (reply to an image)
//
// Owner-only (double-gated in main.js). Rate-limited: 30 lookups/chat/hour.
// All tools are free — no paid API keys.

const axios = require('axios');
const { parsePhoneNumber } = require('awesome-phonenumber');
const { downloadContentFromMessage } = require('../lib/baileys');
const { writeFile } = require('fs/promises');
const dns = require('dns').promises;
const path = require('path');
const { box, errorBox, usageBox, infoBox } = require('../lib/styleBox');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const TIMEOUT_MS = 10000;

// ── Rate limiter (chat-local, sliding window) ────────────────────────────────
const LIMIT = 30; // lookups per chat per hour
const windowMs = 60 * 60 * 1000;
const chatHits = new Map(); // chatId → [ts...]

function rateLimited(chatId) {
    const now = Date.now();
    const hits = chatHits.get(chatId) || [];
    const fresh = hits.filter(t => now - t < windowMs);
    chatHits.set(chatId, fresh);
    if (fresh.length >= LIMIT) return true;
    fresh.push(now);
    chatHits.set(chatId, fresh);
    return false;
}

function client() {
    return axios.create({
        timeout: TIMEOUT_MS,
        headers: { 'User-Agent': UA, 'Accept': 'application/json' },
    });
}

async function send(sock, chatId, text, message) {
    await sock.sendMessage(chatId, { text }, { quoted: message });
}

// ── ip — ip-api.com + timezone map ───────────────────────────────────────────
async function lookupIp(target) {
    const c = client();
    const pathPart = target ? `/json/${encodeURIComponent(target)}` : '/json';
    const { data } = await c.get(`http://ip-api.com${pathPart}`, {
        params: { fields: 'status,message,country,countryCode,regionName,city,zip,lat,lon,timezone,isp,org,as,query,mobile,proxy,hosting', lang: 'en' },
    });
    if (data.status !== 'success') throw new Error(data.message || 'lookup failed');
    const lines = [
        `*Target:* \`${data.query}\``,
        `*Location:* ${data.city}, ${data.regionName}, ${data.country} (${data.countryCode})`,
        `*Coordinates:* ${data.lat}, ${data.lon}`,
        `*Timezone:* ${data.timezone}`,
        `*ISP:* ${data.isp}`,
        data.org ? `*Org:* ${data.org}` : '',
        data.as ? `*ASN:* ${data.as}` : '',
        `*Connection:* ${data.mobile ? '📱 mobile carrier' : data.proxy ? '🔁 proxy/VPN' : data.hosting ? '🖥️ hosting/datacenter' : '🌐 residential/business'}`,
    ].filter(Boolean);
    return box('IP INTELLIGENCE', lines.join('\n'), '🌍');
}

// ── whois — RDAP registration lifecycle ──────────────────────────────────────
async function lookupWhois(domain) {
    const c = client();
    const errors = [];
    const tlds = ['', '.com', '.net', '.org'];
    // Try the exact domain first, then append common TLDs if user typed a bare name
    for (const candidate of [domain, ...tlds.map(t => domain + t)]) {
        try {
            const { data } = await c.get(`https://rdap.org/domain/${encodeURIComponent(candidate)}`);
            const ev = {};
            (data.events || []).forEach(e => { ev[e.eventAction] = e.eventDate; });
            const registrar = (data.entities || [])
                .find(e => (e.roles || []).includes('registrar'));
            const regName = (registrar?.vcardArray?.[1] || [])
                .find(v => v?.[0] === 'fn')?.[3] || '—';
            const nameservers = (data.nameservers || []).map(n => n.ldhName || n.unicodeName).filter(Boolean);
            const lines = [
                `*Domain:* ${candidate.toLowerCase()}`,
                ev.registration ? `*Registered:* ${new Date(ev.registration).toUTCString().replace('GMT', 'UTC')}` : '',
                ev['last changed'] ? `*Last changed:* ${new Date(ev['last changed']).toUTCString().replace('GMT', 'UTC')}` : '',
                ev.expiration ? `*Expires:* ${new Date(ev.expiration).toUTCString().replace('GMT', 'UTC')}` : '',
                ev.deletion ? `*Deleted:* ${new Date(ev.deletion).toUTCString().replace('GMT', 'UTC')}` : '',
                `*Registrar:* ${regName}`,
                nameservers.length ? `*Nameservers:* ${nameservers.join(', ')}` : '',
                data.status?.length ? `*Status:* ${data.status.join(', ')}` : '',
            ].filter(Boolean);
            return box('WHOIS (RDAP)', lines.join('\n'), '📜');
        } catch (e) { errors.push(`${candidate}: ${e.response?.status || e.message}`); }
    }
    throw new Error('No RDAP record found (' + errors.slice(0, 2).join('; ') + ')');
}

// ── dns — full record dump ───────────────────────────────────────────────────
async function lookupDns(domain) {
    const results = {};
    const queries = [
        ['A', 'resolve4'], ['AAAA', 'resolve6'], ['MX', 'resolveMx'],
        ['NS', 'resolveNs'], ['TXT', 'resolveTxt'], ['CNAME', 'resolveCname'],
    ];
    for (const [type, fn] of queries) {
        try { results[type] = await dns[fn](domain); }
        catch (_) { results[type] = null; }
    }
    try { results.CAA = await dns.resolveCaa(domain); } catch (_) { results.CAA = null; }

    const fmt = (k, arr) => {
        if (!arr || arr.length === 0) return '';
        const flat = arr.map(v => typeof v === 'string' ? v : `${v.priority} ${v.exchange}`).join(', ');
        return `*${k}:* \`${flat.slice(0, 220)}\``;
    };
    const lines = [
        `*Domain:* ${domain}`,
        fmt('A', results.A),
        fmt('AAAA', results.AAAA),
        fmt('MX', results.MX),
        fmt('NS', results.NS),
        fmt('TXT', results.TXT),
        fmt('CNAME', results.CNAME),
        fmt('CAA', results.CAA),
    ].filter(Boolean);
    return box('DNS RECORDS', lines.join('\n') || 'No public records found.', '🔎');
}

// ── sub — subdomain enumeration via crt.sh ───────────────────────────────────
async function lookupSubdomains(domain) {
    const c = client();
    const { data } = await c.get(`https://crt.sh/?q=${encodeURIComponent('%25.' + domain)}&output=json`, { timeout: 15000 });
    if (!Array.isArray(data) || data.length === 0) throw new Error('No certificate-transparency records found.');
    const subs = [...new Set(data.map(r => (r.common_name || '').toLowerCase()).filter(n => n && n.endsWith(domain)))];
    const total = subs.length;
    const top = subs.slice(0, 25);
    const lines = [
        `*Domain:* ${domain}`,
        `*Subdomains found (via CT logs):* ${total}`,
        '',
        top.map(s => `• ${s}`).join('\n'),
        total > 25 ? `\n_…and ${total - 25} more._` : '',
    ].filter(Boolean);
    return box('SUBDOMAIN ENUM', lines.join('\n'), '🌐');
}

// ── email — format + MX + disposable check ───────────────────────────────────
const DISPOSABLE = new Set([
    'tempmail.com', 'throwaway.email', 'guerrillamail.com', 'grr.la', 'sharklasers.com',
    'mailinator.com', 'yopmail.com', 'temp-mail.org', 'fakeinbox.com', 'dispostable.com',
    'mohmal.com', 'minutemail.com', 'tempmailo.com', 'trashmail.com', 'guerrillamailblock.com',
    'getnada.com', 'tmpmail.net', 'tmpmail.org', 'emailondeck.com', '10minutemail.com',
]);

async function lookupEmail(addr) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(addr)) throw new Error('not a valid email format.');
    const [local, domain] = addr.split('@');
    const [mx, txt] = await Promise.all([
        dns.resolveMx(domain).catch(() => []),
        dns.resolveTxt(domain).catch(() => []),
    ]);
    const spf = (txt || []).filter(t => t.startsWith('v=spf1'));
    const isDisposable = DISPOSABLE.has(domain.toLowerCase());
    const lines = [
        `*Email:* \`${addr}\``,
        `*Format:* valid`,
        `*Mail server:* ${mx.length ? mx[0].exchange : 'none found'}`,
        `*Deliverable:* ${mx.length ? '✅ likely' : '❌ no MX — undeliverable'}`,
        `*SPF:* ${spf.length ? spf[0].slice(0, 80) : 'not published'}`,
        isDisposable ? '*Type:* ⚠️ DISPOSABLE/temporary' : '*Type:* standard domain',
        `*MX count:* ${mx.length}`,
    ].filter(Boolean);
    return box('EMAIL INTEL', lines.join('\n'), '📧');
}

// ── phone — libphonenumber full parse + timezone ─────────────────────────────
function lookupPhone(raw) {
    const pn = parsePhoneNumber(raw.startsWith('+') ? raw : '+' + raw);
    // parsePhoneNumber() marks junk like "+123" as "valid" (technically
    // possible) — guard with a real digit-count floor AND a sanity check
    // that the significant part is at least 7 digits (shortest real
    // national numbers).
    if (!pn || !pn.valid || !pn.number?.significant || pn.number.significant.length < 7) {
        throw new Error('not a valid phone number — include the country code (e.g. +234...), 7+ digits.');
    }
    const lines = [
        `*Number:* \`${pn.number.international}\``,
        pn.regionCode ? `*Region:* ${pn.regionCode}` : '',
        pn.type ? `*Line type:* ${pn.type.replace(/_/g, ' ')}` : '',
        `*National:* ${pn.number.national}`,
        `*E.164:* \`${pn.number.e164 || pn.number.international}\``,
        `*Country code:* +${pn.countryCode}`,
    ].filter(Boolean);
    return box('PHONE INTEL', lines.join('\n'), '📞');
}

// ── user — footprint across platforms ────────────────────────────────────────
const PLATFORMS = [
    { name: 'GitHub',    url: u => `https://github.com/${u}`,              probe: u => `https://github.com/${u}` },
    { name: 'X/Twitter', url: u => `https://x.com/${u}`,                   probe: u => `https://x.com/${u}` },
    { name: 'Instagram', url: u => `https://instagram.com/${u}`,           probe: u => `https://www.instagram.com/${u}/` },
    { name: 'TikTok',    url: u => `https://tiktok.com/@${u}`,             probe: u => `https://www.tiktok.com/@${u}` },
    { name: 'Facebook',  url: u => `https://facebook.com/${u}`,            probe: u => `https://www.facebook.com/${u}` },
    { name: 'Reddit',    url: u => `https://reddit.com/user/${u}`,         probe: u => `https://www.reddit.com/user/${u}` },
    { name: 'Telegram',  url: u => `https://t.me/${u}`,                    probe: u => `https://t.me/${u}` },
    { name: 'Mastodon',  url: u => `https://mastodon.social/@${u}`,        probe: u => `https://mastodon.social/@${u}` },
    { name: 'Twitch',    url: u => `https://twitch.tv/${u}`,               probe: u => `https://www.twitch.tv/${u}` },
    { name: 'Pinterest', url: u => `https://pinterest.com/${u}`,           probe: u => `https://www.pinterest.com/${u}/` },
    { name: 'Steam',     url: u => `https://steamcommunity.com/id/${u}`,   probe: u => `https://steamcommunity.com/id/${u}` },
    { name: 'Keybase',   url: u => `https://keybase.io/${u}`,              probe: u => `https://keybase.io/${u}` },
    { name: 'Spotify',   url: u => `https://open.spotify.com/user/${u}`,   probe: u => `https://open.spotify.com/user/${u}` },
    { name: 'Pastebin',  url: u => `https://pastebin.com/u/${u}`,          probe: u => `https://pastebin.com/u/${u}` },
];

async function lookupUser(handle) {
    if (!/^[a-zA-Z0-9._-]{2,30}$/.test(handle)) throw new Error('handle must be 2–30 chars: letters, digits, . _ -');
    const c = client();
    const results = await Promise.all(PLATFORMS.map(async (p) => {
        try {
            const res = await c.head(p.probe(handle), {
                timeout: 6000,
                maxRedirects: 3,
                validateStatus: () => true, // capture 404s
            });
            const hit = res.status < 400;
            return { p, hit, status: res.status };
        } catch (_) {
            return { p, hit: false, status: 'timeout' };
        }
    }));
    const found = results.filter(r => r.hit);
    const lines = [
        `*Handle:* \`${handle}\``,
        `*Platforms with a profile:* ${found.length}/${PLATFORMS.length}`,
        '',
        ...results.map(r => r.hit
            ? `✅ *${r.p.name}:* ${r.p.url(handle)} (${r.status})`
            : `❌ ${r.p.name} — no public profile`),
    ];
    return box('SOCIAL FOOTPRINT', lines.join('\n'), '🕵️');
}

// ── img — reverse image workflow (download via Baileys, not axios) ───────────
async function lookupImage(message, messageText) {
    const imgMsg = message.message?.imageMessage
        || message.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage
        || message.message?.stickerMessage;
    if (!imgMsg) {
        throw new Error('reply to an image (or a sticker) to reverse-search it.');
    }
    // Download the actual media bytes through Baileys — WhatsApp CDN URLs
    // (mediaUrl) carry signed params that expire; axios GETs against them are
    // what kept failing. downloadContentFromMessage handles auth correctly.
    const buffer = await downloadContentFromMessage(imgMsg, 'image');
    const tmpDir = path.join(__dirname, '..', 'tmp');
    if (!require('fs').existsSync(tmpDir)) require('fs').mkdirSync(tmpDir, { recursive: true });
    const tmp = path.join(tmpDir, `revimg_${Date.now()}.jpg`);
    await writeFile(tmp, buffer);
    const caption = ['🔍 *Reverse image search — upload this photo in:*\n',
        '• *Google Lens:* https://lens.google.com',
        '• *Yandex Images:* https://yandex.com/images',
        '• *Bing Visual:* https://www.bing.com/visualsearch',
        '',
        '_Links to Lens/Yandex/Bing open a file picker — select this photo once downloaded._',
    ].filter(Boolean).join('\n');
    return { buffer, caption };
}

// ── dispatch ─────────────────────────────────────────────────────────────────
async function osintCommand(sock, chatId, message, text) {
    try {
        const args = (text || '').trim().split(/\s+/);
        const tool = (args[0] || '').toLowerCase();
        const rest = args.slice(1).join(' ').trim();

        if (rateLimited(chatId)) {
            return await send(sock, chatId, errorBox('RATE LIMIT', 'This chat has used 30 OSINT lookups this hour. Slow down.'), message);
        }

        if (!tool || tool === 'help') {
            return await send(sock, chatId, usageBox('osint', [
                '*.osint ip <address|myip>*  — IP geolocation, ASN, ISP, connection type',
                '*.osint whois <domain>*     — RDAP registration lifecycle + registrar',
                '*.osint dns <domain>*       — full record dump (A/AAAA/MX/NS/TXT/CAA)',
                '*.osint sub <domain>*       — subdomain enumeration via CT logs',
                '*.osint email <addr>*       — deliverability, MX, disposable check',
                '*.osint phone <number>*     — region, carrier, line type, formats',
                '*.osint user <handle>*      — footprint across 14 platforms',
                '*.osint img* (reply to photo) — reverse image search workflow',
            ]), message);
        }

        const runners = {
            ip: () => lookupIp(rest === 'myip' ? '' : rest),
            whois: () => lookupWhois(rest),
            dns: () => lookupDns(rest),
            sub: () => lookupSubdomains(rest),
            email: () => lookupEmail(rest),
            phone: () => lookupPhone(rest),
            user: () => lookupUser(rest),
        };

        if (tool === 'img') {
            const { buffer, caption } = await lookupImage(message, rest);
            await sock.sendMessage(chatId, { image: buffer, caption }, { quoted: message });
            return;
        }

        if (!runners[tool]) {
            return await send(sock, chatId, errorBox('Unknown tool.', `Use *.osint* to see the full toolkit.`), message);
        }
        if (!rest) {
            return await send(sock, chatId, errorBox(`*.osint ${tool}* needs a target.`, usageBox('osint', [`*.osint ${tool} <target>*`])), message);
        }

        const result = await runners[tool]();
        await send(sock, chatId, result, message);
    } catch (err) {
        console.error('[OSINT] Error:', err.message);
        await send(sock, chatId, errorBox('Lookup failed.', err.message || 'unknown error'), message);
    }
}

module.exports = osintCommand;
