'use strict';

const util = require('util');
const path = require('path');
const fs = require('fs');

const ANSI_PATTERN = /\u001B\[[0-?]*[ -/]*[@-~]/g;
const PAIR_CODE_PATTERN = /(?:YOUR\s+)?PAIRING\s+CODE\s*[:\-]\s*([A-Z0-9]{4}(?:-[A-Z0-9]{4})?)/i;
const OPERATIONAL_PREFIX = /^\[(?:BOOT|SETUP|PAIR|PAIRING|CONNECTED|DISCONNECTED|RECONNECT|STATUS|HEALTH|MEMORY|CPU|UPDATE|HOSTEDUPDATE|CONSOLE|SINGLE|FATAL|ERROR|WARN|SAFETY-NET)\]/i;
const NOISY_OR_SENSITIVE = /\b(?:chatbot|queue|message upsert|processing message|settings loaded|command executed|store flush|server addresses|omniroute|telegram bridge|session(?:\s+(?:folder|backup|path|created|removed|restored))?|auth(?:entication|\s+(?:state|folder|path))?|credential|private key|registrationId|pre[- ]?key|ratchet|signal[- ]?protocol|<Buffer|\bpid\b|spawning worker|worker for)\b/i;

function stripAnsi(value) {
    return String(value || '').replace(ANSI_PATTERN, '');
}

function redactText(value) {
    let text = stripAnsi(value);
    text = text.replace(/\[WORKER:[^\]]+\]/gi, '[WORKER]');
    text = text.replace(/(Bearer\s+)[^\s,;]+/gi, '$1[REDACTED]');
    text = text.replace(/([?&](?:(?:api[_-]?)?key|token|secret|password|auth(?:entication)?|access_token|signature|sig)=)[^&#\s'"]*/gi, '$1[REDACTED]');
    text = text.replace(/\b((?:[A-Z][A-Z0-9_]*?(?:TOKEN|SECRET|KEY|PASSWORD|AUTH))|(?:key|token|secret|api[_-]?key|password|auth(?:_?key)?|session(?:_?key)?))\s*[:=]\s*([^\s,;&]+)/gi, '$1=[REDACTED]');
    text = text.replace(/((?:session|auth|credential)[^\n]*?(?:path|folder|backup)?\s*[:=]\s*)([^\s,;]+)/gi, '$1[REDACTED]');
    text = text.replace(/(?:[A-Za-z]:)?(?:\\|\/)(?:[^\s\\/]+(?:\\|\/))*?(?:sessions?|auths?|pairing_marks)(?:\\|\/)[^\s,;]*/gi, '[REDACTED_PATH]');
    text = text.replace(/\+?\d{8,15}\b/g, '[REDACTED_NUMBER]');
    text = text.replace(/<Buffer [^>]*>/g, '<Buffer [REDACTED]>');
    return text;
}

function formatArgument(value) {
    if (value instanceof Error) return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ''}`;
    if (value && typeof value === 'object') return util.inspect(value, { depth: 6, maxArrayLength: 30, breakLength: 120 });
    return String(value);
}

function formatDetailedArgs(args) {
    return redactText(args.map(formatArgument).join(' '));
}

function extractPairCode(text) {
    const match = stripAnsi(text).match(PAIR_CODE_PATTERN);
    return match ? match[1] : null;
}

function isOperationalStatus(text) {
    const plain = stripAnsi(text);
    if (extractPairCode(plain)) return true;
    if (NOISY_OR_SENSITIVE.test(plain)) return false;
    return OPERATIONAL_PREFIX.test(plain);
}

// Boot emblem — a pre-rendered 120-col × 60-row 24-bit truecolor ANSI piece
// (one \x1b[38;2;r;g;bm-colored space per "pixel"), stored as its own asset
// so swapping the art later is a file replace, not a code edit. Read once
// and cached: it's ~110KB of escape sequences, no reason to hit disk on
// every boot.
let _cachedEmblem = null;
function _bootEmblem() {
    if (_cachedEmblem !== null) return _cachedEmblem;
    try {
        _cachedEmblem = fs.readFileSync(path.join(__dirname, '..', 'assets', 'boot-emblem-color.ans'), 'utf8');
    } catch (_e) {
        _cachedEmblem = null; // asset missing — formatBootBanner falls back to the wordmark
    }
    return _cachedEmblem;
}
let _cachedAsciiEmblem = null;
function _bootAsciiEmblem() {
    if (_cachedAsciiEmblem !== null) return _cachedAsciiEmblem;
    try {
        _cachedAsciiEmblem = fs.readFileSync(path.join(__dirname, '..', 'assets', 'boot-emblem.ascii'), 'utf8');
    } catch (_e) {
        _cachedAsciiEmblem = null;
    }
    return _cachedAsciiEmblem;
}
// Visible column width of the emblem art above — used to center the plain
// info lines underneath it. NOT the same as any raw string's .length,
// which would count every invisible escape-code byte too.
const _EMBLEM_WIDTH = 80;
function _terminalWidth() {
    const configured = Number.parseInt(process.env.ULTRAX_BANNER_WIDTH, 10);
    if (Number.isFinite(configured) && configured > 0) return configured;
    return Number.isFinite(process.stdout.columns) && process.stdout.columns > 0 ? process.stdout.columns : 60;
}

// Block-letter "ULTRAX" wordmark, one 7-row bitmap per letter (5 cols each).
// Built and verified as a grid rather than hand-typed as one long escaped
// string — much harder to get subtly misaligned that way. Kept as the
// fallback for when the emblem asset above isn't present.
const _BANNER_LETTERS = {
    U: ['█   █', '█   █', '█   █', '█   █', '█   █', '█   █', ' ███ '],
    L: ['█    ', '█    ', '█    ', '█    ', '█    ', '█    ', '█████'],
    T: ['█████', '  █  ', '  █  ', '  █  ', '  █  ', '  █  ', '  █  '],
    R: ['████ ', '█   █', '█   █', '████ ', '█  █ ', '█   █', '█   █'],
    A: [' ███ ', '█   █', '█   █', '█████', '█   █', '█   █', '█   █'],
    X: ['█   █', '█   █', ' █ █ ', '  █  ', ' █ █ ', '█   █', '█   █'],
};

function _renderWordmark(word, gap = 1) {
    const glyphs = word.split('').map(c => _BANNER_LETTERS[c] || _BANNER_LETTERS.X);
    const rows = [];
    for (let i = 0; i < 7; i++) rows.push(glyphs.map(g => g[i]).join(' '.repeat(gap)));
    return rows;
}

function _centerText(text, width) {
    text = String(text);
    if (text.length >= width) return text.slice(0, width);
    const left = Math.floor((width - text.length) / 2);
    return ' '.repeat(left) + text + ' '.repeat(width - text.length - left);
}
// Scale the real artwork rather than replacing it with a different logo.
// Terminal cells are not square, so nearest-neighbour sampling is used to
// keep the design recognizable while fitting small phone hosting panels.
function _fitAsciiArt(source, maxWidth, maxHeight) {
    const rows = source.replace(/\s+$/, '').split('\n');
    while (rows.length && !rows[0].trim()) rows.shift();
    while (rows.length && !rows[rows.length - 1].trim()) rows.pop();
    const sourceWidth = Math.max(...rows.map(row => row.length), 1);
    const targetWidth = Math.max(1, Math.min(sourceWidth, maxWidth));
    const targetHeight = Math.max(1, Math.min(rows.length, maxHeight));
    const fitted = [];
    for (let y = 0; y < targetHeight; y++) {
        const sourceY = Math.min(rows.length - 1, Math.floor(y * rows.length / targetHeight));
        const row = rows[sourceY];
        let out = '';
        for (let x = 0; x < targetWidth; x++) {
            const sourceX = Math.min(sourceWidth - 1, Math.floor(x * sourceWidth / targetWidth));
            out += row[sourceX] || ' ';
        }
        fitted.push(out.replace(/\s+$/, ''));
    }
    return fitted.join('\n');
}
// Colour-aware equivalent for boot-emblem-color.ans. The ANSI escape codes
// are state, not visible columns, so parse each row into styled cells first,
// then sample those cells and emit their original colours at the new size.
function _fitAnsiArt(source, maxWidth, maxHeight) {
    const rows = [];
    for (const rawLine of String(source).split('\n')) {
        let style = '';
        const cells = [];
        let cursor = 0;
        for (const match of rawLine.matchAll(ANSI_PATTERN)) {
            const plain = rawLine.slice(cursor, match.index);
            for (const char of plain) cells.push({ style, char });
            const code = match[0];
            if (code.endsWith('m')) style = code;
            cursor = match.index + code.length;
        }
        for (const char of rawLine.slice(cursor)) cells.push({ style, char });
        rows.push(cells);
    }
    while (rows.length && !rows[0].some(cell => cell.char.trim())) rows.shift();
    while (rows.length && !rows[rows.length - 1].some(cell => cell.char.trim())) rows.pop();
    const sourceWidth = Math.max(...rows.map(row => row.length), 1);
    const targetWidth = Math.max(1, Math.min(sourceWidth, maxWidth));
    const targetHeight = Math.max(1, Math.min(rows.length, maxHeight));
    const fitted = [];
    for (let y = 0; y < targetHeight; y++) {
        const row = rows[Math.min(rows.length - 1, Math.floor(y * rows.length / targetHeight))];
        let out = '';
        for (let x = 0; x < targetWidth; x++) {
            const cell = row[Math.min(row.length - 1, Math.floor(x * row.length / targetWidth))] || { style: '', char: ' ' };
            out += cell.style + cell.char;
        }
        fitted.push(out + '\x1b[0m');
    }
    return fitted.join('\n');
}

// The displayed version comes from settings.js (via lib/botInfo — the same
// single source of truth every user-facing command already reads it
// through), NOT package.json. Those are two different numbers: settings.js
// is the human-facing "ULTRAX version", while package.json's version is a
// separate install/update marker the hosted-update system tracks on its
// own (it's even in that system's BLOCKED_TOP_LEVEL list, so updates never
// touch it). Conflating the two would show the wrong number here whenever
// they drift apart, which they're explicitly allowed to.
function _botVersion() {
    try { return require('./botInfo').version || 'unknown'; }
    catch (_) { return 'unknown'; }
}

function formatBootBanner(mode = 'RUNTIME') {
    const track = String(mode || 'RUNTIME').trim().toUpperCase().slice(0, 18) || 'RUNTIME';
    const bootedAt = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const emblem = _bootEmblem();
    const asciiEmblem = _bootAsciiEmblem();

    // Always try the colorful emblem first; ULTRAX_PLAIN_BANNER=1 opts out
    // for panels that strip ANSI escapes and would otherwise show garbled
    // output instead of the art. Callers write this directly to stdout
    // (not console.log) so the escape codes and the [BOOT]-prefix gate
    // don't get stripped or filtered out first.
    const terminalWidth = _terminalWidth();
    const wideTerminal = terminalWidth >= 100;
    const useColorArt = emblem && process.env.ULTRAX_PLAIN_BANNER !== '1';
    if (useColorArt) {
        const phone = !wideTerminal && process.env.ULTRAX_FULL_BANNER !== '1';
        const art = phone ? _fitAnsiArt(emblem, Math.max(28, Math.min(terminalWidth - 10, 48)), 24) : emblem;
        const artWidth = phone ? Math.max(...art.split('\n').map(line => stripAnsi(line).length), 1) : _EMBLEM_WIDTH;
        const infoLines = [
            'U L T R A X   M A J O R',
            `Track   ${track}`,
            `Version ${_botVersion()}`,
            `Booted  ${bootedAt}`,
        ];
        // Print directly so the terminal receives the colour escape codes.
        const footer = infoLines.map(line => `[BOOT] ${_centerText(line, artWidth)}`).join('\n');
        return `${art}\n${footer}`;
    }

    // This is the supplied ULTRAX ASCII/pixel design converted from its HTML
    // <pre> grid. It is deliberately used before the small wordmark fallback:
    // unlike ANSI color escapes, these characters survive panel consoles.
    if (asciiEmblem) {
        const maxWidth = wideTerminal || process.env.ULTRAX_FULL_BANNER === '1'
            ? _EMBLEM_WIDTH
            : Math.max(28, Math.min(terminalWidth - 10, 48));
        const maxHeight = wideTerminal || process.env.ULTRAX_FULL_BANNER === '1' ? 60 : 24;
        const art = _fitAsciiArt(asciiEmblem, maxWidth, maxHeight);
        const width = Math.max(...art.split('\n').map(line => line.length), 1);
        const infoLines = [
            `Track   ${track}`,
            `Version ${_botVersion()}`,
            `Booted  ${bootedAt}`,
        ];
        const footer = infoLines.map(line => `[BOOT] ${_centerText(line, width)}`).join('\n');
        return `${art}\n${footer}`;
    }

    // Fallback: emblem asset missing (e.g. a trimmed-down deploy that
    // dropped assets/) — old block-letter wordmark so boot still shows
    // something instead of a blank gap.
    const art = _renderWordmark('ULTRAX');
    const artWidth = art[0].length;
    const border = '═'.repeat(artWidth + 2);
    const infoLines = [
        'M A J O R',
        `Track   ${track}`,
        `Version ${_botVersion()}`,
        `Booted  ${bootedAt}`,
    ];
    const lines = [`[BOOT] ╔${border}╗`];
    for (const row of art) lines.push(`[BOOT] ║ ${row} ║`);
    lines.push(`[BOOT] ╠${border}╣`);
    for (const info of infoLines) lines.push(`[BOOT] ║ ${_centerText(info, artWidth)} ║`);
    lines.push(`[BOOT] ╚${border}╝`);
    return lines.join('\n');
}

function isErrorLike(text) {
    return /\b(?:error|failed|failure|exception|fatal|cannot|could not|rejected|corrupt|disconnect(?:ed|ion)?|logout|logged out)\b/i.test(stripAnsi(text));
}

function shouldPersistError(mode) {
    // Every mode now writes to `bot logs/` — this used to be gated to
    // master/master-worker only, which meant single-user installs never
    // got a crash record and the console only ever showed a generic
    // placeholder. Kept as a function (not inlined) in case a future mode
    // ever needs to opt back out.
    return true;
}

function createConsoleLogger({ mode = 'runtime', stdout = console.log.bind(console), stderr = console.error.bind(console), errorSink = () => {}, onPairingCode = null } = {}) {
    const write = (sink, args) => sink(redactText(args.map(formatArgument).join(' ')));
    const recordError = args => {
        if (!shouldPersistError(mode)) return;
        try { errorSink({ mode, details: formatDetailedArgs(args), recordedAt: new Date().toISOString() }); } catch (_) {}
    };

    function log(...args) {
        const raw = args.map(formatArgument).join(' ');
        const pairCode = extractPairCode(raw);
        if (pairCode && typeof onPairingCode === 'function') onPairingCode(pairCode);
        if (isErrorLike(raw)) recordError(args);
        if (isOperationalStatus(raw)) write(stdout, args);
    }

    function warn(...args) {
        const raw = args.map(formatArgument).join(' ');
        if (isErrorLike(raw)) recordError(args);
        if (isOperationalStatus(raw)) write(stdout, args);
    }

    function error(...args) {
        recordError(args);
        // Print the real error (name, message, stack) instead of a canned
        // placeholder. Still passed through redactText — session paths,
        // tokens, keys, phone numbers, and raw buffers are still stripped
        // (see the NOISY_OR_SENSITIVE / redactText patterns above) — this
        // restores visibility into WHAT failed without exposing secrets
        // into the console or into `bot logs/`.
        stderr(formatDetailedArgs(args));
    }

    return { log, warn, error };
}

function installConsoleLogger(options = {}) {
    if (global.__ultraxConsoleLogger) {
        if (typeof options.onPairingCode === 'function') global.__ultraxConsoleLogger.state.onPairingCode = options.onPairingCode;
        return global.__ultraxConsoleLogger.api;
    }

    const original = { log: console.log.bind(console), warn: console.warn.bind(console), error: console.error.bind(console) };
    const state = { onPairingCode: options.onPairingCode || null };
    const { logError } = require('./errorLogger');
    const api = createConsoleLogger({
        mode: options.mode || 'runtime',
        stdout: original.log,
        stderr: original.error,
        errorSink: entry => logError(entry),
        onPairingCode: code => {
            if (typeof state.onPairingCode === 'function') state.onPairingCode(code);
        },
    });
    console.log = api.log;
    console.info = api.log;
    console.warn = api.warn;
    console.error = api.error;
    global.__ultraxConsoleLogger = { api, state };
    return api;
}

module.exports = { redactText, formatDetailedArgs, extractPairCode, isOperationalStatus, isErrorLike, shouldPersistError, formatBootBanner, createConsoleLogger, installConsoleLogger };
