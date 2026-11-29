'use strict';

const isAdmin = require('../lib/isAdmin');
const { successBox, errorBox, infoBox, denyBox } = require('../lib/styleBox');
const rb = require('../lib/regionBlock');

const pending = new Map();
const EXPIRY_MS = 5 * 60 * 1000;

function selectedId(message) {
    const m = message?.message || {};
    return m.listResponseMessage?.singleSelectReply?.selectedRowId
        || m.buttonsResponseMessage?.selectedButtonId
        || m.templateButtonReplyMessage?.selectedId
        || '';
}
function nativeFlowSelection(message) {
    const response = message?.message?.interactiveResponseMessage?.nativeFlowResponseMessage;
    if (!response?.paramsJson) return null;
    try {
        const params = JSON.parse(response.paramsJson);
        const raw = params.selected_items || params.selectedItems || params.selected_rows || params.selectedRows
            || params.selected_ids || params.selectedIds || params.selection || params.items;
        if (Array.isArray(raw)) return raw.map(item => typeof item === 'string' ? item : item?.id || item?.row_id || item?.rowId).filter(Boolean);
    } catch (_) {}
    return null;
}
function quotedId(message) {
    const m = message?.message || {};
    return m.extendedTextMessage?.contextInfo?.stanzaId
        || m.listResponseMessage?.contextInfo?.stanzaId
        || m.buttonsResponseMessage?.contextInfo?.stanzaId
        || m.templateButtonReplyMessage?.contextInfo?.stanzaId
        || m.interactiveResponseMessage?.contextInfo?.stanzaId
        || m.interactiveResponseMessage?.nativeFlowResponseMessage?.contextInfo?.stanzaId
        || null;
}
function replyText(message) {
    const m = message?.message || {};
    return (m.conversation || m.extendedTextMessage?.text || '').trim();
}
function senderKey(senderId) { return String(senderId || '').split(':')[0]; }

async function deleteMessage(sock, chatId, key) {
    if (!key?.id) return;
    try { await sock.sendMessage(chatId, { delete: key }); } catch (_) {}
}


async function requireAdmin(sock, chatId, senderId, message) {
    if (!chatId.endsWith('@g.us')) {
        await sock.sendMessage(chatId, { text: errorBox('rblock can only be used inside a group.') }, { quoted: message });
        return false;
    }
    const access = await isAdmin(sock, chatId, senderId);
    if (!access.isSenderAdmin) {
        await sock.sendMessage(chatId, { text: denyBox('Only group admins can configure regional blocking.') }, { quoted: message });
        return false;
    }
    if (!access.isBotAdmin) {
        await sock.sendMessage(chatId, { text: denyBox('Make me a group admin first so I can reject requests and remove blocked members.') }, { quoted: message });
        return false;
    }
    return true;
}

async function showMenu(sock, chatId, message) {
    await sock.sendMessage(chatId, {
        text: 'Regional blocking controls',
        title: 'rblock',
        buttonText: 'Open menu',
        sections: [{ title: 'Choose an action', rows: [
            { title: 'Block Region(s)', rowId: 'rblock:block' },
            { title: 'Fixed Region(s)', rowId: 'rblock:fixed' },
            { title: 'Unblock Region(s)', rowId: 'rblock:unblock' },
            { title: 'Blocked list', rowId: 'rblock:blocked-list' },
            { title: 'Whitelist Add', rowId: 'rblock:whitelist-add' },
            { title: 'Whitelist Del', rowId: 'rblock:whitelist-del' },
            { title: 'Whitelist', rowId: 'rblock:whitelist-list' },
            { title: 'Reset Whitelist', rowId: 'rblock:reset-whitelist' },
            { title: 'Reset All', rowId: 'rblock:reset-all' },
        ] }],
    }, { quoted: message });
}

