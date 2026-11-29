const fetch = require('node-fetch');

const { errorBox } = require('../lib/styleBox');
async function rosedayCommand(sock, chatId, message) {
    try {

        const res = await fetch(`https://api.princetechn.com/api/fun/roseday?apikey=prince`);

        if (!res.ok) {
            throw await res.text();
        }

        const json = await res.json();
        const rosedayMessage = json.result;

        // Send the roseday message
        await sock.sendMessage(chatId, { text: `╭─「🌹」 *Roseday*\n${rosedayMessage}` }, { quoted: message });
    } catch (error) {
        console.error('Error in roseday command:', error);
        await sock.sendMessage(chatId, { text: errorBox('Failed to get roseday quote. Please try again later!') }, { quoted: message });
    }
}

module.exports = { rosedayCommand };
