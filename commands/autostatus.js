const fs = require('fs');
const path = require('path');
const { resolveOwnerAccess } = require('../lib/isOwner');
const { canReadStatus, trackStatusRead } = require('../lib/antiBan');

const { errorBox, successBox } = require('../lib/styleBox');
const channelInfo = {
    contextInfo: {
    }
};

// Path to store auto status configuration
const configPath = path.join(__dirname, '../data/autoStatus.json');

// Delay helper
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Random emojis for reactions
const reactionEmojis = [
    '🌚','🌹','🌿','🌻','🔥','🙏🏼','❤️','💝','🙂',
    '🍒','💞','👣','✨','🐊','🐎','🖤','🤍','💛','💯','🧡','🔥','🧚🏼‍♂️'
];

// Initialize config file if it doesn't exist
if (!fs.existsSync(configPath)) {
    fs.writeFileSync(
        configPath,
        JSON.stringify({
            enabled: false,
            reactOn: false
        })
    );
}

async function autoStatusCommand(sock, chatId, msg, args) {
    try {
        const senderId = msg.key.participant || msg.key.remoteJid;
        const ownerAccess = await resolveOwnerAccess(msg, sock, chatId, senderId);
        const isOwner = ownerAccess.isOwnerOrSudo;

        if (!isOwner) {
            await sock.sendMessage(chatId, {
                text: errorBox('this command can only be used by the owner! go to your chat'),
                ...channelInfo
            });
            return;
        }

        let config = JSON.parse(fs.readFileSync(configPath));

        if (!args || args.length === 0) {
            await sock.sendMessage(chatId, {
                text:
                    `🔄 *Auto Status Settings*\n\n` +
                    `📱 Auto Status View: ${config.enabled ? 'enabled' : 'disabled'}\n` +
                    `💫 Status Reactions: ${config.reactOn ? 'enabled' : 'disabled'}`,
                ...channelInfo
            });
            return;
        }

        const command = args[0].toLowerCase();

        if (command === 'on') {
            config.enabled = true;
            fs.writeFileSync(configPath, JSON.stringify(config));
            await sock.sendMessage(chatId, {
                text: successBox('Auto status view enabled.'),
                ...channelInfo
            });

        } else if (command === 'off') {
            config.enabled = false;
            fs.writeFileSync(configPath, JSON.stringify(config));
            await sock.sendMessage(chatId, {
                text: errorBox('Auto status view disabled.'),
                ...channelInfo
            });

        } else if (command === 'react') {
            if (!args[1]) return;

            config.reactOn = args[1].toLowerCase() === 'on';
            fs.writeFileSync(configPath, JSON.stringify(config));

            await sock.sendMessage(chatId, {
                text: `💫 Status reactions ${config.reactOn ? 'enabled' : 'disabled'}.`,
                ...channelInfo
            });
        }

    } catch (error) {
        console.error('Error in autostatus command:', error);
    }
}

// Check if auto status view is enabled
function isAutoStatusEnabled() {
    try {
        return JSON.parse(fs.readFileSync(configPath)).enabled;
    } catch {
        return false;
    }
}

// Check if reactions are enabled
function isStatusReactionEnabled() {
    try {
        return JSON.parse(fs.readFileSync(configPath)).reactOn;
    } catch {
        return false;
    }
}

// React to status with RANDOM DELAY + RANDOM EMOJI
async function reactToStatus(sock, statusKey) {
    try {
        if (!isStatusReactionEnabled()) return;

        // ⏱️ random delay between 5–20 minutes
        const min = 5 * 60 * 1000;
        const max = 20 * 60 * 1000;
        const randomDelay = Math.floor(Math.random() * (max - min + 1)) + min;

        await delay(randomDelay);

        // 😀 random emoji
        const emoji =
            reactionEmojis[Math.floor(Math.random() * reactionEmojis.length)];

        await sock.relayMessage(
            'status@broadcast',
            {
                reactionMessage: {
                    key: {
                        remoteJid: 'status@broadcast',
                        id: statusKey.id,
                        participant: statusKey.participant || statusKey.remoteJid,
                        fromMe: false
                    },
                    text: `${emoji}`
                }
            },
            {
                messageId: statusKey.id,
                statusJidList: [
                    statusKey.remoteJid,
                    statusKey.participant || statusKey.remoteJid
                ]
            }
        );

    } catch (error) {
        console.error('❌ Error reacting to status:', error.message);
    }
}

// Handle status updates
async function handleStatusUpdate(sock, status) {
    try {
        if (!isAutoStatusEnabled()) return;

        await delay(1000);

        if (status.messages?.length) {
            const msg = status.messages[0];
            if (msg.key?.remoteJid === 'status@broadcast' && canReadStatus()) {
                trackStatusRead();
                await sock.readMessages([msg.key]);
                await reactToStatus(sock, msg.key);
            }
        }

        if (status.key?.remoteJid === 'status@broadcast' && canReadStatus()) {
            trackStatusRead();
            await sock.readMessages([status.key]);
            await reactToStatus(sock, status.key);
        }

    } catch (error) {
        console.error('❌ Auto status error:', error.message);
    }
}

module.exports = {
    autoStatusCommand,
    handleStatusUpdate
};
