'use strict';

/**
 * Ensure yt-dlp is available for the play, song, video, and other downloader
 * commands. The updater is concurrency-safe inside lib/ytdlp.js and is
 * skipped explicitly for offline or emergency starts.
 */
if (process.env.ULTRAX_SKIP_YTDLP_UPDATE === '1') {
    console.log('[ytdlp] Update skipped (ULTRAX_SKIP_YTDLP_UPDATE=1).');
    process.exit(0);
}

(async () => {
    try {
        const { updateYtDlpBinary } = require('../lib/ytdlp');
        await updateYtDlpBinary();
    } catch (error) {
        console.warn('[ytdlp] Update failed; the bot will use any available fallback:', error.message);
    }
})();
