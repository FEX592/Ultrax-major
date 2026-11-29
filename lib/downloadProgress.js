'use strict';

const axios = require('axios');
const { buildProgressBar, stepFor } = require('./progressBar');

/**
 * lib/downloadProgress.js
 *
 * GETs a URL as a stream and reports download progress through the same
 * block-based bar used by .tgsticker and the .menu loading animation,
 * instead of every downloader command reimplementing its own tracking.
 *
 * onProgress(current, total) is called only when the 10-block step
 * actually changes (same throttling tgsticker uses) — total is 0 when the
 * server didn't send a Content-Length, in which case the bar just shows
 * bytes downloaded so far instead of a percentage.
 *
 * Returns the full Buffer once the stream ends, same as an
 * `axios.get(url, { responseType: 'arraybuffer' })` call would.
 */
async function downloadWithProgress(url, { headers = {}, timeout = 0, maxBytes = Infinity, onProgress = null, label = 'Downloading' } = {}) {
    const res = await axios.get(url, {
        responseType: 'stream',
        timeout,
        maxRedirects: 10,
        headers,
    });

    const total = parseInt(res.headers['content-length'] || 0, 10) || 0;
    const chunks = [];
    let received = 0;
    let lastStep = -1;

    return new Promise((resolve, reject) => {
        res.data.on('data', (chunk) => {
            received += chunk.length;
            if (received > maxBytes) {
                res.data.destroy();
                reject(new Error(`File exceeds size limit (${(maxBytes / 1024 / 1024).toFixed(0)}MB)`));
                return;
            }
            chunks.push(chunk);
            if (typeof onProgress === 'function') {
                const step = total > 0 ? stepFor(received, total) : -1;
                if (step !== lastStep) {
                    lastStep = step;
                    onProgress(received, total);
                }
            }
        });
        res.data.on('end', () => resolve(Buffer.concat(chunks)));
        res.data.on('error', reject);
    });
}

/**
 * Formats a progress line + bar for a status.edit() call. total === 0
 * shows a bytes-so-far line instead of a bar (no Content-Length to size
 * the bar against).
 */
function formatDownloadProgress(current, total, { label = 'Downloading' } = {}) {
    const mb = n => (n / 1024 / 1024).toFixed(1);
    if (total > 0) {
        return `⏳ ${label}... (${mb(current)}MB / ${mb(total)}MB)\n\n❯ ${buildProgressBar(stepFor(current, total))}`;
    }
    return `⏳ ${label}... (${mb(current)}MB)`;
}

module.exports = { downloadWithProgress, formatDownloadProgress };
