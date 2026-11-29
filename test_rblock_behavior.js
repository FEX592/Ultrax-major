'use strict';
const assert = require('assert');
const Module = require('module');
const originalLoad = Module._load;
const state = { configs: {}, whitelists: {} };
const catalog = [
  { code: '1', label: 'US (+1)' },
  { code: '44', label: 'GB (+44)' },
  { code: '234', label: 'NG (+234)' },
];
Module._load = function(request, parent, isMain) {
  if (request === '../lib/isAdmin') return async () => ({ isSenderAdmin: true, isBotAdmin: true });
  if (request === '../lib/styleBox') return { successBox: x => x, errorBox: x => x, infoBox: (a, b) => `${a}: ${b}`, denyBox: x => x };
  if (request === '../lib/regionBlock') return {
    getRegionCatalog: () => catalog,
    normalizeRegion: value => catalog.some(x => x.code === String(value).replace(/^\+/, '')) ? String(value).replace(/^\+/, '') : null,
    regionLabel: code => catalog.find(x => x.code === String(code))?.label || `+${code}`,
    getGroupConfig: group => state.configs[group] || { mode: 'block', blockedRegions: [], fixedRegions: [] },
    setGroupConfig: (group, config) => { state.configs[group] = { mode: config.mode, blockedRegions: config.blockedRegions || [], fixedRegions: config.fixedRegions || [] }; },
    evaluate: () => ({ allowed: true }),
    normalizeNumber: value => String(value).replace(/^\+/, ''),
    whitelistForGroup: group => state.whitelists[group] || [],
    addWhitelist: (group, n) => { state.whitelists[group] = [...new Set([...(state.whitelists[group] || []), n])]; return true; },
    deleteWhitelist: () => true,
    resetWhitelist: () => {}, resetAll: () => {},
  };
  return originalLoad(request, parent, isMain);
};
const rblock = require('./commands/rblock');
const sent = [];
let seq = 0;
const sock = {
  sendMessage: async (chatId, payload, options) => {
    const key = { remoteJid: chatId, fromMe: true, id: `sent-${++seq}` };
    sent.push({ key, payload, options });
    return { key };
  },
  groupMetadata: async () => ({ participants: [] }),
};
const group = '123@g.us';
(async () => {
  await rblock.rblockCommand(sock, group, { key: { id: 'cmd' } }, '999@s.whatsapp.net');
  const menu = sent.at(-1);
  const rows = menu.payload.sections[0].rows.map(row => row.rowId);
  assert(rows.includes('rblock:blocked-list'));
  assert(rows.includes('rblock:whitelist-list'));

  state.configs[group] = { mode: 'block', blockedRegions: ['234'], fixedRegions: [] };
  const menuSelection = { key: { id: 'select-menu' }, message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'rblock:block' }, contextInfo: { stanzaId: menu.key.id } } } };
  await rblock.handleSelection(sock, group, menuSelection, '999@s.whatsapp.net');
  const selector = sent.at(-1);
  const ngRow = selector.payload.sections.flatMap(section => section.rows).find(row => row.rowId === 'rblock:region:234');
  assert(ngRow.title.startsWith('✓ '), 'already blocked country must be checked');
  assert(sent.some(item => item.payload.delete?.id === menu.key.id), 'old menu must be deleted');

  const countryClick = { key: { id: 'select-country' }, message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'rblock:region:44' }, contextInfo: { stanzaId: selector.key.id } } } };
  await rblock.handleSelection(sock, group, countryClick, '999@s.whatsapp.net');
  assert(sent.some(item => item.payload.delete?.id === selector.key.id), 'old selector must be deleted after a country click');
  const nextSelector = sent.at(-1);
  const gbRow = nextSelector.payload.sections.flatMap(section => section.rows).find(row => row.rowId === 'rblock:region:44');
  assert(gbRow.title.startsWith('✓ '), 'newly selected country must be checked');

  await rblock.handleSelection(sock, group, { key: { id: 'list' }, message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'rblock:blocked-list' }, contextInfo: { stanzaId: menu.key.id } } } }, '999@s.whatsapp.net');
  assert(sent.at(-1).payload.text.includes('NG (+234)'), 'blocked list must show blocked countries');
  console.log('rblock behavior tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
