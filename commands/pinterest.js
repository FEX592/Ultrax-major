const axios = require('axios');
const { sendStatus } = require('../lib/statusMsg');

const { errorBox } = require('../lib/styleBox');
const processedMessages = new Set();

async function pinterestCommand(sock, chatId, message, userMessage) {
    let status;
    try {
        if (processedMessages.has(message.key.id)) return;
        processedMessages.add(message.key.id);
        setTimeout(() => processedMessages.delete(message.key.id), 5 * 60 * 1000);

        const text = message.message?.conversation || message.message?.extendedTextMessage?.text || userMessage;
        const query = text.replace('.pinterest', '').trim();

        if (!query) {
            return await sock.sendMessage(chatId, {
                text: '📌 *Pinterest Downloader*\n\nUsage:\n.pinterest <Pinterest URL>\n\nExample:\n.pinterest https://pin.it/xxxxx'
            }, { quoted: message });
        }

        let urlMatch =
            query.match(/https?:\/\/[^\s]*pinterest[^\s]*\/pin\/[^\s]+/i) ||
            query.match(/https?:\/\/pin\.it\/[^\s]+/i) ||
            query.match(/pin\.it\/[^\s]+/i);

        if (!urlMatch) {
            return await sock.sendMessage(chatId, {
                text: errorBox('Please provide a valid Pinterest pin URL!\n\nExamples:\n• https://in.pinterest.com/pin/xxxx/\n• https://pin.it/xxxxx')
            }, { quoted: message });
        }

        const pinterestUrl = urlMatch[0];

        await sock.sendMessage(chatId, { react: { text: '📥', key: message.key } });

        // Single status message — edited in place, no extra messages
        status = await sendStatus(sock, chatId, '📥 Fetching Pinterest content...', { quoted: message });

        let response;
        try {
            response = await axios.get(
                `https://api.nexray.web.id/downloader/pinterest?url=${encodeURIComponent(pinterestUrl)}`,
                { timeout: 30000 }
            );
        } catch (err) {
            console.log('Pinterest API Error:', err.message);
            await status.edit('❌ Failed to fetch Pinterest content. Try again later.');
            return;
        }

        if (!response.data?.status || !response.data?.result) {
            await status.edit('❌ Invalid response. The pin may be private or deleted.');
            return;
        }

        const pinData  = response.data.result;
        const isVideo  = !!pinData.video;
        const mediaUrl = pinData.video || pinData.image || pinData.url;

        if (!mediaUrl) {
            await status.edit('❌ No downloadable media found.');
            return;
        }

        const title   = pinData.title  || 'Pinterest Pin';
        const author  = pinData.author || '';
        let caption   = `📌 *${title}*\n`;
        if (author) caption += `👤 ${author}\n`;
        caption += '\nDownloaded via Bot';

        if (isVideo) {
            try {
                const WA_MAX = 100 * 1024 * 1024;
                try {
                    const head = await axios.head(mediaUrl, { timeout: 10000 });
                    const len  = parseInt(head.headers['content-length'] || 0);
                    if (len > WA_MAX) {
                        await status.edit(`🚫 File too large for WhatsApp (${(len/1024/1024).toFixed(0)}MB > 100MB limit).`);
                        return;
                    }
                    // Edit status instead of spawning a new warning message
                    if (len > 30 * 1024 * 1024) {
                        await status.edit(`⏳ Large file (${(len/1024/1024).toFixed(0)}MB) — downloading, please wait...`);
                    }
                } catch (_) {}

                const videoRes = await axios.get(mediaUrl, {
                    responseType: 'arraybuffer', timeout: 0,
                    maxContentLength: Infinity, maxBodyLength: Infinity
                });

                const buffer = Buffer.from(videoRes.data);
                if (!buffer || buffer.length < 100) throw new Error('Invalid video buffer');

                await status.edit('📤 Sending...');
                await sock.sendMessage(chatId, { video: buffer, caption }, { quoted: message });
                await status.edit('✅ Done!');

            } catch (videoErr) {
                console.log('Video Error:', videoErr.message);
                await status.edit('❌ Failed to download or send video.');
            }
        } else {
            await status.edit('📤 Sending...');
            await sock.sendMessage(chatId, { image: { url: mediaUrl }, caption }, { quoted: message });
            await status.edit('✅ Done!');
        }

    } catch (error) {
        console.log('Pinterest Command Error:', error);
        if (status) await status.edit('❌ An unexpected error occurred.');
        else await sock.sendMessage(chatId, { text: errorBox('An unexpected error occurred.') }, { quoted: message });
    }
}

module.exports = pinterestCommand;
