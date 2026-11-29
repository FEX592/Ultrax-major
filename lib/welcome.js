const { addWelcome, delWelcome, isWelcomeOn, addGoodbye, delGoodBye, isGoodByeOn,
        setWelcomeGreeting, setGoodbyeGreeting,
        getWelcomeGreeting, getGoodbyeGreeting,
        setGuard, setGuardMode, getGuardMode, clearGuardPending } = require('../lib/index');
const { successBox, errorBox, infoBox, usageBox } = require('./styleBox');
const { identityKeys, phoneDigits } = require('./groupMemberIdentity');
const { startGuardTest } = require('../commands/welcome');
const { hasRealPending } = require('./groupGuard');

// ── v27: the welcome/goodbye DESIGN is fixed (profile picture + bordered
// caption: group name header, tagged greeting, join info, broken-line
// separator, member count, bot name footer). The only part an admin can
// customize is the GREETING itself — "WELCOME 🤗" / "GOODBYE 🫂" by default.
// .welcome setgreet / .goodbye setgreet (or .greet) change it; .greet with
// no text shows the current one.

async function handleWelcome(sock, chatId, message, match) {
    if (!match) {
        return sock.sendMessage(chatId, {
            text: `📥 *Welcome Message Setup*\n\n✅ *.welcome on* — Enable welcome messages\n🛠️ *.welcome setgreet <text>* — Change the greeting (the only editable part)\n👀 *.welcome greet* — Show current greeting\n🚫 *.welcome off* — Disable welcome messages`,
            quoted: message
        });
    }

    const [command, ...args] = match.split(' ');
    const lowerCommand = command.toLowerCase();
    const customMessage = args.join(' ');

    if (lowerCommand === 'on') {
        if (await isWelcomeOn(chatId)) {
            return sock.sendMessage(chatId, { text: '⚠️ welcome messages are *already enabled*.', quoted: message });
        }
        await addWelcome(chatId, true, 'Welcome {user} to {group}! 🎉');
        return sock.sendMessage(chatId, { text: '✅ welcome messages *enabled*.', quoted: message });
    }

    if (lowerCommand === 'off') {
        if (!(await isWelcomeOn(chatId))) {
            return sock.sendMessage(chatId, { text: '⚠️ welcome messages are *already disabled*.', quoted: message });
        }
        await delWelcome(chatId);
        return sock.sendMessage(chatId, { text: '✅ welcome messages *disabled* for this group.', quoted: message });
    }

    if (lowerCommand === 'setgreet' || lowerCommand === 'greet') {
        if (lowerCommand === 'greet' && !customMessage) {
            // Show mode
            const current = await getWelcomeGreeting(chatId);
            return sock.sendMessage(chatId, { text: `👀 current welcome greeting: *${current}*`, quoted: message });
        }
        if (!customMessage) {
            return sock.sendMessage(chatId, { text: '⚠️ provide the greeting text. Example: *.welcome setgreet WELCOME ✨*', quoted: message });
        }
        if (!(await setWelcomeGreeting(chatId, customMessage))) {
            return sock.sendMessage(chatId, { text: '⚠️ enable welcome messages first (*.welcome on*) then set the greeting.', quoted: message });
        }
        return sock.sendMessage(chatId, { text: `✅ welcome greeting set to: *${customMessage}*`, quoted: message });
    }

    // If no valid command is provided
    return sock.sendMessage(chatId, {
        text: `❌ invalid command. Use:\n*.welcome on* - Enable\n*.welcome setgreet [text]* - Change the greeting\n*.welcome greet* - Show current greeting\n*.welcome off* - Disable`,
        quoted: message
    });
}

async function handleGoodbye(sock, chatId, message, match) {
    const lower = match?.toLowerCase();

    if (!match) {
        return sock.sendMessage(chatId, {
            text: `📤 *Goodbye Message Setup*\n\n✅ *.goodbye on* — Enable goodbye messages\n🛠️ *.goodbye setgreet <text>* — Change the greeting (the only editable part)\n👀 *.goodbye greet* — Show current greeting\n🚫 *.goodbye off* — Disable goodbye messages`,
            quoted: message
        });
    }

    const [command, ...args] = match.split(' ');
    const lowerCommand = command.toLowerCase();
    const customMessage = args.join(' ');

    if (lowerCommand === 'on') {
        if (await isGoodByeOn(chatId)) {
            return sock.sendMessage(chatId, { text: '⚠️ goodbye messages are *already enabled*.', quoted: message });
        }
        await addGoodbye(chatId, true, 'Goodbye {user} 👋');
        return sock.sendMessage(chatId, { text: '✅ goodbye messages *enabled*.', quoted: message });
    }

    if (lowerCommand === 'off') {
        if (!(await isGoodByeOn(chatId))) {
            return sock.sendMessage(chatId, { text: '⚠️ goodbye messages are *already disabled*.', quoted: message });
        }
        await delGoodBye(chatId);
        return sock.sendMessage(chatId, { text: '✅ goodbye messages *disabled* for this group.', quoted: message });
    }

    if (lowerCommand === 'setgreet' || lowerCommand === 'greet') {
        if (lowerCommand === 'greet' && !customMessage) {
            const current = await getGoodbyeGreeting(chatId);
            return sock.sendMessage(chatId, { text: `👀 current goodbye greeting: *${current}*`, quoted: message });
        }
        if (!customMessage) {
            return sock.sendMessage(chatId, { text: '⚠️ provide the greeting text. Example: *.goodbye setgreet GOODBYE 🫂*', quoted: message });
        }
        if (!(await setGoodbyeGreeting(chatId, customMessage))) {
            return sock.sendMessage(chatId, { text: '⚠️ enable goodbye messages first (*.goodbye on*) then set the greeting.', quoted: message });
        }
        return sock.sendMessage(chatId, { text: `✅ goodbye greeting set to: *${customMessage}*`, quoted: message });
    }

    // If no valid command is provided
    return sock.sendMessage(chatId, {
        text: `❌ invalid command. Use:\n*.goodbye on* - Enable\n*.goodbye setgreet [text]* - Change the greeting\n*.goodbye greet* - Show current greeting\n*.goodbye off* - Disable`,
        quoted: message
    });
}

