'use strict';

/**
 * fontSystem.js — Unicode font styles for ULTRAX-MAJOR bot
 */

const fs   = require('fs');
const path = require('path');

const FONT_FILE = path.join(__dirname, '../data/botFont.json');

function makeMap(src, dst) {
    const s = Array.from(src), d = Array.from(dst), map = {};
    for (let i = 0; i < s.length; i++) if (d[i] !== undefined) map[s[i]] = d[i];
    return map;
}

const U = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const L = 'abcdefghijklmnopqrstuvwxyz';
const D = '0123456789';

const FONTS = {
    normal:     { label: 'Normal',      sample: 'ULTRAX-MAJOR BOT',           charMap: {} },
    bold:       { label: 'Bold',        sample: '𝐔𝐋𝐓𝐑𝐀𝐗-𝐌𝐀𝐉𝐎𝐑 𝐁𝐎𝐓',           charMap: { ...makeMap(U,'𝐀𝐁𝐂𝐃𝐄𝐅𝐆𝐇𝐈𝐉𝐊𝐋𝐌𝐍𝐎𝐏𝐐𝐑𝐒𝐓𝐔𝐕𝐖𝐗𝐘𝐙'), ...makeMap(L,'𝐚𝐛𝐜𝐝𝐞𝐟𝐠𝐡𝐢𝐣𝐤𝐥𝐦𝐧𝐨𝐩𝐪𝐫𝐬𝐭𝐮𝐯𝐰𝐱𝐲𝐳'), ...makeMap(D,'𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗') } },
    italic:     { label: 'Italic',      sample: '𝑈𝐿𝑇𝑅𝐴𝑋-𝑀𝐴𝐽𝑂𝑅 𝐵𝑂𝑇',           charMap: { ...makeMap(U,'𝐴𝐵𝐶𝐷𝐸𝐹𝐺𝐻𝐼𝐽𝐾𝐿𝑀𝑁𝑂𝑃𝑄𝑅𝑆𝑇𝑈𝑉𝑊𝑋𝑌𝑍'), ...makeMap(L,'𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧') } },
    bolditalic: { label: 'Bold Italic', sample: '𝑼𝑳𝑻𝑹𝑨𝑿-𝑴𝑨𝑱𝑶𝑹 𝑩𝑶𝑻',           charMap: { ...makeMap(U,'𝑨𝑩𝑪𝑫𝑬𝑭𝑮𝑯𝑰𝑱𝑲𝑳𝑴𝑵𝑶𝑷𝑸𝑹𝑺𝑻𝑼𝑽𝑾𝑿𝒀𝒁'), ...makeMap(L,'𝒂𝒃𝒄𝒅𝒆𝒇𝒈𝒉𝒊𝒋𝒌𝒍𝒎𝒏𝒐𝒑𝒒𝒓𝒔𝒕𝒖𝒗𝒘𝒙𝒚𝒛') } },
    script:     { label: 'Script',      sample: '𝒰ℒ𝒯ℛ𝒜𝒳-ℳ𝒜𝒥𝒪ℛ ℬ𝒪𝒯',          charMap: { ...makeMap(U,'𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵'), ...makeMap(L,'𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏') } },
    boldscript: { label: 'Bold Script', sample: '𝓤𝓛𝓣𝓡𝓐𝓧-𝓜𝓐𝓙𝓞𝓡 𝓑𝓞𝓣',          charMap: { ...makeMap(U,'𝓐𝓑𝓒𝓓𝓔𝓕𝓖𝓗𝓘𝓙𝓚𝓛𝓜𝓝𝓞𝓟𝓠𝓡𝓢𝓣𝓤𝓥𝓦𝓧𝓨𝓩'), ...makeMap(L,'𝓪𝓫𝓬𝓭𝓮𝓯𝓰𝓱𝓲𝓳𝓴𝓵𝓶𝓷𝓸𝓹𝓺𝓻𝓼𝓽𝓾𝓿𝔀𝔁𝔂𝔃') } },
    blackboard: { label: 'Blackboard',  sample: '𝕌𝕃𝕋ℝ𝔸𝕏-𝕄𝔸𝕁𝕆ℝ 𝔹𝕆𝕋',          charMap: { ...makeMap(U,'𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ'), ...makeMap(L,'𝕒𝕓𝕔𝕕𝕖𝕗𝕘𝕙𝕚𝕛𝕜𝕝𝕞𝕟𝕠𝕡𝕢𝕣𝕤𝕥𝕦𝕧𝕨𝕩𝕪𝕫'), ...makeMap(D,'𝟘𝟙𝟚𝟛𝟜𝟝𝟞𝟟𝟠𝟡') } },
    fraktur:    { label: 'Fraktur',     sample: '𝔘𝔏𝔗𝔯𝔄𝔛-𝔐𝔄𝔍𝔒𝔯 𝔅𝔒𝔗',          charMap: { ...makeMap(U,'𝔄𝔅ℭ𝔇𝔈𝔉𝔊ℌℑ𝔍𝔎𝔏𝔐𝔑𝔒𝔓𝔔ℜ𝔖𝔗𝔘𝔙𝔚𝔛𝔜ℨ'), ...makeMap(L,'𝔞𝔟𝔠𝔡𝔢𝔣𝔤𝔥𝔦𝔧𝔨𝔩𝔪𝔫𝔬𝔭𝔮𝔯𝔰𝔱𝔲𝔳𝔴𝔵𝔶𝔷') } },
    mono:       { label: 'Monospace',   sample: '𝚄𝙻𝚃𝚁𝙰𝚇-𝙼𝙰𝙹𝙾𝚁 𝙱𝙾𝚃',          charMap: { ...makeMap(U,'𝙰𝙱𝙲𝙳𝙴𝙵𝙶𝙷𝙸𝙹𝙺𝙻𝙼𝙽𝙾𝙿𝚀𝚁𝚂𝚃𝚄𝚅𝚆𝚇𝚈𝚉'), ...makeMap(L,'𝚊𝚋𝚌𝚍𝚎𝚏𝚐𝚑𝚒𝚓𝚔𝚕𝚖𝚗𝚘𝚙𝚚𝚛𝚜𝚝𝚞𝚟𝚠𝚡𝚢𝚣'), ...makeMap(D,'𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿') } },
    smallcaps:  { label: 'Small Caps',  sample: 'ultrax-major bot',           charMap: { ...makeMap(U,'abcdefghijklmnopqrstuvwxyz'), ...makeMap(L,'abcdefghijklmnopqrstuvwxyz') } },
    circled:    { label: 'Circled',     sample: 'ⓤⓛⓣⓡⓐⓧ-ⓜⓐⓙⓞⓡ ⓑⓞⓣ',          charMap: { ...makeMap(U,'ⒶⒷⒸⒹⒺⒻⒼⒽⒾⒿⓀⓁⓂⓃⓄⓅⓆⓇⓈⓉⓊⓋⓌⓍⓎⓏ'), ...makeMap(L,'ⓐⓑⓒⓓⓔⓕⓖⓗⓘⓙⓚⓛⓜⓝⓞⓟⓠⓡⓢⓣⓤⓥⓦⓧⓨⓩ'), ...makeMap(D,'⓪①②③④⑤⑥⑦⑧⑨') } },
    fullwidth:  { label: 'Fullwidth',   sample: 'ＵＬＴＲＡＸ－ＭＡＪＯＲ ＢＯＴ',        charMap: { ...makeMap(U,'ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ'), ...makeMap(L,'ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ'), ...makeMap(D,'０１２３４５６７８９') } },

    // ── Added: more real Unicode font styles ──────────────────────────────────
    sans:          { label: 'Sans-Serif',       sample: '𝖴𝖫𝖳𝖱𝖠𝖷-𝖬𝖠𝖩𝖮𝖱 𝖡𝖮𝖳', charMap: { ...makeMap(U,'𝖠𝖡𝖢𝖣𝖤𝖥𝖦𝖧𝖨𝖩𝖪𝖫𝖬𝖭𝖮𝖯𝖰𝖱𝖲𝖳𝖴𝖵𝖶𝖷𝖸𝖹'), ...makeMap(L,'𝖺𝖻𝖼𝖽𝖾𝖿𝗀𝗁𝗂𝗃𝗄𝗅𝗆𝗇𝗈𝗉𝗊𝗋𝗌𝗍𝗎𝗏𝗐𝗑𝗒𝗓'), ...makeMap(D,'𝟢𝟣𝟤𝟥𝟦𝟧𝟨𝟩𝟪𝟫') } },
    sansbold:      { label: 'Sans-Serif Bold',  sample: '𝗨𝗟𝗧𝗥𝗔𝗫-𝗠𝗔𝗝𝗢𝗥 𝗕𝗢𝗧', charMap: { ...makeMap(U,'𝗔𝗕𝗖𝗗𝗘𝗙𝗚𝗛𝗜𝗝𝗞𝗟𝗠𝗡𝗢𝗣𝗤𝗥𝗦𝗧𝗨𝗩𝗪𝗫𝗬𝗭'), ...makeMap(L,'𝗮𝗯𝗰𝗱𝗲𝗳𝗴𝗵𝗶𝗷𝗸𝗹𝗺𝗻𝗼𝗽𝗾𝗿𝘀𝘁𝘂𝘃𝘄𝘅𝘆𝘇'), ...makeMap(D,'𝟬𝟭𝟮𝟯𝟰𝟱𝟲𝟳𝟴𝟵') } },
    sansitalic:    { label: 'Sans-Serif Italic',sample: '𝘜𝘓𝘛𝘙𝘈𝘟-𝘔𝘈𝘑𝘖𝘙 𝘉𝘖𝘛', charMap: { ...makeMap(U,'𝘈𝘉𝘊𝘋𝘌𝘍𝘎𝘏𝘐𝘑𝘒𝘓𝘔𝘕𝘖𝘗𝘘𝘙𝘚𝘛𝘜𝘝𝘞𝘟𝘠𝘡'), ...makeMap(L,'𝘢𝘣𝘤𝘥𝘦𝘧𝘨𝘩𝘪𝘫𝘬𝘭𝘮𝘯𝘰𝘱𝘲𝘳𝘴𝘵𝘶𝘷𝘸𝘹𝘺𝘻') } },
    boldfraktur:   { label: 'Bold Fraktur',     sample: '𝖀𝕷𝕿𝕽𝕬𝖃-𝕸𝕬𝕵𝕺𝕽 𝕭𝕺𝕿', charMap: { ...makeMap(U,'𝕬𝕭𝕮𝕯𝕰𝕱𝕲𝕳𝕴𝕵𝕶𝕷𝕸𝕹𝕺𝕻𝕼𝕽𝕾𝕿𝖀𝖁𝖂𝖃𝖄𝖅'), ...makeMap(L,'𝖆𝖇𝖈𝖉𝖊𝖋𝖌𝖍𝖎𝖏𝖐𝖑𝖒𝖓𝖔𝖕𝖖𝖗𝖘𝖙𝖚𝖛𝖜𝖝𝖞𝖟') } },
    superscript:   { label: 'Superscript',      sample: 'ᵁᴸᵀᴿᴬX-ᴹᴬᴶᴼᴿ ᴮᴼᵀ',          charMap: {
        // Real Unicode superscript letters. X/Y/Z have no superscript
        // capital in Unicode at all (confirmed gap, not a mistake), and
        // lowercase q only exists as a very obscure/unsupported recent
        // codepoint — both fall back to their normal letter automatically.
        ...makeMap('ABCDEFGHIJKLMNOPQRSTUVW', 'ᴬᴮꟲᴰᴱꟳᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾꟴᴿ꟱ᵀᵁⱽᵂ'),
        ...makeMap('abcdefghijklmnoprstuvwxyz', 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ'),
        ...makeMap(D, '⁰¹²³⁴⁵⁶⁷⁸⁹'),
    } },
    upsidedown:    { label: 'Upside Down',      sample: 'ʇoq ɹoɾɐɯ-xɐɹʇln',                 charMap: { ...makeMap(U,'ɐqɔpǝɟɓɥıɾʞlɯuodbɹsʇnʌʍxʎz'), ...makeMap(L,'ɐqɔpǝɟɓɥıɾʞlɯuodbɹsʇnʌʍxʎz') }, reverse: true },
    strikethrough: { label: 'Strikethrough',    sample: "U̶L̶T̶R̶A̶X̶-̶M̶A̶J̶O̶R̶ B̶O̶T̶",  combiner: '\u0336' },
    underline:     { label: 'Underline',        sample: "U̲L̲T̲R̲A̲X̲-̲M̲A̲J̲O̲R̲ B̲O̲T̲",  combiner: '\u0332' },
};

function applyFont(text, fontName = 'smallcaps') {
    const font = FONTS[fontName] || FONTS.smallcaps;
    // Combiner-based fonts (underline, strikethrough) have no charMap at all —
    // must check this BEFORE the charMap early-return below, or they always
    // fall through untouched (this was a pre-existing bug: underline/
    // strikethrough never actually applied).
    if (font.combiner) return Array.from(text).map(c => c + font.combiner).join('');
    if (!font.charMap || Object.keys(font.charMap).length === 0) return text;
    let out = Array.from(text).map(c => font.charMap[c] || c).join('');
    // Genuine upside-down text needs the character order reversed too —
    // otherwise it reads as flipped glyphs in the wrong order, which
    // doesn't look upside down at all when actually read.
    if (font.reverse) out = Array.from(out).reverse().join('');
    return out;
}

function loadFontData() {
    try { if (!fs.existsSync(FONT_FILE)) return {}; return JSON.parse(fs.readFileSync(FONT_FILE, 'utf8')); }
    catch { return {}; }
}
function saveFontData(data) {
    try { fs.writeFileSync(FONT_FILE, JSON.stringify(data, null, 2)); return true; }
    catch { return false; }
}
function getCurrentFont() { return loadFontData().global || 'smallcaps'; }
function setCurrentFont(fontName) {
    if (!FONTS[fontName]) return false;
    const data = loadFontData(); data.global = fontName; return saveFontData(data);
}
// Matches things that must stay literal ASCII to keep working:
//   - URLs (http/https/www) — a stylized link is no longer a valid, clickable URL
//   - @mentions (@1234567890) — WhatsApp resolves mentions by matching the
//     literal digit string against the mentionedJid list; stylized digits
//     (e.g. bold "𝟐𝟑𝟒...") won't match anything and the tag silently breaks
const PRESERVE_PATTERN = /(https?:\/\/\S+|www\.\S+|@\d{5,15})/gi;

function styled(text) {
    const font = FONTS[getCurrentFont()] || FONTS.smallcaps;
    if (!font.charMap && !font.combiner) return text; // 'normal' — nothing to do
    // split() with a capturing group keeps the matched delimiters in the
    // result, alternating [plain, preserved, plain, preserved, ...] — so
    // even indices are always plain text and odd indices are always the
    // preserved URL/mention matches. (Not using regex.test() here since a
    // global-flag regex has stateful lastIndex that can misbehave across
    // repeated calls — index parity is simple and provably correct instead.)
    return text
        .split(PRESERVE_PATTERN)
        .map((chunk, i) => (i % 2 === 1) ? chunk : applyFont(chunk, getCurrentFont()))
        .join('');
}
function getFontList() {
    return Object.entries(FONTS).map(([key, f]) => `• *${key}* — ${f.sample}`).join('\n');
}

module.exports = { applyFont, styled, getCurrentFont, setCurrentFont, getFontList, FONTS };
