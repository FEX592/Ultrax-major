const fs = require('fs');

const BANNED_PATH = './data/banned.json';

// Self-heals like autoread.js/autotyping.js's initConfig() pattern: if the
// session's banned.json is missing (never seeded, or wiped mid-run), write
// an empty list instead of just logging and giving up. Without this, a
// single missing file broke banning checks permanently — every message
// re-threw the same ENOENT forever, since nothing ever recreated the file.
function ensureBannedFile() {
    if (!fs.existsSync(BANNED_PATH)) {
        fs.writeFileSync(BANNED_PATH, JSON.stringify([]));
    }
}

function isBanned(userId) {
    try {
        ensureBannedFile();
        const bannedUsers = JSON.parse(fs.readFileSync(BANNED_PATH, 'utf8'));
        return bannedUsers.includes(userId);
    } catch (error) {
        console.error('Error checking banned status:', error);
        return false;
    }
}

module.exports = { isBanned, ensureBannedFile };
