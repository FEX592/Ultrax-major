'use strict';

/**
 * Restriction-only ULTRAX platform client.
 * This is the sole hosted client loaded by single-user and private builds.
 * It contains no pairing claim or pairing-result methods.
 */
const config = require('./hostedPlatformConfig');

const REQUEST_TIMEOUT_MS = 8_000;
const CACHE_MS = 45_000;
const FAILURE_CACHE_MS = 10_000;
const cache = new Map();
let lastFailureLogAt = 0;

function canonicalSubject(value) {
    const input = String(value || '').trim().toLowerCase();
    if (!input) return '';
    if (input.includes('@')) return input.replace(/:[^@]+@/, '@');
    const digits = input.replace(/\D/g, '');
    return digits ? `${digits}@s.whatsapp.net` : '';
}

function warnOncePerMinute(error) {
    if (Date.now() - lastFailureLogAt < 60_000) return;
    lastFailureLogAt = Date.now();
    console.warn(`[HOSTED] Restriction check unavailable: ${error.message}`);
}

async function post(path, body) {
    const connection = config.activeConnection();
    if (!config.isConfigured(connection)) throw new Error('Hosted restriction connection is not configured.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(`${connection.baseUrl}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Ultrax-Integration-Key': connection.integrationKey },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(payload.error || `Platform request failed (${response.status}).`);
            error.statusCode = response.status;
            throw error;
        }
        return payload;
    } finally {
        clearTimeout(timer);
    }
}

async function checkRestriction(senderId) {
    const subject = canonicalSubject(senderId);
    if (!subject || !config.isConfigured()) return { available: false, restricted: false };
    const cached = cache.get(subject);
    if (cached?.expiresAt > Date.now()) return cached.value;
    try {
        const response = await post('/api/v1/bot/restrictions/check', { subject });
        const value = { available: true, restricted: response.restricted === true, scope: response.scope || null };
        cache.set(subject, { value, expiresAt: Date.now() + CACHE_MS });
        return value;
    } catch (error) {
        // Platform downtime must not stop WhatsApp command handling. Local
        // bans remain in force and this brief cache prevents retry storms.
        warnOncePerMinute(error);
        const value = { available: false, restricted: false };
        cache.set(subject, { value, expiresAt: Date.now() + FAILURE_CACHE_MS });
        return value;
    }
}

module.exports = { canonicalSubject, checkRestriction };
