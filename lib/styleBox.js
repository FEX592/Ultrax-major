'use strict';

/**
 * styleBox.js — Consistent styled message boxes for ULTRAX-MAJOR bot
 */

const { botName } = require('./botInfo');

function box(title, body, icon = '') {
    const header = icon ? `${icon} *${title}*` : `*${title}*`;
    const lines  = body.split('\n').map(l => `┃ ${l}`).join('\n');
    const top    = `╭━━━[ ${header} ]━━━`;
    const bottom = `╰━━━[ _${botName}_ ]━━━`;
    return `${top}\n${lines}\n${bottom}`;
}

function successBox(message, details = '') {
    const body = details ? `${message}\n\n${details}` : message;
    return box('SUCCESS', body, '✅');
}
function errorBox(message, hint = '') {
    const body = hint ? `${message}\n\n💡 ${hint}` : message;
    return box('ERROR', body, '❌');
}
function infoBox(title, message) { return box(title, message, 'ℹ️'); }
function warnBox(message, count = '', max = '') {
    const countLine = count && max ? `\n\n⚠️ Warning ${count}/${max}` : '';
    return box('WARNING', `${message}${countLine}`, '⚠️');
}
function denyBox(message) { return box('ACCESS DENIED', message, '🚫'); }
function usageBox(command, lines) {
    const body = Array.isArray(lines) ? lines.join('\n') : lines;
    return box(`USAGE — ${command}`, body, '🔧');
}

module.exports = { box, successBox, errorBox, infoBox, warnBox, denyBox, usageBox };