async function showRegionSelector(sock, chatId, message, senderId, action, existing = []) {
    const catalog = rb.getRegionCatalog();
    existing = [...new Set(existing.map(rb.normalizeRegion).filter(Boolean))];
    const sections = [{ title: 'Selection', rows: [
        { title: `Done (${existing.length} selected)`, rowId: 'rblock:regions:done' },
        { title: 'Cancel', rowId: 'rblock:regions:cancel' },
    ] }];
    for (let i = 0; i < catalog.length; i += 40) {
        sections.push({ title: `Regions ${i + 1}-${Math.min(i + 40, catalog.length)}`, rows: catalog.slice(i, i + 40).map(region => ({ title: existing.includes(region.code) ? `✓ ${region.label}` : region.label, description: `+${region.code}`, rowId: `rblock:region:${region.code}` })) });
    }
    const sent = await sock.sendMessage(chatId, {
        text: `${action === 'fixed' ? 'Select the regions to ALLOW. All other regions will be blocked.' : action === 'unblock' ? 'Select the regions to remove from the block list.' : 'Select the regions to block.'}\n\nTap multiple countries one at a time, then choose Done.`,
        title: 'Choose country/region',
        buttonText: 'Open country menu',
        sections,
    }, { quoted: message });
    pending.set(sent.key.id, { kind: 'regions', action, selected: existing, senderId: senderKey(senderId), expiry: Date.now() + EXPIRY_MS });
}

function parseRegions(text) {
    const values = String(text || '').split(/[\s,]+/).map(rb.normalizeRegion);
    return [...new Set(values.filter(Boolean))];
}

function applyRegions(groupId, action, regions) {
    const current = rb.getGroupConfig(groupId);
    const result = { added: [], existing: [], removed: [], missing: [] };
    if (action === 'fixed') {
        rb.setGroupConfig(groupId, { mode: 'fixed', fixedRegions: regions, blockedRegions: [] });
        return { ...result, fixed: regions };
    }
    if (action === 'block') {
        const next = new Set(current.blockedRegions);
        for (const code of regions) (next.has(code) ? result.existing : result.added).push(code), next.add(code);
        rb.setGroupConfig(groupId, { mode: 'block', blockedRegions: [...next], fixedRegions: [] });
        return result;
    }
    const next = new Set(current.blockedRegions);
    for (const code of regions) (next.has(code) ? (result.removed.push(code), next.delete(code)) : result.missing.push(code));
    rb.setGroupConfig(groupId, { mode: current.mode, blockedRegions: [...next], fixedRegions: current.fixedRegions });
    return result;
}

function labels(codes) { return codes.length ? codes.map(rb.regionLabel).join(', ') : 'none'; }

async function showBlockedList(sock, chatId, message) {
    const config = rb.getGroupConfig(chatId);
    const mode = config.mode === 'fixed' ? 'fixed/allow-list mode' : 'block-list mode';
    const regions = config.mode === 'fixed'
        ? rb.getRegionCatalog().filter(region => !config.fixedRegions.includes(region.code)).map(region => region.code)
        : config.blockedRegions;
    await sock.sendMessage(chatId, {
        text: `Blocked regions (${mode})\n\n${labels(regions)}\n\n${config.mode === 'fixed' ? 'Every country not in the fixed allow-list is blocked.' : 'Only these regions are blocked.'}`
    }, { quoted: message });
}

async function showWhitelist(sock, chatId, message) {
    const numbers = rb.whitelistForGroup(chatId);
    await sock.sendMessage(chatId, {
        text: `Whitelisted numbers\n\n${numbers.length ? numbers.map(number => `+${number}`).join('\n') : 'none'}`
    }, { quoted: message });
}

async function enforceGroup(sock, groupId) {
    const config = rb.getGroupConfig(groupId);
    if (!config.blockedRegions.length && config.mode !== 'fixed') return { removed: 0, failed: 0 };
    const meta = await sock.groupMetadata(groupId);
    let removed = 0, failed = 0;
    for (const participant of meta.participants || []) {
        const number = participant.phoneNumber || participant.id;
        const decision = rb.evaluate(groupId, number);
        if (!decision.allowed) {
            try { await sock.groupParticipantsUpdate(groupId, [participant.id], 'remove'); removed++; }
            catch (_) { failed++; }
        }
    }
    return { removed, failed };
}

async function enforceJoinRequests(sock, groupId) {
    const config = rb.getGroupConfig(groupId);
    if (!config.blockedRegions.length && config.mode !== 'fixed') return { rejected: 0, failed: 0 };
    if (typeof sock.groupRequestParticipantsList !== 'function' || typeof sock.groupRequestParticipantsUpdate !== 'function') {
        return { rejected: 0, failed: 0 };
    }
    const requests = await sock.groupRequestParticipantsList(groupId);
    const blocked = [];
    for (const request of Array.isArray(requests) ? requests : []) {
        const jid = request.jid || request.id || request.phoneNumber;
        const decision = rb.evaluate(groupId, request.phoneNumber || jid);
        if (!decision.allowed && jid) blocked.push(jid);
    }
    let rejected = 0, failed = 0;
    if (blocked.length) {
        try {
            const result = await sock.groupRequestParticipantsUpdate(groupId, blocked, 'reject');
            rejected = Array.isArray(result) ? result.filter(item => !item?.error).length : blocked.length;
        } catch (_) { failed = blocked.length; }
    }
    return { rejected, failed };
}

