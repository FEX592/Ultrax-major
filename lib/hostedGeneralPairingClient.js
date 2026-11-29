'use strict';

/** General-build-only client for the hosted pairing relay. */
const config = require('./hostedPlatformConfig');
const REQUEST_TIMEOUT_MS = 8_000;

function configured() {
    return config.isMasterRuntime() && config.isConfigured();
}

async function request(path, body) {
    if (!configured()) throw new Error('Hosted General pairing connection is not configured.');
    const connection = config.activeConnection();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(`${connection.baseUrl}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Ultrax-Integration-Key': connection.integrationKey },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || `Platform request failed (${response.status}).`);
        return payload;
    } finally {
        clearTimeout(timer);
    }
}

function claimPairingRequest() {
    return request('/api/v1/bot/pairing/claim');
}

function completePairingRequest(requestId, result) {
    return request(`/api/v1/bot/pairing/${encodeURIComponent(requestId)}/result`, result);
}

module.exports = { configured, claimPairingRequest, completePairingRequest };
