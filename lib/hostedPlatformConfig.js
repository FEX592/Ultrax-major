'use strict';

/**
 * One ULTRAX installation key identifies the deployed bot to the hosted
 * control plane. The administrator assigns its Master or Single mode; this
 * code never trusts a local mode value for platform authorization.
 */
const BASE_URL = 'https://ultraxapi-sr3wqc7m.manus.space';

function installationMode() {
    return process.env.ULTRAX_RUNTIME_MODE === 'master' ? 'master' : 'single';
}

function activeConnection() {
    return Object.freeze({
        baseUrl: BASE_URL,
        integrationKey: String(process.env.ULTRAX || '').trim(),
    });
}

function isConfigured(connection = activeConnection()) {
    return /^https:\/\//i.test(connection.baseUrl)
        && /^ulx_live_[A-Za-z0-9_-]{24,}$/.test(connection.integrationKey);
}

function isMasterRuntime() {
    return installationMode() === 'master';
}

module.exports = { BASE_URL, activeConnection, installationMode, isConfigured, isMasterRuntime };
