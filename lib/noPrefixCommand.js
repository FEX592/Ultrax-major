'use strict';

/**
 * Parse a deliberately invoked no-prefix command.
 *
 * Bare known commands (for example, `menu`) remain available. Commands with
 * arguments require an explicit colon (for example, `play: a song`) so normal
 * chat such as `play football later` is not accidentally treated as a command.
 * `setprefix <value>` is the one space-argument exception so the owner can
 * use the requested `setprefix null` syntax after removing the prefix.
 */
function parseNoPrefixCommand(text, knownCommands) {
    const source = String(text || '').trim();
    if (!source || !(knownCommands instanceof Set)) return null;

    const dotted = /^\.([a-z0-9_-]+)(?:\s+(.*))?$/i.exec(source);
    const explicit = /^([a-z0-9_-]+):(?:\s*(.*))?$/i.exec(source);
    const plainSetPrefix = /^setprefix\s+(.+)$/i.exec(source);
    const bare = /^([a-z0-9_-]+)$/i.exec(source);

    let name;
    let args = '';
    if (dotted) {
        name = dotted[1];
        args = dotted[2] ? dotted[2].trim() : '';
    } else if (explicit) {
        name = explicit[1];
        args = explicit[2] ? explicit[2].trim() : '';
    } else if (plainSetPrefix) {
        name = 'setprefix';
        args = plainSetPrefix[1].trim();
    } else if (bare) {
        name = bare[1];
    } else {
        return null;
    }

    const command = `.${name.toLowerCase()}`;
    if (!knownCommands.has(command)) return null;
    return {
        command,
        args,
        normalized: args ? `${command} ${args}` : command,
    };
}

module.exports = { parseNoPrefixCommand };
