const fetch = require('node-fetch');

const { errorBox } = require('../lib/styleBox');
async function shayariCommand(sock, chatId, message) {
    try {
        const response = await fetch('https://shizoapi.onrender.com/api/texts/shayari?apikey=shizo');
        const data = await response.json();

        if (!data || !data.result) {
            throw new Error('Invalid response from API');
        }

        const buttons = [
            { buttonId: '.shayari', buttonText: { displayText: 'Shayari 🪄' }, type: 1 },
            { buttonId: '.roseday', buttonText: { displayText: '🌹 RoseDay' }, type: 1 }
        ];

        await sock.sendMessage(chatId, {
            text: `╭─「✍️」 *Shayari*\n${data.result}`,
            buttons: buttons,
            headerType: 1
        }, { quoted: message });
    } catch (error) {
        console.error('Error in shayari command:', error);
        await sock.sendMessage(chatId, {
            text: errorBox('Failed to fetch shayari. Please try again later.'),
        }, { quoted: message });
    }
}

module.exports = { shayariCommand };
