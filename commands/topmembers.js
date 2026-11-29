'use strict';
const fs   = require('fs');
const path = require('path');
const { createCanvas, loadAvatar, drawCircleAvatar, drawBar, renderCard } = require('../lib/canvasRender');
const { randomScheme, drawTerminalBackground, drawWindowChrome, drawCursorLine, promptPrefix } = require('../lib/cyberTheme');

const DATA_FILE = path.join(process.cwd(), 'data', 'messageCount.json');

// ── Card renderer ────────────────────────────────────────────────────────────
// Same reasoning as leaderboard.js's renderer: any failure here falls back
// to the plain-text version, never breaks the command outright.
async function renderTopMembersCard(sock, resolved) {
    const rowH = 84;
    const headerH = 34 + 96;
    const width = 900;
    const height = headerH + resolved.length * rowH + 60;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const s = randomScheme();

    drawTerminalBackground(ctx, width, height, s);
    const barH = drawWindowChrome(ctx, width, height, s, '~/ultrax-major/topmembers.log');

    ctx.textAlign = 'left';
    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = s.fg;
    ctx.fillText('TOP MEMBERS', 40, barH + 44);
    ctx.font = '15px monospace';
    ctx.fillStyle = s.dim;
    ctx.fillText(`// most active, top ${resolved.length}`, 40, barH + 68);

    const medalColors = ['#FFD700', '#C0C0C0', '#CD7F32'];
    const maxCount = resolved[0]?.count || 1;

    const avatars = await Promise.all(resolved.map(e => loadAvatar(sock, e.realJid)));

    resolved.forEach((entry, i) => {
        const y = headerH + i * rowH;
        const cy = y + rowH / 2;

        ctx.fillStyle = i % 2 === 0 ? s.panel : 'transparent';
        if (i % 2 === 0) ctx.fillRect(20, y + 4, width - 40, rowH - 8);
        ctx.strokeStyle = i < 3 ? medalColors[i] : s.chrome;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(20, y + 4); ctx.lineTo(20, y + rowH - 4); ctx.stroke();

        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = i < 3 ? medalColors[i] : s.dim;
        ctx.fillText(promptPrefix(i + 1), 40, cy);

        drawCircleAvatar(ctx, avatars[i], 155, cy, 26, entry.phone);

        ctx.textAlign = 'left';
        ctx.fillStyle = s.fg;
        ctx.font = '18px monospace';
        ctx.fillText(`+${entry.phone}`, 200, cy - 10);

        drawBar(ctx, 200, cy + 4, 410, 10, entry.count / maxCount, medalColors[i] || s.accent);

        ctx.textAlign = 'right';
        ctx.font = 'bold 18px monospace';
        ctx.fillStyle = s.fg;
        ctx.fillText(`${entry.count} msgs`, width - 40, cy + 4);
    });

    drawCursorLine(ctx, 30, height - 24, s);
    return canvas.encode('png');
}

// ── JID helpers ────────────────────────────────────────────────────────────────
// Extract bare number: "1234:5@s.whatsapp.net" → "1234",  "1234@lid" → "1234"
function jidNum(jid) {
    if (!jid || typeof jid !== 'string') return '';
    return jid.split(':')[0].split('@')[0].trim();
}

// ── Cache ──────────────────────────────────────────────────────────────────────
let _cache = null;
let _dirty = false;