function testIdentity(senderId, message) {
    const participantJid = String(senderId || '').trim();
    const number = phoneDigits(participantJid);
    const identity = {
        participantJid,
        phoneJid: number ? participantJid : '',
        mentionJid: participantJid,
        displayName: String(message?.pushName || number || 'Administrator').trim(),
        aliases: [participantJid],
    };
    identity.identityKeys = identityKeys(identity);
    return identity;
}

async function handleGuard(sock, chatId, message, match, isSenderAdmin, isOwnerOrSudo, senderId) {
    // Accept either the argument portion (`on`, `set code`) or the complete
    // command (`.guard on`). The latter makes this handler safe when a
    // prefixed WhatsApp message reaches it through a different dispatcher
    // path or an extended-text payload.
    const argument = String(match || '')
        .trim()
        .replace(/^\.guard(?:\s+|$)/i, '')
        .trim()
        .toLowerCase();
    const modeMatch = /^set\s+(code|poll|random)$/.exec(argument);
    const testMatch = /^test\s+(code|poll)$/.exec(argument);

    if (!argument) {
        return sock.sendMessage(chatId, {
            text: usageBox('.guard', [
                '.guard on — enable join verification and welcome messages',
                '.guard off — disable join verification only',
                '.guard set code — require the readable ASCII CAPTCHA',
                '.guard set poll — require the new member to answer a poll',
                '.guard set random — choose Code or Poll for each new member',
                '.guard test code — safely test the Canvas CAPTCHA yourself',
                '.guard test poll — safely test the member-only poll yourself',
            ]),
        }, { quoted: message });
    }

    if (!isSenderAdmin && !isOwnerOrSudo) {
        return sock.sendMessage(chatId, {
            text: errorBox('Only group administrators can change Guard settings.'),
        }, { quoted: message });
    }

    if (testMatch) {
        const identity = testIdentity(senderId, message);
        if (!identity.participantJid || !identity.identityKeys.length) {
            return sock.sendMessage(chatId, {
                text: errorBox('Guard test could not identify the command sender.'),
            }, { quoted: message });
        }
        if (await hasRealPending(chatId, identity)) {
            return sock.sendMessage(chatId, {
                text: errorBox('Finish the active join verification before starting a Guard test.'),
            }, { quoted: message });
        }
        const started = await startGuardTest(sock, chatId, identity, testMatch[1]);
        if (!started) {
            return sock.sendMessage(chatId, {
                text: errorBox('Guard test could not start. No verification request was activated.'),
            }, { quoted: message });
        }
        return;
    }

    if (argument === 'on') {
        const welcomeWasOn = await isWelcomeOn(chatId);
        if (!welcomeWasOn) {
            await addWelcome(chatId, true, 'Welcome {user} to {group}! 🎉');
        }
        await setGuard(chatId, true);
        const detail = welcomeWasOn
            ? 'New members must send their assigned code as their first message within 2 minutes.'
            : 'Welcome messages were enabled because Guard requires the welcome challenge.';
        return sock.sendMessage(chatId, {
            text: successBox('Group Guard enabled.', detail),
        }, { quoted: message });
    }

    if (modeMatch) {
        const mode = await setGuardMode(chatId, modeMatch[1]);
        const modeLabel = mode === 'code' ? 'ASCII CAPTCHA code'
            : mode === 'poll' ? 'new-member poll'
            : 'random Code or Poll selection for each new member';
        return sock.sendMessage(chatId, {
            text: successBox('Group Guard mode updated.', `New members will use ${modeLabel}.`),
        }, { quoted: message });
    }

    if (argument === 'off') {
        await setGuard(chatId, false);
        await clearGuardPending(chatId);
        return sock.sendMessage(chatId, {
            text: infoBox('GUARD', 'Group Guard is disabled. Welcome messages remain enabled and unchanged.'),
        }, { quoted: message });
    }

    return sock.sendMessage(chatId, {
        text: usageBox('.guard', [
            '.guard on — enable join verification and welcome messages',
            '.guard off — disable join verification only',
            `.guard set code — readable ASCII CAPTCHA (current default: ${await getGuardMode(chatId)})`,
            '.guard set poll — new-member-only Yes / No poll',
            '.guard set random — choose Code or Poll for each new member',
            '.guard test code — safely test the Canvas CAPTCHA yourself',
            '.guard test poll — safely test the member-only poll yourself',
        ]),
    }, { quoted: message });
}

module.exports = { handleWelcome, handleGoodbye, handleGuard, testIdentity };
