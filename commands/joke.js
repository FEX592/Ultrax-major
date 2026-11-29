const axios = require('axios');

const { box, errorBox } = require('../lib/styleBox');
module.exports = async function (sock, chatId) {
    try {
        const response = await axios.get('https://icanhazdadjoke.com/', {
            headers: { Accept: 'application/json' }
        });
        const joke = response.data.joke;
        await sock.sendMessage(chatId, { text: box('Joke', joke, '😂') });
    } catch (error) {
        console.error('Error fetching joke:', error);
        await sock.sendMessage(chatId, { text: errorBox('Sorry, I could not fetch a joke right now.') });
    }
};
