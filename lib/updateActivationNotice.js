'use strict';

const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const { getLastAppliedUpdate } = require('./hostedUpdateClient');
const { getRegisteredOwnerNumbers } = require('./isOwner');

function cleanNumber(value) {
    return String(value || '').split(':')[0].split('@')[0].replace(/\D/g, '');
}

function defaultStateFile() {
    const dataRoot = process.env.ULTRAX_DATA_PATH || path.join(__dirname, '..', 'data');
    return path.join(dataRoot, 'update-activation-notices.json');
}

function readState(file) {
    try {
        const value = JSON.parse(fs.readFileSync(file, 'utf8'));
        return value && typeof value === 'object' ? value : { delivered: {} };
    } catch (_) {
        return { delivered: {} };
    }
}

function writeState(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
    fs.renameSync(temporary, file);
}

function ownerRecipients(ownerNumbers) {
    const numbers = Array.isArray(ownerNumbers)
        ? ownerNumbers
        : [settings.ownerNumber, ...getRegisteredOwnerNumbers()];
    return [...new Set(numbers.map(cleanNumber).filter(number => /^\d{5,18}$/.test(number)))].map(number => `${number}@s.whatsapp.net`);
}

function activationNoticeText(applied) {
    const notes = String(applied.releaseNotes || '').replace(/\s+/g, ' ').trim().slice(0, 360);
    const detail = notes ? `┃\n┃ ${notes}` : '';
    return [
        '╭━━━[ ✅ *UPDATE ACTIVE* ]━━━',
        `┃ Version: ${applied.version}`,
        `┃ Type: ${applied.kind}`,
        `┃ Files: ${Number.isSafeInteger(applied.fileCount) ? applied.fileCount : 'verified'}`,
        detail,
        '┃',
        '┃ The update is applied and WhatsApp is connected.',
        '┃ ULTRAX is ready for commands.',
        '╰━━━[ _𝐮𝐥𝐭𝐫𝐚𝐱-𝐦𝐚𝐣𝐨𝐫 𝐛𝐨𝐭_ ]━━━',
    ].filter(Boolean).join('\n');
}

async function notifyOwnersOfAppliedUpdate(options = {}) {
    const applied = options.appliedUpdate || getLastAppliedUpdate();
    const sock = options.sock;
    if (!sock || typeof sock.sendMessage !== 'function' || !applied?.releaseId || !applied?.version) {
        return { sent: 0, skipped: 0, releaseId: applied?.releaseId || null };
    }

    const stateFile = options.stateFile || defaultStateFile();
    const state = readState(stateFile);
    state.delivered = state.delivered && typeof state.delivered === 'object' ? state.delivered : {};
    const delivered = new Set(Array.isArray(state.delivered[applied.releaseId]?.recipients)
        ? state.delivered[applied.releaseId].recipients
        : []);

    let sent = 0;
    let skipped = 0;
    for (const recipient of ownerRecipients(options.ownerNumbers)) {
        if (delivered.has(recipient)) {
            skipped += 1;
            continue;
        }
        await sock.sendMessage(recipient, { text: activationNoticeText(applied) });
        delivered.add(recipient);
        sent += 1;
        state.delivered[applied.releaseId] = { recipients: [...delivered], deliveredAt: Date.now() };
        writeState(stateFile, state);
    }
    return { sent, skipped, releaseId: applied.releaseId };
}

module.exports = { activationNoticeText, notifyOwnersOfAppliedUpdate, ownerRecipients };
