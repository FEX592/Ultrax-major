const fs = require('fs');
const path = require('path');

// Function to load user and group data from JSON file
function loadUserGroupData() {
    try {
        const dataPath = path.join(__dirname, '../data/userGroupData.json');
        if (!fs.existsSync(dataPath)) {
            // Create the file with default structure if it doesn't exist
            const defaultData = {
                antibadword: {},
                antilink: {},
                welcome: {},
                goodbye: {},
                guard: {},
                guardPending: {},
                chatbot: {},
                warnings: {},
                sudo: []
            };
            fs.writeFileSync(dataPath, JSON.stringify(defaultData, null, 2));
            return defaultData;
        }
        const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        return data;
    } catch (error) {
        console.error('Error loading user group data:', error);
        return {
            antibadword: {},
            antilink: {},
            welcome: {},
            goodbye: {},
            guard: {},
            guardPending: {},
            chatbot: {},
            warnings: {}
        };
    }
}

// Function to save user and group data to JSON file
function saveUserGroupData(data) {
    try {
        const dataPath = path.join(__dirname, '../data/userGroupData.json');
        // Ensure the directory exists
        const dir = path.dirname(dataPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error('Error saving user group data:', error);
        return false;
    }
}

// Add these functions to your SQL helper file
async function setAntilink(groupId, type, action) {
    try {
        const data = loadUserGroupData();
        if (!data.antilink) data.antilink = {};
        if (!data.antilink[groupId]) data.antilink[groupId] = {};

        data.antilink[groupId] = {
            enabled: type === 'on',
            action: action || 'delete' // Set default action to delete
        };

        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error setting antilink:', error);
        return false;
    }
}

async function getAntilink(groupId, type) {
    try {
        const data = loadUserGroupData();
        if (!data.antilink || !data.antilink[groupId]) return null;

        return type === 'on' ? data.antilink[groupId] : null;
    } catch (error) {
        console.error('Error getting antilink:', error);
        return null;
    }
}

async function removeAntilink(groupId, type) {
    try {
        const data = loadUserGroupData();
        if (data.antilink && data.antilink[groupId]) {
            delete data.antilink[groupId];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error removing antilink:', error);
        return false;
    }
}

// ── AntiGroupStatus functions ─────────────────────────────────────────────────
async function setAntigstatus(groupId, enabled, action) {
    try {
        const data = loadUserGroupData();
        if (!data.antigstatus) data.antigstatus = {};
        data.antigstatus[groupId] = { enabled, action: action || 'delete' };
        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error setting antigstatus:', error);
        return false;
    }
}

async function getAntigstatus(groupId) {
    try {
        const data = loadUserGroupData();
        if (!data.antigstatus || !data.antigstatus[groupId]) return null;
        return data.antigstatus[groupId];
    } catch (error) {
        console.error('Error getting antigstatus:', error);
        return null;
    }
}

async function removeAntigstatus(groupId) {
    try {
        const data = loadUserGroupData();
        if (data.antigstatus && data.antigstatus[groupId]) {
            delete data.antigstatus[groupId];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error removing antigstatus:', error);
        return false;
    }
}

// Add antitag functions
async function setAntitag(groupId, type, action) {
    try {
        const data = loadUserGroupData();
        if (!data.antitag) data.antitag = {};
        if (!data.antitag[groupId]) data.antitag[groupId] = {};

        data.antitag[groupId] = {
            enabled: type === 'on',
            action: action || 'delete' // Set default action to delete
        };

        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error setting antitag:', error);
        return false;
    }
}

async function getAntitag(groupId, type) {
    try {
        const data = loadUserGroupData();
        if (!data.antitag || !data.antitag[groupId]) return null;

        return type === 'on' ? data.antitag[groupId] : null;
    } catch (error) {
        console.error('Error getting antitag:', error);
        return null;
    }
}

async function removeAntitag(groupId, type) {
    try {
        const data = loadUserGroupData();
        if (data.antitag && data.antitag[groupId]) {
            delete data.antitag[groupId];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error removing antitag:', error);
        return false;
    }
}

// Add these functions for warning system
async function incrementWarningCount(groupId, userId) {
    try {
        const data = loadUserGroupData();
        if (!data.warnings) data.warnings = {};
        if (!data.warnings[groupId]) data.warnings[groupId] = {};
        if (!data.warnings[groupId][userId]) data.warnings[groupId][userId] = 0;

        data.warnings[groupId][userId]++;
        saveUserGroupData(data);
        return data.warnings[groupId][userId];
    } catch (error) {
        console.error('Error incrementing warning count:', error);
        return 0;
    }
}

async function resetWarningCount(groupId, userId) {
    try {
        const data = loadUserGroupData();
        if (data.warnings && data.warnings[groupId] && data.warnings[groupId][userId]) {
            data.warnings[groupId][userId] = 0;
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error resetting warning count:', error);
        return false;
    }
}

// Add sudo check function
async function isSudo(userId) {
    try {
        const data = loadUserGroupData();
        if (!data.sudo || !data.sudo.length) return false;
        // Normalize to bare number for comparison — handles @s.whatsapp.net vs @lid mismatch
        const clean = (j) => j.split(':')[0].split('@')[0];
        const userNum = clean(userId);
        return data.sudo.some(j => clean(j) === userNum);
    } catch (error) {
        console.error('Error checking sudo:', error);
        return false;
    }
}

// Manage sudo users
async function addSudo(userJid) {
    try {
        const data = loadUserGroupData();
        if (!data.sudo) data.sudo = [];
        const clean = (j) => j.split(':')[0].split('@')[0];
        const num   = clean(userJid);
        // Already exists (any JID format)
        if (data.sudo.some(j => clean(j) === num)) return 'exists';
        data.sudo.push(userJid);
        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error adding sudo:', error);
        return false;
    }
}

async function removeSudo(userJid) {
    try {
        const data = loadUserGroupData();
        if (!data.sudo) data.sudo = [];
        // Normalize both sides — handles @s.whatsapp.net vs @lid vs :xx suffix mismatches
        const clean = (j) => j.split(':')[0].split('@')[0];
        const num   = clean(userJid);
        const before = data.sudo.length;
        data.sudo = data.sudo.filter(j => clean(j) !== num);
        if (data.sudo.length !== before) saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error removing sudo:', error);
        return false;
    }
}

async function getSudoList() {
    try {
        const data = loadUserGroupData();
        return Array.isArray(data.sudo) ? data.sudo : [];
    } catch (error) {
        console.error('Error getting sudo list:', error);
        return [];
    }
}

// Add these functions
async function addWelcome(jid, enabled, message) {
    try {
        const data = loadUserGroupData();
        if (!data.welcome) data.welcome = {};

        data.welcome[jid] = {
            enabled: enabled,
            message: message || '╔═⚔️ welcome ⚔️═╗\n║ 🛡️ User: {user}\n║ 🏰 Kingdom: {group}\n╠═══════════════╣\n║ 📜 Message:\n║ {description}\n╚═══════════════╝',
            channelId: '120363408081488259@newsletter'
        };

        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error in addWelcome:', error);
        return false;
    }
}

async function delWelcome(jid) {
    try {
        const data = loadUserGroupData();
        if (data.welcome && data.welcome[jid]) {
            delete data.welcome[jid];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error in delWelcome:', error);
        return false;
    }
}

async function isWelcomeOn(jid) {
    try {
        const data = loadUserGroupData();
        return data.welcome && data.welcome[jid] && data.welcome[jid].enabled;
    } catch (error) {
        console.error('Error in isWelcomeOn:', error);
        return false;
    }
}

async function addGoodbye(jid, enabled, message) {
    try {
        const data = loadUserGroupData();
        if (!data.goodbye) data.goodbye = {};

        data.goodbye[jid] = {
            enabled: enabled,
            message: message || '╔═⚔️ goodbye ⚔️═╗\n║ 🛡️ User: {user}\n║ 🏰 Kingdom: {group}\n╠═══════════════╣\n║ ⚰️ We will never miss you!\n╚═══════════════╝',
            channelId: '120363408081488259@newsletter'
        };

        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error in addGoodbye:', error);
        return false;
    }
}

async function delGoodBye(jid) {
    try {
        const data = loadUserGroupData();
        if (data.goodbye && data.goodbye[jid]) {
            delete data.goodbye[jid];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error in delGoodBye:', error);
        return false;
    }
}

async function isGoodByeOn(jid) {
    try {
        const data = loadUserGroupData();
        return data.goodbye && data.goodbye[jid] && data.goodbye[jid].enabled;
    } catch (error) {
        console.error('Error in isGoodByeOn:', error);
        return false;
    }
}

async function getWelcome(jid) {
    try {
        const data = loadUserGroupData();
        return data.welcome && data.welcome[jid] ? data.welcome[jid].message : null;
    } catch (error) {
        console.error('Error in getWelcome:', error);
        return null;
    }
}

async function getGoodbye(jid) {
    try {
        const data = loadUserGroupData();
        return data.goodbye && data.goodbye[jid] ? data.goodbye[jid].message : null;
    } catch (error) {
        console.error('Error in getGoodbye:', error);
        return null;
    }
}

// ── Group guard settings and durable verification state ────────────────────
// Pending entries intentionally store absolute `expiresAt` timestamps rather
// than timer handles, so a normal restart can resume enforcement accurately.
const GUARD_MODES = new Set(['code', 'poll', 'random']);

function normalizeGuardMode(mode) {
    const normalized = String(mode || '').trim().toLowerCase();
    return GUARD_MODES.has(normalized) ? normalized : 'code';
}

async function setGuard(groupId, enabled) {
    try {
        const data = loadUserGroupData();
        if (!data.guard) data.guard = {};
        data.guard[groupId] = {
            ...(data.guard[groupId] || {}),
            enabled: Boolean(enabled),
            mode: normalizeGuardMode(data.guard[groupId]?.mode),
        };
        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error setting guard:', error);
        return false;
    }
}

async function isGuardOn(groupId) {
    try {
        const data = loadUserGroupData();
        return Boolean(data.guard?.[groupId]?.enabled);
    } catch (error) {
        console.error('Error checking guard:', error);
        return false;
    }
}

async function setGuardMode(groupId, mode) {
    try {
        const data = loadUserGroupData();
        if (!data.guard) data.guard = {};
        const normalized = normalizeGuardMode(mode);
        data.guard[groupId] = {
            ...(data.guard[groupId] || {}),
            enabled: Boolean(data.guard[groupId]?.enabled),
            mode: normalized,
        };
        saveUserGroupData(data);
        return normalized;
    } catch (error) {
        console.error('Error setting guard mode:', error);
        return null;
    }
}

async function getGuardMode(groupId) {
    try {
        const data = loadUserGroupData();
        return normalizeGuardMode(data.guard?.[groupId]?.mode);
    } catch (error) {
        console.error('Error reading guard mode:', error);
        return 'code';
    }
}

async function setGuardPending(groupId, memberKey, pending) {
    try {
        const data = loadUserGroupData();
        if (!data.guardPending) data.guardPending = {};
        if (!data.guardPending[groupId]) data.guardPending[groupId] = {};
        data.guardPending[groupId][memberKey] = pending;
        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error saving guard verification:', error);
        return false;
    }
}

async function getGuardPending(groupId) {
    try {
        const data = loadUserGroupData();
        return data.guardPending?.[groupId] || {};
    } catch (error) {
        console.error('Error loading guard verifications:', error);
        return {};
    }
}

async function getAllGuardPending() {
    try {
        const data = loadUserGroupData();
        return data.guardPending || {};
    } catch (error) {
        console.error('Error loading all guard verifications:', error);
        return {};
    }
}

async function deleteGuardPending(groupId, memberKey) {
    try {
        const data = loadUserGroupData();
        if (!data.guardPending?.[groupId]?.[memberKey]) return true;
        delete data.guardPending[groupId][memberKey];
        if (Object.keys(data.guardPending[groupId]).length === 0) {
            delete data.guardPending[groupId];
        }
        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error deleting guard verification:', error);
        return false;
    }
}

async function clearGuardPending(groupId) {
    try {
        const data = loadUserGroupData();
        if (data.guardPending?.[groupId]) {
            delete data.guardPending[groupId];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error clearing guard verifications:', error);
        return false;
    }
}

// ── v27 greeting — the ONLY editable part of welcome/goodbye ────────────
// The welcome/goodbye card layout is fixed (group name header, tagged user
// + greeting line, join/leave info, broken-line separator, member count,
// bot-name footer). The only part an admin can customize is the greeting
// itself — defaults: "WELCOME 🤗" / "GOODBYE 🫂".
async function setWelcomeGreeting(jid, greeting) {
    try {
        const data = loadUserGroupData();
        if (!data.welcome || !data.welcome[jid]) return false;
        data.welcome[jid].greeting = greeting || 'WELCOME 🤗';
        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error in setWelcomeGreeting:', error);
        return false;
    }
}

async function setGoodbyeGreeting(jid, greeting) {
    try {
        const data = loadUserGroupData();
        if (!data.goodbye || !data.goodbye[jid]) return false;
        data.goodbye[jid].greeting = greeting || 'GOODBYE 🫂';
        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error in setGoodbyeGreeting:', error);
        return false;
    }
}

async function getWelcomeGreeting(jid) {
    try {
        const data = loadUserGroupData();
        return (data.welcome && data.welcome[jid] && data.welcome[jid].greeting) || 'WELCOME 🤗';
    } catch (error) {
        console.error('Error in getWelcomeGreeting:', error);
        return 'WELCOME 🤗';
    }
}

async function getGoodbyeGreeting(jid) {
    try {
        const data = loadUserGroupData();
        return (data.goodbye && data.goodbye[jid] && data.goodbye[jid].greeting) || 'GOODBYE 🫂';
    } catch (error) {
        console.error('Error in getGoodbyeGreeting:', error);
        return 'GOODBYE 🫂';
    }
}

// Add these functions to your existing SQL helper file
async function setAntiBadword(groupId, type, action) {
    try {
        const data = loadUserGroupData();
        if (!data.antibadword) data.antibadword = {};
        if (!data.antibadword[groupId]) data.antibadword[groupId] = {};

        data.antibadword[groupId] = {
            enabled: type === 'on',
            action: action || 'delete'
        };

        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error setting antibadword:', error);
        return false;
    }
}

async function getAntiBadword(groupId, type) {
    try {
        const data = loadUserGroupData();
        //console.log('Loading antibadword config for group:', groupId);
        //console.log('Current data:', data.antibadword);

        if (!data.antibadword || !data.antibadword[groupId]) {
           /* console.log('No antibadword config found');
            */
            return null;
        }

        const config = data.antibadword[groupId];
       // console.log('Found config:', config);

        return type === 'on' ? config : null;
    } catch (error) {
        console.error('Error getting antibadword:', error);
        return null;
    }
}

async function removeAntiBadword(groupId, type) {
    try {
        const data = loadUserGroupData();
        if (data.antibadword && data.antibadword[groupId]) {
            delete data.antibadword[groupId];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error removing antibadword:', error);
        return false;
    }
}

async function setChatbot(groupId, enabled) {
    try {
        const data = loadUserGroupData();
        if (!data.chatbot) data.chatbot = {};

        data.chatbot[groupId] = {
            enabled: enabled
        };

        saveUserGroupData(data);
        return true;
    } catch (error) {
        console.error('Error setting chatbot:', error);
        return false;
    }
}

async function getChatbot(groupId) {
    try {
        const data = loadUserGroupData();
        return data.chatbot?.[groupId] || null;
    } catch (error) {
        console.error('Error getting chatbot:', error);
        return null;
    }
}

async function removeChatbot(groupId) {
    try {
        const data = loadUserGroupData();
        if (data.chatbot && data.chatbot[groupId]) {
            delete data.chatbot[groupId];
            saveUserGroupData(data);
        }
        return true;
    } catch (error) {
        console.error('Error removing chatbot:', error);
        return false;
    }
}

module.exports = {
    // ... existing exports
    setAntilink,
    getAntilink,
    removeAntilink,
    setAntigstatus,
    getAntigstatus,
    removeAntigstatus,
    setAntitag,
    getAntitag,
    removeAntitag,
    incrementWarningCount,
    resetWarningCount,
    isSudo,
    addSudo,
    removeSudo,
    getSudoList,
    addWelcome,
    delWelcome,
    isWelcomeOn,
    getWelcome,
    addGoodbye,
    delGoodBye,
    isGoodByeOn,
    getGoodbye,
    setGuard,
    isGuardOn,
    setGuardMode,
    getGuardMode,
    normalizeGuardMode,
    setGuardPending,
    getGuardPending,
    getAllGuardPending,
    deleteGuardPending,
    clearGuardPending,
    setWelcomeGreeting,
    setGoodbyeGreeting,
    getWelcomeGreeting,
    getGoodbyeGreeting,
    setAntiBadword,
    getAntiBadword,
    removeAntiBadword,
    setChatbot,
    getChatbot,
    removeChatbot,
};
