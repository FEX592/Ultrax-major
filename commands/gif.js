'use strict';

const axios = require('axios');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const ffmpegStatic = require('ffmpeg-static');
const { errorBox } = require('../lib/styleBox');
const { runQueuedImageCommand } = require('../lib/imageWorkQueue');

const execFileAsync = promisify(execFile);
const GIPHY_API_KEY = process.env.GIPHY_API_KEY;
const MAX_GIF_BYTES = 8 * 1024 * 1024;

async function gifCommand(sock, chatId, message, userMessage, senderId) {
  const query = userMessage.slice(4).trim();
  if (!query) return sock.sendMessage(chatId, { text: 'Example: .gif hug' }, { quoted: message });
  if (!GIPHY_API_KEY) return sock.sendMessage(chatId, { text: errorBox('GIF search is not configured on this bot.') }, { quoted: message });

  return runQueuedImageCommand({
    sock, chatId, message, senderId, label: 'GIF',
    run: async () => {
      const search = await axios.get('https://api.giphy.com/v1/gifs/search', { params: { api_key: GIPHY_API_KEY, q: query, limit: 15, rating: 'g', lang: 'en' }, timeout: 15_000 });
      const results = search.data?.data || [];
      if (!results.length) throw new Error('No GIF found for that search.');
      const selected = results[Math.floor(Math.random() * results.length)];
      const download = await axios.get(selected.images.fixed_height.url, { responseType: 'arraybuffer', timeout: 20_000, maxContentLength: MAX_GIF_BYTES, maxBodyLength: MAX_GIF_BYTES });
      const gif = Buffer.from(download.data);
      if (!gif.length || gif.length > MAX_GIF_BYTES) throw new Error('The selected GIF is too large. Try a shorter search.');

      const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ultrax-gif-'));
      const input = path.join(directory, 'input.gif');
      const output = path.join(directory, 'output.mp4');
      try {
        await fs.writeFile(input, gif);
        await execFileAsync(process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg', ['-y', '-i', input, '-t', '12', '-vf', 'scale=480:480:force_original_aspect_ratio=decrease,fps=20', '-an', '-movflags', '+faststart', '-pix_fmt', 'yuv420p', output], { timeout: 30_000 });
        const video = await fs.readFile(output);
        if (!video.length) throw new Error('GIF conversion produced no media.');
        await sock.sendMessage(chatId, { video, gifPlayback: true, mimetype: 'video/mp4', caption: `GIF: ${query}` }, { quoted: message });
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
      return true;
    },
  });
}

module.exports = gifCommand;
