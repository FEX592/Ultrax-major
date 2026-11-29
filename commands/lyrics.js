const axios = require('axios');

const { errorBox } = require('../lib/styleBox');
async function lyricsCommand(sock, chatId, songTitle, message) {
    if (!songTitle) {
        await sock.sendMessage(chatId, {
            text: '🔍 Please enter the song name.\nUsage: *lyrics <song name>*\n\n💡 Tip: Try format *Artist - Song Title*'
        }, { quoted: message });
        return;
    }

    try {
        let lyricsData = null;

        // ── Parse artist/title split if format is "artist - title" ────────
        const parts = songTitle.split(' - ');
        const artist = parts.length > 1 ? parts[0].trim() : '';
        const title  = parts.length > 1 ? parts[1].trim() : songTitle;

        // ── API 1: lrclib.net — free, no key, open source ─────────────────
        if (!lyricsData) {
            try {
                const query = encodeURIComponent(songTitle);
                const res = await axios.get(
                    `https://lrclib.net/api/search?q=${query}`,
                    { timeout: 15000, headers: { 'User-Agent': 'Mozilla/5.0' } }
                );
                const track = Array.isArray(res.data) ? res.data[0] : null;
                if (track?.plainLyrics && track.plainLyrics.trim().length > 10) {
                    lyricsData = {
                        lyrics: track.plainLyrics,
                        title:  track.trackName  || title,
                        artist: track.artistName || artist
                    };
                    console.log('[Lyrics] ✅ Found via lrclib.net');
                } else {
                    throw new Error('No lyrics in lrclib response');
                }
            } catch (err) {
                console.log('[Lyrics] ❌ lrclib.net failed:', err.message);
            }
        }

        // ── API 2: some-random-api.com — free, no key ─────────────────────
        if (!lyricsData) {
            try {
                const query = encodeURIComponent(songTitle);
                const res = await axios.get(
                    `https://some-random-api.com/lyrics?title=${query}`,
                    { timeout: 15000, headers: { 'User-Agent': 'Mozilla/5.0' } }
                );
                if (res.data?.lyrics && res.data.lyrics.trim().length > 10) {
                    lyricsData = {
                        lyrics: res.data.lyrics,
                        title:  res.data.title  || title,
                        artist: res.data.author || artist
                    };
                    console.log('[Lyrics] ✅ Found via some-random-api');
                } else {
                    throw new Error('No lyrics in some-random-api response');
                }
            } catch (err) {
                console.log('[Lyrics] ❌ some-random-api failed:', err.message);
            }
        }

        // ── API 3: lrclib.net by track + artist separately ────────────────
        if (!lyricsData && artist && title !== songTitle) {
            try {
                const res = await axios.get(
                    `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`,
                    { timeout: 15000, headers: { 'User-Agent': 'Mozilla/5.0' } }
                );
                const track = Array.isArray(res.data) ? res.data[0] : null;
                if (track?.plainLyrics && track.plainLyrics.trim().length > 10) {
                    lyricsData = {
                        lyrics: track.plainLyrics,
                        title:  track.trackName  || title,
                        artist: track.artistName || artist
                    };
                    console.log('[Lyrics] ✅ Found via lrclib.net (artist+title)');
                } else {
                    throw new Error('No lyrics in lrclib artist+title response');
                }
            } catch (err) {
                console.log('[Lyrics] ❌ lrclib.net artist+title failed:', err.message);
            }
        }

        // ── All APIs failed ────────────────────────────────────────────────
        if (!lyricsData?.lyrics) {
            await sock.sendMessage(chatId, {
                text: errorBox(`sorry, i couldn't find lyrics for *"${songTitle}"*.\n\n💡 Try format: *.lyrics Artist - Song Title*\nExample: *.lyrics Zayn - Dusk Till Dawn*`)
            }, { quoted: message });
            return;
        }

        // ── Format and send ────────────────────────────────────────────────
        const header = [
            lyricsData.title  ? `🎵 *${lyricsData.title}*`  : '',
            lyricsData.artist ? `👤 ${lyricsData.artist}`    : '',
            '─────────────────'
        ].filter(Boolean).join('\n');

        const fullText = `${header}\n${lyricsData.lyrics}`;
        const maxChars = 4096;
        const output = fullText.length > maxChars
            ? fullText.slice(0, maxChars - 3) + '...'
            : fullText;

        await sock.sendMessage(chatId, { text: `「————————————————————❖————————————————————」\n${output}\n「——————————————————————————————————————————」` }, { quoted: message });

    } catch (error) {
        console.error('[Lyrics] Error:', error.message);
        await sock.sendMessage(chatId, {
            text: errorBox(`an error occurred fetching lyrics for *"${songTitle}"*.`)
        }, { quoted: message });
    }
}

module.exports = { lyricsCommand };
