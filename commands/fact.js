const axios = require('axios');

const { box, errorBox } = require('../lib/styleBox');
module.exports = async function (sock, chatId, message) {
    try {
        const response = await axios.get('https://uselessfacts.jsph.pl/random.json?language=en');
        const fact = response.data.text;
        await sock.sendMessage(chatId, { text: box('Fact', fact, '🧠') },{ quoted: message });
    } catch (error) {
        console.error('Error fetching fact:', error);
        await sock.sendMessage(chatId, { text: errorBox('Sorry, I could not fetch a fact right now.') },{ quoted: message });
    }
};