async function enforceMember(sock, groupId, participantJid) {
    const config = rb.getGroupConfig(groupId);
    if (!config.blockedRegions.length && config.mode !== 'fixed') return false;
    const meta = await sock.groupMetadata(groupId);
    const participant = (meta.participants || []).find(item => item.id === participantJid || item.lid === participantJid || item.phoneNumber === participantJid);
    const number = participant?.phoneNumber || participant?.id || participantJid;
    const decision = rb.evaluate(groupId, number);
    if (decision.allowed) return false;
    await sock.groupParticipantsUpdate(groupId, [participant?.id || participantJid], 'remove');
    return true;
}

async function handleReply(sock, chatId, senderId, message) {
    const ref = quotedId(message);
    if (!ref) return false;
    const state = pending.get(ref);
    if (!state || state.senderId !== senderKey(senderId)) return false;
    if (Date.now() > state.expiry) { pending.delete(ref); return false; }
    pending.delete(ref);
    const raw = replyText(message);

    if (state.kind === 'regions') {
        const regions = parseRegions(raw);
        if (!regions.length) {
            await sock.sendMessage(chatId, { text: errorBox('Send valid country calling codes separated by commas, e.g. 234,233,44.') }, { quoted: message });
            return true;
        }
        const result = applyRegions(chatId, state.action, regions);
        let body = state.action === 'fixed'
            ? `Fixed/allowed regions: ${labels(result.fixed)}\nAll other regions are now blocked.`
            : state.action === 'block'
                ? `Added: ${labels(result.added)}\nAlready blocked: ${labels(result.existing)}`
                : `Unblocked: ${labels(result.removed)}\nNot currently blocked: ${labels(result.missing)}`;
        try { const enforcement = await enforceGroup(sock, chatId); body += `\n\nExisting members checked: ${enforcement.removed} removed.`; } catch (err) { body += `\n\nExisting-member check failed: ${err.message}`; }
        await sock.sendMessage(chatId, { text: successBox(`Regional Block Updated\n${body}`) }, { quoted: message });
        return true;
    }

    if (state.kind === 'number') {
        if (!/^\+?\d+$/.test(raw) || !rb.normalizeNumber(raw)) {
            await sock.sendMessage(chatId, { text: errorBox('Send the exact international phone number only, digits with an optional leading +.') }, { quoted: message });
            return true;
        }
        const number = rb.normalizeNumber(raw);
        const changed = state.action === 'add' ? rb.addWhitelist(chatId, number) : rb.deleteWhitelist(chatId, number);
        await sock.sendMessage(chatId, { text: successBox(state.action === 'add' ? (changed ? `Whitelisted: ${number}` : 'That number is already whitelisted.') : (changed ? `Removed from whitelist: ${number}` : 'That number was not whitelisted.')) }, { quoted: message });
        return true;
    }
    return false;
}

async function rblockCommand(sock, chatId, message, senderId) {
    if (!await requireAdmin(sock, chatId, senderId, message)) return;
    await showMenu(sock, chatId, message);
}

