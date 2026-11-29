'use strict';

/**
 * Parse a deliberately invoked no-prefix command.
 *
 * With no prefix configured, recognized commands may use ordinary
 * space-separated arguments (for example, `play a song`). The command name
 * must still be in the active command registry; unknown chat text is ignored.
 */
function parseNoPrefixCommand(text, knownCommands) {
    const source = String(text || '').trim();
    if (!source || !(knownCommands instanceof Set)) return null;

    const dotted = /^\.([a-z0-9_-]+)(?:\s+(.*))?$/i.exec(source);
    const spaced = /^([a-z0-9_-]+)(?:\s+(.*))?$/i.exec(source);
    const explicit = /^([a-z0-9_-]+):(?:\s*(.*))?$/i.exec(source);
    const match = dotted || explicit || spaced;
    if (!match) return null;

    const command = `.${match[1].toLowerCase()}`;
    if (!knownCommands.has(command)) return null;

    const args = dotted?.[2]
        ? dotted[2].trim()
        : explicit?.[2]
            ? explicit[2].trim()
            : spaced?.[2]
                ? spaced[2].trim()
                : '';
    return {
        command,
        args,
        normalized: args ? `${command} ${args}` : command,
    };
}

module.exports = { parseNoPrefixCommand };