function loadCounts() {
    if (_cache) return _cache;
    let raw = {};
    try {
        if (fs.existsSync(DATA_FILE)) raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch (e) {
        console.error('[topmembers] parse error:', e.message);
    }
    // Merge any same-number duplicates (e.g. @lid + @s.whatsapp.net for the same person)
    const out = {};
    for (const [gid, members] of Object.entries(raw)) {
        if (!gid.includes('@') || typeof members !== 'object') continue;
        out[gid] = {};
        for (const [uid, count] of Object.entries(members)) {
            if (typeof count !== 'number') continue;
            const num = jidNum(uid);
            if (!num) continue;
            const canon = Object.keys(out[gid]).find(k => jidNum(k) === num) || uid;
            out[gid][canon] = (out[gid][canon] || 0) + count;
        }
    }
    _cache = out;
    return _cache;
}

function saveCounts() {
    if (!_cache) return;
    try { fs.writeFileSync(DATA_FILE, JSON.stringify(_cache, null, 2)); _dirty = false; }
    catch (e) { console.error('[topmembers] save error:', e.message); }
}

setInterval(() => { if (_dirty) saveCounts(); }, 60_000);

// ── Increment (called on every group message) ─────────────────────────────────
function incrementMessageCount(groupId, userId) {
    const counts = loadCounts();
    const num    = jidNum(userId);
    if (!num) return;
    if (!counts[groupId]) counts[groupId] = {};
    const canon = Object.keys(counts[groupId]).find(k => jidNum(k) === num) || userId;
    counts[groupId][canon] = (counts[groupId][canon] || 0) + 1;
    _dirty = true;
}

// ── Display ───────────────────────────────────────────────────────────────────
async function topMembers(sock, chatId, isGroup, message) {
    if (!isGroup) {
        return sock.sendMessage(chatId, {
            text: '❌ This command is only available in group chats.'
        }, { quoted: message });
    }

    const counts      = loadCounts();
    const groupCounts = counts[chatId] || {};

    const sorted = Object.entries(groupCounts)
        .filter(([, c]) => typeof c === 'number' && c > 0)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10);

    if (!sorted.length) {
        return sock.sendMessage(chatId, {
            text:
`╭━━━━━「 📊 *top members* 」━┈⟢
┃
┃  📭 No activity recorded yet.
┃  Start chatting to appear here!
┃
╰━━━━━━━━━━━━━━━━━━━━━━━━━━┈⟢`
        }, { quoted: message });
    }

    // ── Resolve real JIDs from group metadata ─────────────────────────────────
    // This is the only guaranteed way to get a working mention JID.
    let participantMap = {};   // num → real JID from groupMetadata
    let phoneMap = {};         // num → real phone number (for plain-text display)
    try {
        const meta = await sock.groupMetadata(chatId);
        for (const p of meta.participants) {
            const key = jidNum(p.id);
            participantMap[key] = p.id;
            // In @lid-addressed groups p.id IS a @lid — p.phoneNumber carries
            // the actual number. Falling back to p.id/p.lid means the
            // "@number" text below would show LID digits, not a real
            // number, even though the mention itself still resolves fine.
            phoneMap[key] = p.phoneNumber ? jidNum(p.phoneNumber) : key;
        }
    } catch (e) {
        console.error('[topmembers] groupMetadata fetch failed:', e.message);
    }

    // Resolve each stored entry to a real JID (fall back to stored key if not in group)
    const resolved = sorted.map(([storedJid, count]) => {
        const num     = jidNum(storedJid);
        const realJid = participantMap[num] || storedJid;
        const phone   = phoneMap[num] || num; // best effort — may still be a LID if never resolved
        return { realJid, phone, count };
    });

    // ── Build message ─────────────────────────────────────────────────────────
    const medals   = ['🥇', '🥈', '🥉'];
    const maxCount = resolved[0].count;
    const bar      = (c) => {
        const f = Math.max(1, Math.round((c / maxCount) * 8));
        return '█'.repeat(f) + '░'.repeat(8 - f);
    };

    const rows = resolved.map(({ phone, count }, i) => {
        const badge = medals[i] || `  ${i + 1}.`;
        return `┃ ${badge} @${phone}\n┃      ${bar(count)}  *${count} msgs*`;
    });

    const textFallback =
`╭─「📊」 *Top Members*\nmost active — top ${resolved.length}\n\n${rows.join('\n')}`;

    const sendOpts = {
        mentions: resolved.map(e => e.realJid),   // real JIDs from groupMetadata
        contextInfo: {
        }
    };

    try {
        const png = await renderCard(
            () => renderTopMembersCard(sock, resolved),
            'TOP MEMBERS',
            resolved.map((e, i) => `#${i + 1}  +${e.phone}  —  ${e.count} msgs`)
        );
        if (!png) throw new Error('No renderer available (canvas and Jimp fallback both failed)');
        await sock.sendMessage(chatId, { image: png, caption: '📊 *Top Members*', ...sendOpts }, { quoted: message });
    } catch (err) {
        console.error('[topmembers] Card render failed, falling back to text:', err.message);
        await sock.sendMessage(chatId, { text: textFallback, ...sendOpts }, { quoted: message });
    }
}

module.exports = { incrementMessageCount, topMembers };
