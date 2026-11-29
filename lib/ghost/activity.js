/**
 * AntiGhost System — activity.js
 * Handles all data persistence and activity tracking.
 * Called on every group message to record user presence.
 */

const fs   = require('fs');
const path = require('path');

const DATA_FILE = path.join(process.cwd(), 'data', 'ghostData.json');

// ─────────────────────────────────────────────────────
// Raw I/O
// ─────────────────────────────────────────────────────

function loadData() {
    if (!fs.existsSync(DATA_FILE)) return {};
    try {
        return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch {
        return {};
    }
}

function saveData(data) {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// ─────────────────────────────────────────────────────
// Default structures
// ─────────────────────────────────────────────────────

function defaultGroup() {
    return { enabled: false, users: {} };
}

function defaultUser(userId) {
    return {
        id:          userId,
        isAdmin:     false,
        isOwner:     false,
        lastActive:  0,
        daysInactive: 0,
        warnings:    0,
        pardonUntil: null,
        joinedAt:    Date.now(),
        lastWarned:  0,
    };
}

// ─────────────────────────────────────────────────────
// Group helpers
// ─────────────────────────────────────────────────────

function getGroupData(groupId) {
    const data = loadData();
    return data[groupId] || defaultGroup();
}

function isEnabled(groupId) {
    const data = loadData();
    return data[groupId]?.enabled === true;
}

function setEnabled(groupId, state) {
    const data = loadData();
    if (!data[groupId]) data[groupId] = defaultGroup();
    data[groupId].enabled = state;
    saveData(data);
}

// ─────────────────────────────────────────────────────
// User helpers
// ─────────────────────────────────────────────────────

function ensureUser(data, groupId, userId) {
    if (!data[groupId]) data[groupId] = defaultGroup();
    if (!data[groupId].users[userId]) {
        data[groupId].users[userId] = defaultUser(userId);
    }
}

function getUserData(groupId, userId) {
    const data = loadData();
    ensureUser(data, groupId, userId);
    return data[groupId].users[userId];
}

function updateUser(groupId, userId, fields) {
    const data = loadData();
    ensureUser(data, groupId, userId);
    Object.assign(data[groupId].users[userId], fields);
    saveData(data);
}

// ─────────────────────────────────────────────────────
// Activity recording  ← called on every group message
// ─────────────────────────────────────────────────────

function recordActivity(groupId, userId) {
    // Only track groups that have anti-ghost enabled
    if (!isEnabled(groupId)) return;

    const data = loadData();
    ensureUser(data, groupId, userId);

    const user = data[groupId].users[userId];
    user.lastActive   = Date.now();
    user.daysInactive = 0;
    user.warnings     = 0;          // reset warning counter on activity

    saveData(data);
}

// ─────────────────────────────────────────────────────
// Register a new member (called on group join events)
// ─────────────────────────────────────────────────────

function registerMember(groupId, userId) {
    const data = loadData();
    if (!data[groupId]) data[groupId] = defaultGroup();
    // Don't overwrite if they already exist
    if (!data[groupId].users[userId]) {
        data[groupId].users[userId] = defaultUser(userId);
        saveData(data);
    }
}

// ─────────────────────────────────────────────────────
// Remove a member from tracking (called on leave events)
// ─────────────────────────────────────────────────────

function removeMember(groupId, userId) {
    const data = loadData();
    if (data[groupId]?.users?.[userId]) {
        delete data[groupId].users[userId];
        saveData(data);
    }
}

// ─────────────────────────────────────────────────────
// Bulk read (used by scheduler)
// ─────────────────────────────────────────────────────

function getAllGroups() {
    return loadData();
}

// ─────────────────────────────────────────────────────

module.exports = {
    loadData,
    saveData,
    defaultUser,
    getGroupData,
    getUserData,
    updateUser,
    isEnabled,
    setEnabled,
    recordActivity,
    registerMember,
    removeMember,
    getAllGroups,
};