async function handleSelection(sock, chatId, message, senderId) {
    const nativeItems = nativeFlowSelection(message);
    const nativeRef = quotedId(message);
    if (nativeItems && nativeRef) {
        const state = pending.get(nativeRef);
        if (!state || state.kind !== 'regions' || state.senderId !== senderKey(senderId)) return false;
        if (Date.now() > state.expiry) { pending.delete(nativeRef); return true; }
        await deleteMessage(sock, chatId, { remoteJid: chatId, fromMe: true, id: nativeRef });
        pending.delete(nativeRef);
        const regions = [...new Set(nativeItems.map(rb.normalizeRegion).filter(Boolean))];
        if (!regions.length) {
            await sock.sendMessage(chatId, { text: errorBox('Select at least one valid country code.') }, { quoted: message });
            return true;
        }
        const result = applyRegions(chatId, state.action, regions);
        let body = state.action === 'fixed'
            ? `Fixed/allowed regions: ${labels(result.fixed)}\nAll other regions are now blocked.`
            : state.action === 'block'
                ? `Added: ${labels(result.added)}\nAlready blocked: ${labels(result.existing)}`
                : `Unblocked: ${labels(result.removed)}\nNot currently blocked: ${labels(result.missing)}`;
        try { const enforcement = await enforceGroup(sock, chatId); body += `\n\nExisting members checked: ${enforcement.removed} removed.`; } catch (err) { body += `\n\nExisting-member check failed: ${err.message}`; }
        await sock.sendMessage(chatId, { text: successBox(`Regional Block Updated\n${body}`) }, { quoted: message });
        return true;
    }
    const id = selectedId(message);
    if (!id.startsWith('rblock:')) return false;
    if (!await requireAdmin(sock, chatId, senderId, message)) return true;
    if (id === 'rblock:regions:cancel' || id === 'rblock:regions:done' || id.startsWith('rblock:region:')) {
        const ref = quotedId(message);
        const state = ref ? pending.get(ref) : null;
        if (!state || state.kind !== 'regions' || state.senderId !== senderKey(senderId)) return true;
        if (Date.now() > state.expiry) { pending.delete(ref); await sock.sendMessage(chatId, { text: errorBox('This country-selection menu has expired. Run .rblock again.') }, { quoted: message }); return true; }
        if (id === 'rblock:regions:cancel') {
            pending.delete(ref);
            await sock.sendMessage(chatId, { text: infoBox('Regional blocking', 'Country selection cancelled.') }, { quoted: message });
            return true;
        }
        if (id.startsWith('rblock:region:')) {
            const code = rb.normalizeRegion(id.slice('rblock:region:'.length));
            const selected = new Set(state.selected || []);
            if (selected.has(code)) selected.delete(code); else if (code) selected.add(code);
            pending.delete(ref);
            await deleteMessage(sock, chatId, { remoteJid: chatId, fromMe: true, id: ref });
            await showRegionSelector(sock, chatId, message, senderId, state.action, [...selected]);
            return true;
        }
        const regions = [...new Set((state.selected || []).map(rb.normalizeRegion).filter(Boolean))];
        pending.delete(ref);
        if (!regions.length) {
            await sock.sendMessage(chatId, { text: errorBox('Select at least one country before choosing Done.') }, { quoted: message });
            return true;
        }
        const result = applyRegions(chatId, state.action, regions);
        let body = state.action === 'fixed'
            ? `Fixed/allowed regions: ${labels(result.fixed)}\nAll other regions are now blocked.`
            : state.action === 'block'
                ? `Added: ${labels(result.added)}\nAlready blocked: ${labels(result.existing)}`
                : `Unblocked: ${labels(result.removed)}\nNot currently blocked: ${labels(result.missing)}`;
        try { const enforcement = await enforceGroup(sock, chatId); body += `\n\nExisting members checked: ${enforcement.removed} removed.`; } catch (err) { body += `\n\nExisting-member check failed: ${err.message}`; }
        await sock.sendMessage(chatId, { text: successBox(`Regional Block Updated\n${body}`) }, { quoted: message });
        return true;
    }
    const action = id.slice('rblock:'.length);
    const selectedMenuRef = quotedId(message);
    if (selectedMenuRef) await deleteMessage(sock, chatId, { remoteJid: chatId, fromMe: true, id: selectedMenuRef });
    if (['block', 'fixed', 'unblock'].includes(action)) {
        const current = rb.getGroupConfig(chatId);
        const existing = action === 'fixed' ? current.fixedRegions : current.blockedRegions;
        await showRegionSelector(sock, chatId, message, senderId, action, existing);
    }
    else if (action === 'blocked-list') await showBlockedList(sock, chatId, message);
    else if (action === 'whitelist-list') await showWhitelist(sock, chatId, message);
    else if (action === 'whitelist-add' || action === 'whitelist-del') {
        const sent = await sock.sendMessage(chatId, { text: infoBox('Whitelist', 'Reply with the exact international phone number only.') }, { quoted: message });
        pending.set(sent.key.id, { kind: 'number', action: action === 'whitelist-add' ? 'add' : 'del', senderId: senderKey(senderId), expiry: Date.now() + EXPIRY_MS });
    } else if (action === 'reset-whitelist') { rb.resetWhitelist(chatId); await sock.sendMessage(chatId, { text: successBox('Whitelist reset.') }, { quoted: message }); }
    else if (action === 'reset-all') { rb.resetAll(chatId); await sock.sendMessage(chatId, { text: successBox('Regional blocking and whitelist reset.') }, { quoted: message }); }
    return true;
}

module.exports = { rblockCommand, handleReply, handleSelection, enforceGroup, enforceMember, enforceJoinRequests };
