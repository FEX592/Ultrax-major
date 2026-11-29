const isAdmin = require('../lib/isAdmin');
const store = require('../lib/lightweight_store');

const { errorBox } = require('../lib/styleBox');
const groupMetadataCache = require('../lib/groupMetadataCache');
const { findParticipant, identityKeys } = require('../lib/groupMemberIdentity');

function identityKeySet(value, metadata) {
    const participant = metadata ? findParticipant(metadata, value) : null;
    return new Set([
        ...identityKeys(value),
        ...(participant ? identityKeys(participant) : []),
    ]);
}

function sameGroupMember(left, right, metadata) {
    const leftKeys = identityKeySet(left, metadata);
    const rightKeys = identityKeySet(right, metadata);
    return [...leftKeys].some(key => rightKeys.has(key));
}

async function deleteCommand(sock, chatId, message, senderId) {
    try {
        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);

        if (!isBotAdmin) {
            await sock.sendMessage(chatId, { text: 'i need to be an admin to delete messages. 🙃' }, { quoted: message });
            return;
        }

        if (!isSenderAdmin) {
            await sock.sendMessage(chatId, { text: 'only admins can use the .delete command.' }, { quoted: message });
            return;
        }

        // Determine target user and count
        const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const parts = text.trim().split(/\s+/);
        let countArg = null;

        // Check if a number is provided
        if (parts.length > 1) {
            const maybeNum = parseInt(parts[1], 10);
            if (!isNaN(maybeNum) && maybeNum > 0) {
                countArg = Math.min(maybeNum, 50);
            }
        }

        // Check if user is replying to a message (works for text AND sticker replies)
        const ctxInfo = (message.message?.extendedTextMessage?.contextInfo
            || message.message?.stickerMessage?.contextInfo
            || {});
        const repliedParticipant = ctxInfo.participant || null;
        const mentioned = Array.isArray(ctxInfo.mentionedJid) && ctxInfo.mentionedJid.length > 0 ? ctxInfo.mentionedJid[0] : null;

        // If no number provided but replying to a message, default to 1
        if (countArg === null && repliedParticipant) {
            countArg = 1;
        }
        // If no number provided and not replying/mentioning, show usage message
        else if (countArg === null && !repliedParticipant && !mentioned) {
            await sock.sendMessage(chatId, {
                text: errorBox('Please specify the number of messages to delete.\n\nUsage:\n• `.del 5` - Delete last 5 messages from group\n• `.del 3 @user` - Delete last 3 messages from @user\n• `.del 2` (reply to message) - Delete last 2 messages from replied user')
            }, { quoted: message });
            return;
        }
        // If no number provided but mentioning a user, default to 1
        else if (countArg === null && mentioned) {
            countArg = 1;
        }


        // Determine target user: replied > mentioned; if neither, delete last N messages from group
        let targetUser = null;
        let repliedMsgId = null;
        let deleteGroupMessages = false;

        if (repliedParticipant && ctxInfo.stanzaId) {
            targetUser = repliedParticipant;
            repliedMsgId = ctxInfo.stanzaId;
        } else if (mentioned) {
            targetUser = mentioned;
        } else {
            // No user mentioned or replied to - delete last N messages from group
            deleteGroupMessages = true;
        }

        // Gather last N messages from targetUser in this chat
        const chatMessages = Array.isArray(store.messages[chatId]) ? store.messages[chatId] : [];
        // isAdmin has already populated this short-lived cache for this command.
        // Use its participant aliases so a phone mention can match a stored LID
        // message key (and vice versa) instead of incorrectly reporting no data.
        const groupMetadata = groupMetadataCache.get(chatId);
        // Newest last; we traverse from end backwards
        const toDelete = [];
        const seenIds = new Set();

        if (deleteGroupMessages) {
            // Delete last N messages from group (any user)
            for (let i = chatMessages.length - 1; i >= 0 && toDelete.length < countArg; i--) {
                const m = chatMessages[i];
                if (!seenIds.has(m.key.id)) {
                    // Skip protocol/system messages and the current command message.
                    if (!m.message?.protocolMessage &&
                        m.key.id !== message.key.id) {
                        toDelete.push(m);
                        seenIds.add(m.key.id);
                    }
                }
            }
        } else {
            const botIdentity = {
                participantJid: sock.user?.id || sock.user?.jid || '',
                aliases: [sock.user?.id, sock.user?.jid, sock.user?.lid].filter(Boolean),
            };
            const targetIsBot = Boolean(targetUser && sameGroupMember(targetUser, botIdentity, groupMetadata));
            // Original logic for specific user
            // If replying, prioritize deleting the exact replied message first (counts toward N)
            if (repliedMsgId) {
                const repliedInStore = chatMessages.find(m => m.key.id === repliedMsgId
                    && sameGroupMember(m.key.participant || m.key.remoteJid, targetUser, groupMetadata));
                if (repliedInStore) {
                    toDelete.push(repliedInStore);
                    seenIds.add(repliedInStore.key.id);
                } else {
                    // If not found in store, still attempt delete directly
                    try {
                        await sock.sendMessage(chatId, {
                            delete: {
                                remoteJid: chatId,
                                fromMe: targetIsBot,
                                id: repliedMsgId,
                                participant: repliedParticipant
                            }
                        });
                        // Count this as one deleted and reduce required count
                        countArg = Math.max(0, countArg - 1);
                    } catch {}
                }
            }
            for (let i = chatMessages.length - 1; i >= 0 && toDelete.length < countArg; i--) {
                const m = chatMessages[i];
                const participant = m.key.participant || m.key.remoteJid;
                if (sameGroupMember(participant, targetUser, groupMetadata) && !seenIds.has(m.key.id)) {
                    // skip protocol/system messages
                    if (!m.message?.protocolMessage) {
                        toDelete.push(m);
                        seenIds.add(m.key.id);
                    }
                }
            }
        }

        if (toDelete.length === 0) {
            // A specific target may have no message retained in the lightweight
            // store. This is not actionable for the administrator, so stay
            // silent rather than cluttering the group with a false-error notice.
            if (deleteGroupMessages) {
                await sock.sendMessage(chatId, {
                    text: errorBox('No recent messages found in the group to delete.'),
                }, { quoted: message });
            }
            return;
        }

        // Delete sequentially with small delay
        for (const m of toDelete) {
            try {
                const msgParticipant = deleteGroupMessages
                    ? (m.key.participant || m.key.remoteJid)
                    : (m.key.participant || targetUser);
                await sock.sendMessage(chatId, {
                    delete: {
                        remoteJid: chatId,
                        fromMe: Boolean(m.key.fromMe),
                        id: m.key.id,
                        participant: msgParticipant
                    }
                });
                await new Promise(r => setTimeout(r, 300));
            } catch (e) {
                // continue
            }
        }


    } catch (err) {
        // Silently handle errors as requested — deletion often succeeds
        // even if the API throws a non-critical error.
        const msg = String(err?.message || err || '').toLowerCase();

        // Exception: if the error is clearly because the bot is no longer an admin
        if (msg.includes('not-allowed') || msg.includes('not participant') || msg.includes('403')) {
            await sock.sendMessage(chatId, { text: 'i need to be an admin to delete messages. 🙃' }, { quoted: message });
            return;
        }

        const knownSoftFailures = ['item not found', 'remote 401', 'remote 404', 'not allowed'];
        const isSoft = knownSoftFailures.some(k => msg.includes(k));
        if (!isSoft) {
            console.error('[del] unexpected error:', err?.message || err);
        }
    }
}

module.exports = deleteCommand;
