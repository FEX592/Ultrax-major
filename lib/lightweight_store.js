const fs = require('fs')
const STORE_FILE = './baileys_store.json'

// Config: keep last N messages per chat (configurable). v22: 20 was too
// shallow — .delete needs real history to find target messages, and prunes
// (2h/6h) could already have wiped it. 100 msgs × 512 chats is still light.
let MAX_MESSAGES = 100

// Try to read config from settings
try {
    const settings = require('../settings.js')
    if (settings.maxStoreMessages && typeof settings.maxStoreMessages === 'number') {
        MAX_MESSAGES = settings.maxStoreMessages
    }
} catch (e) {
    // Use default if settings not available
}

const store = {
    messages: {},
    contacts: {},
    chats: {},

    readFromFile(filePath = STORE_FILE) {
        try {
            if (fs.existsSync(filePath)) {
                const raw = fs.readFileSync(filePath, 'utf-8')
                // Validate JSON before loading — corrupted file causes session errors
                let data
                try {
                    data = JSON.parse(raw)
                } catch (parseErr) {
                    console.warn('[STORE] ⚠️ Corrupted store file — wiping and starting fresh:', parseErr.message)
                    fs.unlinkSync(filePath)
                    return
                }
                // Sanity check structure
                if (typeof data !== 'object' || data === null) {
                    console.warn('[STORE] ⚠️ Invalid store structure — wiping')
                    fs.unlinkSync(filePath)
                    return
                }
                this.contacts = data.contacts || {}
                this.chats = data.chats || {}
                this.messages = data.messages || {}
                this.cleanupData()
                console.log('[STORE] ✅ Store loaded successfully')
            }
        } catch (e) {
            console.warn('[STORE] Failed to read store file:', e.message)
        }
    },

    // Store persistence — debounced async writes.
    //
    // The caller in index.js schedules this on a 10s timer (setInterval).
    // Writing every 10s regardless of activity means a quiet bot still pays
    // for full-store JSON.stringify + disk I/O ten times a minute, and every
    // tick of that work competes with the Baileys keepalive ping/pong on the
    // same event loop — contributing to both sluggishness and stale-socket
    // disconnects at scale.
    //
    // Now: writes only happen when something actually changed (_dirty), are
    // async, and the timer-based flushes are additionally throttled to at
    // most one write every 30s so bursty traffic (a group spamming the bot)
    // can't hammer the disk with repeated full-store rewrites.
    _dirty: false,
    _writing: false,
    _lastWriteAt: 0,

    async writeToFile(filePath = STORE_FILE) {
        if (!this._dirty || this._writing) return;
        // Throttle: at most one real write every 30 seconds. If we wrote
        // recently, just mark _dirty and let the next timer flush catch it —
        // in-memory state is the source of truth; the file is only crash
        // recovery.
        const now = Date.now();
        if (now - this._lastWriteAt < 30000) return;
        try {
            const hasData = Object.keys(this.contacts).length > 0 ||
                            Object.keys(this.chats).length > 0 ||
                            Object.keys(this.messages).length > 0;
            if (!hasData) return;

            this._writing = true;
            const data = JSON.stringify({
                contacts: this.contacts,
                chats: this.chats,
                messages: this.messages
            })
            await fs.promises.writeFile(filePath, data)
            this._dirty = false;
            this._lastWriteAt = Date.now();
        } catch (e) {
            console.warn('Failed to write store file:', e.message)
        } finally {
            this._writing = false;
        }
    },

    cleanupData() {
        // Convert old format messages to new format if needed
        if (this.messages) {
            Object.keys(this.messages).forEach(jid => {
                if (typeof this.messages[jid] === 'object' && !Array.isArray(this.messages[jid])) {
                    // Old format - convert to new format
                    const messages = Object.values(this.messages[jid])
                    this.messages[jid] = messages.slice(-MAX_MESSAGES)
                }
            })
        }
    },

    rememberMessage(msg) {
        if (!msg?.key?.remoteJid) return false
        const jid = msg.key.remoteJid
        this.messages[jid] = this.messages[jid] || []
        const existingIndex = this.messages[jid].findIndex(item => item?.key?.id && item.key.id === msg.key.id)
        if (existingIndex >= 0) this.messages[jid][existingIndex] = msg
        else this.messages[jid].push(msg)
        if (this.messages[jid].length > MAX_MESSAGES) this.messages[jid] = this.messages[jid].slice(-MAX_MESSAGES)
        this._dirty = true
        return true
    },

    bind(ev) {
        ev.on('messages.upsert', ({ messages }) => {
            messages.forEach(async msg => {
                if (!msg.key?.remoteJid) return
                this.rememberMessage(msg)

                // ── View-once interceptor ────────────────────────────────────
                // Download and cache media immediately while the URL is fresh.
                // WhatsApp URLs expire after viewing or session restart, so we
                // must save the raw buffer to disk now — .vv reads from disk.
                try {
                    const m = msg.message
                    if (!m) return

                    const vOnceMsg = m.viewOnceMessage?.message
                                  || m.viewOnceMessageV2?.message
                                  || m.viewOnceMessageV2Extension?.message

                    if (!vOnceMsg) return // not a view-once, skip

                    let mediaProto, mediaType, ext
                    if (vOnceMsg.imageMessage) {
                        mediaProto = vOnceMsg.imageMessage
                        mediaType  = 'image'
                        ext        = 'jpg'
                    } else if (vOnceMsg.videoMessage) {
                        mediaProto = vOnceMsg.videoMessage
                        mediaType  = 'video'
                        ext        = 'mp4'
                    } else if (vOnceMsg.audioMessage) {
                        mediaProto = vOnceMsg.audioMessage
                        mediaType  = 'audio'
                        ext        = 'ogg'
                    } else {
                        return // unsupported type
                    }

                    const { downloadContentFromMessage } = require('./baileys')
                    const stream = await downloadContentFromMessage(mediaProto, mediaType)
                    const chunks = []
                    for await (const chunk of stream) chunks.push(chunk)
                    const buffer = Buffer.concat(chunks)

                    if (!buffer || buffer.length === 0) return

                    const dir = './data/viewonce'
                    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

                    const stanzaId = msg.key.id
                    const filePath = `${dir}/${stanzaId}.${ext}`
                    fs.writeFileSync(filePath, buffer)
                    console.log(`[VIEWONCE] 💾 Cached ${mediaType} → ${filePath}`)
                } catch (e) {
                    // Silent — don't crash the store on a failed intercept
                    console.log('[VIEWONCE] Intercept failed:', e.message)
                }
                // ─────────────────────────────────────────────────────────────
            })
        })

        // Persist encrypted poll updates beside their original poll message so
        // Guard can evaluate a pending member after reconnect or restart.
        ev.on('messages.update', (updates) => {
            for (const entry of updates || []) {
                const jid = entry?.key?.remoteJid
                const id = entry?.key?.id
                const pollUpdates = entry?.update?.pollUpdates
                if (!jid || !id || !Array.isArray(pollUpdates) || !pollUpdates.length) continue
                const message = this.messages[jid]?.find(item => item?.key?.id === id)
                if (!message) continue
                message.pollUpdates = [...(message.pollUpdates || []), ...pollUpdates]
                this._dirty = true
            }
        })

        // contacts.upsert fires the initial full contact sync at connection
        // — this is where a REAL saved-phonebook name (contact.name) shows
        // up. It was never being listened to at all before, so nothing in
        // this store could ever reliably distinguish "I have this number
        // saved" from "this stranger just messaged me and WhatsApp gave me
        // their self-set display name." Both get merged into `.name` below
        // for backward-compatible display purposes (existing code reads
        // store.contacts[id].name expecting SOMETHING to show), but
        // `.savedName` is only ever set from a real synced contact, so
        // pmblocker (or anything else that needs to know "is this actually
        // a saved contact") can check that field specifically instead.
        ev.on('contacts.upsert', (contacts) => {
            contacts.forEach(contact => {
                if (!contact.id) return
                const existing = this.contacts[contact.id] || { id: contact.id }
                this.contacts[contact.id] = {
                    ...existing,
                    id: contact.id,
                    notify: contact.notify || existing.notify || '',
                    savedName: contact.name || existing.savedName || '',
                    name: contact.notify || contact.name || existing.name || ''
                }
            })
            this._dirty = true
        })

        ev.on('contacts.update', (contacts) => {
            contacts.forEach(contact => {
                if (contact.id) {
                    const existing = this.contacts[contact.id] || { id: contact.id }
                    this.contacts[contact.id] = {
                        ...existing,
                        id: contact.id,
                        notify: contact.notify || existing.notify || '',
                        // contacts.update is an incremental delta (presence/
                        // pushname changes etc.) — it doesn't carry a real
                        // saved-contact name most of the time, so don't let
                        // an absent contact.name here wipe out a savedName
                        // that contacts.upsert already established.
                        savedName: contact.name || existing.savedName || '',
                        name: contact.notify || contact.name || existing.name || ''
                    }
                }
            })
            this._dirty = true
        })

        ev.on('chats.set', (chats) => {
            this.chats = {}
            chats.forEach(chat => {
                this.chats[chat.id] = { id: chat.id, subject: chat.subject || '' }
            })
            this._dirty = true
        })
    },

    async loadMessage(jid, id) {
        return this.messages[jid]?.find(m => m.key.id === id) || null;
    },

    // ── Prune aged messages (long-run memory safety) ────────────────────────
    // Even with MAX_MESSAGES per chat, a bot serving thousands of users can
    // keep every stored message in memory forever — that's the main driver of
    // the slow-memory-creep that eventually makes the bot "go silent" on a
    // memory-limited Pterodactyl container. Call periodically (see
    // index.js memory monitor): drop messages older than `maxAgeMs` across
    // every chat, and cap the number of chats we hold message history for
    // (least-recently-used trimming) so unbounded growth is impossible.
    pruneOldMessages(maxAgeMs = 6 * 3600 * 1000, maxChats = 512) {
        const cutoff = Date.now() - maxAgeMs;
        const chats = Object.keys(this.messages);
        let pruned = 0;
        for (const jid of chats) {
            const arr = this.messages[jid];
            if (!Array.isArray(arr)) continue;
            const kept = arr.filter(m => {
                const t = m?.messageTimestamp;
                return t && t * 1000 > cutoff;
            });
            if (kept.length < arr.length) {
                this.messages[jid] = kept.slice(-MAX_MESSAGES);
                pruned += arr.length - kept.length;
                this._dirty = true;
            }
        }
        // Drop message history for chats we haven't seen in an hour+
        // (they're still remembered in .chats/.contacts if needed).
        const hourAgo = Date.now() - 3600 * 1000;
        const staleChats = chats.filter(jid => {
            const arr = this.messages[jid];
            const last = Array.isArray(arr) ? arr[arr.length - 1]?.messageTimestamp : 0;
            return last && last * 1000 < hourAgo;
        });
        if (chats.length > maxChats) {
            // Keep the maxChats most recently-active chats
            const sorted = chats.sort((a, b) => {
                const la = (this.messages[a]?.slice(-1)[0]?.messageTimestamp || 0);
                const lb = (this.messages[b]?.slice(-1)[0]?.messageTimestamp || 0);
                return lb - la;
            });
            for (const jid of sorted.slice(maxChats)) staleChats.push(jid);
        }
        for (const jid of staleChats) {
            if (this.messages[jid]) {
                delete this.messages[jid];
                this._dirty = true;
            }
        }
        return { pruned, droppedChats: staleChats.length };
    },


    // Get store statistics
    getStats() {
        let totalMessages = 0
        let totalContacts = Object.keys(this.contacts).length
        let totalChats = Object.keys(this.chats).length

        Object.values(this.messages).forEach(chatMessages => {
            if (Array.isArray(chatMessages)) {
                totalMessages += chatMessages.length
            }
        })

        return {
            messages: totalMessages,
            contacts: totalContacts,
            chats: totalChats,
            maxMessagesPerChat: MAX_MESSAGES
        }
    }
}

module.exports = store
