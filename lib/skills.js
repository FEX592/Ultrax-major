'use strict';
/**
 * lib/skills.js — dynamic skill loading for the chatbot's command knowledge.
 *
 * Each file in skills/ documents ONE command: syntax, rules, examples. This
 * replaces the old design where every single command's full documentation
 * was hardcoded inline in buildSystemPrompt() (chatbot.js) and sent on
 * EVERY message regardless of relevance — which both bloated every request
 * and buried the personality under a wall of command syntax.
 *
 * Same pre-fetch pattern already used for search/recall elsewhere in this
 * codebase: matching happens BEFORE the single AI call, not something the
 * model asks for mid-reply (a {loadskill} command would only execute AFTER
 * a reply is already sent — no use in the same turn).
 *
 * THIS IS A KNOWLEDGE GATE, NOT THE SECURITY BOUNDARY. Skills control what
 * the model is TOLD ABOUT this turn — they do not change what's actually
 * allowed to execute. COMMAND_REGISTRY / executeChatbotCommand in
 * chatbot.js remain the real, unconditional whitelist, completely
 * unaffected by this file. Even if a skill were somehow missing or this
 * whole module failed to load, an unrecognized {command} still can't
 * execute anything — that check happens independently, downstream, on the
 * actual command name, not on whether a skill mentioned it.
 *
 * Two tiers now: getSkillsIndex() is ALWAYS injected — just each skill's
 * one-line heading, so the model always knows its full ability list exists,
 * even for a message whose phrasing doesn't hit any trigger word. Full
 * syntax/rules/examples (getSkillsContext()) still only loads when a
 * trigger matches — that part of the original design holds: dumping full
 * documentation for all 16 skills on every turn would still bloat every
 * request and bury the personality under a wall of syntax. The index fixes
 * the actual bug (false "I can't do that" when a skill just wasn't
 * triggered) without bringing back that bloat.
 *
 * Trade-off worth knowing: this is keyword-based, same as SEARCH_CUES
 * elsewhere in this codebase. A request phrased in an unusual way that
 * doesn't hit any trigger word will genuinely get no skill loaded, even if
 * a command existed that could have helped. Triggers are kept generous on
 * purpose to minimize this, but it's not perfect coverage — it's a
 * deliberate trade for keeping normal conversation turns free of an entire
 * command manual.
 */

const fs = require('fs');
const path = require('path');

const SKILLS_DIR = path.join(__dirname, '..', 'skills');

let _cache = null; // [{ name, triggers: RegExp, content: string }]

function parseSkillFile(raw, filename) {
    const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
    if (!match) {
        console.log('[Skills] ' + filename + ' has no frontmatter (expected a --- triggers: ... --- block at the top) — skipped');
        return null;
    }
    const [, frontmatter, body] = match;
    const triggersLine = frontmatter.split('\n').find(l => l.trim().toLowerCase().startsWith('triggers:'));
    if (!triggersLine) {
        console.log('[Skills] ' + filename + ' has frontmatter but no "triggers:" line — skipped');
        return null;
    }
    const words = triggersLine
        .slice(triggersLine.indexOf(':') + 1)
        .split(',')
        .map(w => w.trim())
        .filter(Boolean);
    if (!words.length) {
        console.log('[Skills] ' + filename + ' has an empty "triggers:" line — skipped');
        return null;
    }
    // Each trigger phrase is escaped and OR'd together — same simple
    // literal-keyword approach as SEARCH_CUES elsewhere in this codebase.
    // Multi-word triggers (e.g. "how do you say") match as a literal
    // phrase, not word-by-word.
    const escaped = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const triggers = new RegExp('\\b(' + escaped.join('|') + ')\\b', 'i');
    return { triggers, content: body.trim() };
}

function loadSkills() {
    if (_cache) return _cache;
    _cache = [];

    if (!fs.existsSync(SKILLS_DIR)) {
        console.log('[Skills] No skills/ directory found at ' + SKILLS_DIR + ' — the bot will have zero command abilities until one exists.');
        return _cache;
    }

    const files = fs.readdirSync(SKILLS_DIR).filter(f => f.endsWith('.md'));
    for (const file of files) {
        const raw = fs.readFileSync(path.join(SKILLS_DIR, file), 'utf8');
        const parsed = parseSkillFile(raw, file);
        if (!parsed) continue;
        _cache.push({
            name: file.replace(/\.md$/, ''),
            triggers: parsed.triggers,
            content: parsed.content,
        });
    }

    console.log('[Skills] Loaded ' + _cache.length + ' skill(s): ' + _cache.map(s => s.name).join(', '));
    return _cache;
}

function getRelevantSkills(userMessage) {
    const skills = loadSkills();
    return skills.filter(s => s.triggers.test(userMessage));
}

// Cheap, always-on summary of EVERY ability that exists — just the heading
// line each skill file already has (`# {command} — one-line description`),
// not the full syntax/rules/examples body. This is what fixes the "I can't
// do that" false negative: without this, a message whose phrasing doesn't
// hit any trigger word gets getSkillsContext() === null, and the model
// (correctly, per its instructions at the time) had no idea the ability
// even existed, so it denied having it. Now it always knows the full list
// of what it CAN do — full syntax for a specific one still only loads when
// triggered (that part of the design is unchanged and still worth keeping:
// syntax/rules/examples for all 16 skills is ~2-3x the size of just the
// headings, and most of it is irrelevant on any given turn).
function getSkillsIndex(label) {
    label = label || '[Skills]';
    const skills = loadSkills();
    if (!skills.length) return null;

    const lines = skills.map(s => {
        const heading = s.content.split('\n')[0].trim();
        // Strip the leading "# " so it reads as a plain list item.
        return '- ' + heading.replace(/^#+\s*/, '');
    });

    return 'YOUR FULL ABILITY LIST (always visible, every message) — these commands genuinely exist ' +
        'and you genuinely have them, regardless of whether their detailed syntax is loaded below this ' +
        'turn:\n\n' + lines.join('\n') + '\n\n' +
        'If a request matches one of these, you HAVE that ability — never say you can\'t do it. If its ' +
        'full syntax isn\'t loaded in AVAILABLE ABILITIES this turn (see below, only appears when relevant), ' +
        'don\'t guess at exact syntax from memory — instead say what you\'re about to do and go with the ' +
        'most natural form of the command, or ask the one clarifying detail you\'re missing. Reserve "I ' +
        'can\'t do that" for requests that genuinely match NOTHING on this list.';
}

// Returns a ready-to-inject system message string, or null if nothing
// matched. label matches the console-log convention used by the other
// pre-fetch context builders (getRecallContext, getSearchContext).
function getSkillsContext(userMessage, label) {
    label = label || '[Skills]';
    const matched = getRelevantSkills(userMessage);
    if (!matched.length) return null;

    console.log(label + ' 🧩 Loaded: ' + matched.map(s => s.name).join(', '));

    return 'DETAILED SYNTAX for the abilities relevant to this specific message (see YOUR FULL ABILITY ' +
        'LIST above for everything else you can do — this section is just the exact syntax/rules for the ' +
        'ones that matter right now):\n\n' +
        matched.map(s => s.content).join('\n\n---\n\n');
}

// Clears the cache so the next loadSkills() call re-reads from disk —
// useful if you add/edit a skill file without restarting the whole bot.
function reloadSkills() {
    _cache = null;
    return loadSkills();
}

module.exports = { getSkillsContext, getSkillsIndex, getRelevantSkills, loadSkills, reloadSkills };
