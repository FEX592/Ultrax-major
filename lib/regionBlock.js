'use strict';

const fs = require('fs');
const path = require('path');
const { parsePhoneNumberFromString, getCountries, getCountryCallingCode } = require('libphonenumber-js');
const { readCachedJson, writeCachedJson } = require('./cachedJson');

const DATA_DIR = path.join(process.cwd(), 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'region-block.json');
const WHITELIST_FILE = path.join(DATA_DIR, 'region-block-whitelist.json');

function ensureFiles() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(CONFIG_FILE)) writeCachedJson(CONFIG_FILE, {});
    if (!fs.existsSync(WHITELIST_FILE)) writeCachedJson(WHITELIST_FILE, {});
}

function readObject(file) {
    ensureFiles();
    const value = readCachedJson(file, {});
    return value && !Array.isArray(value) && typeof value === 'object' ? value : {};
}

function saveObject(file, value) { ensureFiles(); writeCachedJson(file, value); }
function readConfigs() { return readObject(CONFIG_FILE); }
function saveConfigs(value) { saveObject(CONFIG_FILE, value); }
function readWhitelists() { return readObject(WHITELIST_FILE); }
function saveWhitelists(value) { saveObject(WHITELIST_FILE, value); }

function normalizeNumber(input) {
    const raw = String(input || '').trim();
    if (!/^\+?\d+$/.test(raw)) return null;
    const digits = raw.replace(/^\+/, '');
    if (digits.length < 7 || digits.length > 15) return null;
    const parsed = parsePhoneNumberFromString(`+${digits}`);
    if (!parsed || !parsed.isPossible()) return null;
    return parsed.number.replace(/^\+/, '');
}

function countryCodeForNumber(input) {
    const normalized = normalizeNumber(input);
    if (!normalized) return null;
    const parsed = parsePhoneNumberFromString(`+${normalized}`);
    return parsed?.countryCallingCode ? String(parsed.countryCallingCode) : null;
}

function numberFromJid(jid) {
    const value = String(jid || '').split(':')[0].split('@')[0];
    return /^\d+$/.test(value) ? value : null;
}

const FLAGS = { A: 0x1F1E6 };
function flagForIso(iso) {
    return String(iso || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2).split('')
        .map(c => String.fromCodePoint(FLAGS.A + c.charCodeAt(0) - 65)).join('');
}

let catalogCache = null;
function getRegionCatalog() {
    if (catalogCache) return catalogCache;
    const byCode = new Map();
    for (const iso of getCountries()) {
        try {
            const code = String(getCountryCallingCode(iso));
            if (!byCode.has(code)) byCode.set(code, { code, iso, label: `${flagForIso(iso)} ${iso} (+${code})` });
        } catch (_) {}
    }
    catalogCache = [...byCode.values()].sort((a, b) => Number(a.code) - Number(b.code));
    return catalogCache;
}

function normalizeRegion(value) {
    const code = String(value || '').replace(/^\+/, '').trim();
    return /^\d{1,4}$/.test(code) && getRegionCatalog().some(r => r.code === code) ? code : null;
}

function regionLabel(code) {
    return getRegionCatalog().find(r => r.code === String(code))?.label || `+${code}`;
}

function getGroupConfig(groupId) {
    const all = readConfigs();
    const raw = all[groupId] || {};
    return {
        mode: raw.mode === 'fixed' ? 'fixed' : 'block',
        blockedRegions: [...new Set((raw.blockedRegions || []).map(normalizeRegion).filter(Boolean))],
        fixedRegions: [...new Set((raw.fixedRegions || []).map(normalizeRegion).filter(Boolean))],
    };
}

function setGroupConfig(groupId, config) {
    const all = readConfigs();
    all[groupId] = {
        mode: config.mode === 'fixed' ? 'fixed' : 'block',
        blockedRegions: [...new Set((config.blockedRegions || []).map(normalizeRegion).filter(Boolean))],
        fixedRegions: [...new Set((config.fixedRegions || []).map(normalizeRegion).filter(Boolean))],
    };
    if (!all[groupId].blockedRegions.length && !all[groupId].fixedRegions.length) delete all[groupId];
    saveConfigs(all);
    return getGroupConfig(groupId);
}

function whitelistForGroup(groupId) {
    return [...new Set((readWhitelists()[groupId] || []).map(normalizeNumber).filter(Boolean))];
}
function isWhitelisted(groupId, number) { const n = normalizeNumber(number); return Boolean(n && whitelistForGroup(groupId).includes(n)); }
function addWhitelist(groupId, number) {
    const n = normalizeNumber(number); if (!n) return false;
    const all = readWhitelists(); const list = whitelistForGroup(groupId);
    if (list.includes(n)) return false;
    all[groupId] = [...list, n]; saveWhitelists(all); return true;
}
function deleteWhitelist(groupId, number) {
    const n = normalizeNumber(number); const all = readWhitelists(); const list = whitelistForGroup(groupId);
    const next = list.filter(item => item !== n);
    if (next.length) all[groupId] = next; else delete all[groupId];
    saveWhitelists(all); return Boolean(n && next.length !== list.length);
}
function resetWhitelist(groupId) { const all = readWhitelists(); delete all[groupId]; saveWhitelists(all); }
function resetAll(groupId) { const configs = readConfigs(); const lists = readWhitelists(); delete configs[groupId]; delete lists[groupId]; saveConfigs(configs); saveWhitelists(lists); }

function evaluate(groupId, number) {
    const normalized = normalizeNumber(number) || numberFromJid(number);
    if (!normalized) return { allowed: true, reason: 'unknown-number', number: null, region: null };
    if (isWhitelisted(groupId, normalized)) return { allowed: true, reason: 'whitelisted', number: normalized, region: countryCodeForNumber(normalized) };
    const config = getGroupConfig(groupId);
    const region = countryCodeForNumber(normalized);
    if (!region) return { allowed: true, reason: 'unknown-region', number: normalized, region: null };
    const blocked = config.mode === 'fixed'
        ? !config.fixedRegions.includes(region)
        : config.blockedRegions.includes(region);
    return { allowed: !blocked, reason: blocked ? 'blocked-region' : 'allowed-region', number: normalized, region };
}

ensureFiles();

module.exports = {
    CONFIG_FILE, WHITELIST_FILE, ensureFiles, normalizeNumber, numberFromJid, countryCodeForNumber,
    getRegionCatalog, normalizeRegion, regionLabel, getGroupConfig, setGroupConfig, whitelistForGroup,
    isWhitelisted, addWhitelist, deleteWhitelist, resetWhitelist, resetAll, evaluate,
};
