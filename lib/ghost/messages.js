/**
 * AntiGhost System — messages.js
 * Warning message templates with humor pools.
 * Messages are randomly selected per warning trigger.
 */

// ─────────────────────────────────────────────────────
// Helper
// ─────────────────────────────────────────────────────

function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

// ─────────────────────────────────────────────────────
// Owner messages — playful / sarcastic, never punishing
// ─────────────────────────────────────────────────────

const OWNER_TEMPLATES = [
    (days) => `👑 *Yo boss man*, you've been MIA for *${days} day${days > 1 ? 's' : ''}*... even the lurkers show up more 💀. Just saying.`,
    (days) => `😏 The throne's dusty. *${days} day${days > 1 ? 's' : ''}* without a royal appearance. Are you on sabbatical or just ignoring us? 🌴`,
    (days) => `🌚 *${days} day${days > 1 ? 's' : ''}* of silence from the boss. Legendary ghost behaviour. Salute 🫡`,
    (days) => `👻 Boss been gone *${days} day${days > 1 ? 's' : ''}*. Even the group's WiFi has more presence than you rn ngl.`,
];

// ─────────────────────────────────────────────────────
// Admin messages — light teasing, protected from removal
// ─────────────────────────────────────────────────────

const ADMIN_TEMPLATES = {
    warning1: [
        (days, jid) => `⚠️ @${jid} has been off-grid for *${days} day${days > 1 ? 's' : ''}*. Admin sleeping on the job 😴`,
        (days, jid) => `📢 @${jid} — *${days} day${days > 1 ? 's' : ''}* of inactivity detected. Your admin badge is judging you 🏅`,
    ],
    warning2: [
        (days, jid) => `😤 @${jid} *${days} days* of admin radio silence. The group doesn't run itself, y'know. Or does it? 🤔`,
        (days, jid) => `🔔 @${jid} Second notice — *${days} days* inactive. Even bots have more presence than you. Just saying 🤖`,
    ],
    final: [
        (days, jid) => `🚨 @${jid} *FINAL NOTICE* — *${days} days* inactive. You're safe (you're admin), but your reputation? 💀 That's another story.`,
        (days, jid) => `⚠️ @${jid} *${days} days* gone. Bro is literally protected by admin privileges and STILL ghosting. Respect 😶‍🌫️`,
    ],
};

// ─────────────────────────────────────────────────────
// Member messages — standard escalating warnings
// ─────────────────────────────────────────────────────

const MEMBER_TEMPLATES = {
    // Day 3 — Level 1 warning
    level1: [
        (days, jid) => `👻 @${jid} has been inactive for *${days} days*. You good? The group misses your chaotic energy. Say something! 😶`,
        (days, jid) => `📡 @${jid} — *${days} days* of silence. Hello?? Are you alive?? First warning 🙂`,
        (days, jid) => `⚠️ @${jid} ghosting alert — *${days} days* inactive. First warning. Wake up bestie 👀`,
    ],
    // Day 5 — Level 2 warning
    level2: [
        (days, jid) => `🔴 @${jid} — *${days} days* inactive. *Second warning.* Start talking or start packing 😐`,
        (days, jid) => `⚠️⚠️ @${jid} — *${days} days* of ghost mode. This is warning #2. The countdown is real. 🧨`,
        (days, jid) => `😑 @${jid} *${days} days* and counting. Bro is in full stealth mode. Second warning. Last friendly nudge. 👋`,
    ],
    // Day 6 — Final warning
    final: [
        (days, jid) => `🚨 @${jid} *FINAL WARNING.* ${days} days inactive. One more day and you're getting removed. No cap, no joke. 🪓`,
        (days, jid) => `💀 @${jid} — *${days} days*. This is your LAST warning. Tomorrow you get ghosted by the group. ✌️`,
        (days, jid) => `🛑 @${jid} *${days} days* inactive. Final warning. Make your peace. Speak up or get swept out. 🌊`,
    ],
};

// ─────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────

function getOwnerMessage(days) {
    return pick(OWNER_TEMPLATES)(days);
}

function getAdminMessage(level, days, userId) {
    const pool = ADMIN_TEMPLATES[level] || ADMIN_TEMPLATES.warning1;
    const jid  = userId.split(':')[0].split('@')[0];
    return pick(pool)(days, jid);
}

function getMemberMessage(level, days, userId) {
    const pool = MEMBER_TEMPLATES[level] || MEMBER_TEMPLATES.level1;
    const jid  = userId.split(':')[0].split('@')[0];
    return pick(pool)(days, jid);
}

module.exports = { getOwnerMessage, getAdminMessage, getMemberMessage };
