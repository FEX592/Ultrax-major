'use strict';

/**
 * Natural Language Command Resolver for ultrax-major bot
 * When a message starts with "Major", scans for keywords and returns the
 * best-matching dot-command string for the existing switch handler.
 */

const LANGUAGES = [
    'english','french','spanish','portuguese','arabic','hausa','yoruba','igbo',
    'pidgin','swahili','german','italian','russian','chinese','japanese','korean',
    'hindi','urdu','turkish','dutch','greek','polish','swedish','norwegian',
    'danish','finnish','romanian','hungarian','czech','vietnamese','thai',
    'indonesian','malay','tagalog','bengali','punjabi','tamil','telugu',
];

function detectLanguages(text) {
    const found = [];
    const lower = text.toLowerCase();
    for (const lang of LANGUAGES) {
        if (lower.includes(lang) && !found.includes(lang)) found.push(lang);
    }
    return found;
}

const PROFILES = [
    { keywords: ['menu','help','commands','what can you do','list'], priority:10, resolve:()=>'.menu' },
    { keywords: ['download menu','downloader menu','download commands'], priority:11, resolve:()=>'.downloader' },
    { keywords: ['fun menu','fun commands'], priority:11, resolve:()=>'.funmenu' },
    { keywords: ['game menu','game commands'], priority:11, resolve:()=>'.gamemenu' },
    { keywords: ['group menu','group commands','admin menu','admin commands'], priority:11, resolve:()=>'.adminmenu' },
    { keywords: ['image menu','image commands','photo menu'], priority:11, resolve:()=>'.imagemenu' },
    { keywords: ['ai menu','ai commands'], priority:11, resolve:()=>'.aimenu' },
    { keywords: ['text menu','text commands'], priority:11, resolve:()=>'.textmenu' },
    { keywords: ['owner menu','owner commands'], priority:11, resolve:()=>'.ownermenu' },
    { keywords: ['ping','speed','response time','are you alive','alive'], priority:10, resolve:(b)=>b.includes('alive')?'.alive':'.ping' },
    { keywords: ['play','song','music','audio','download song','get song'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:play|song|music|audio|download song|get song)\s+(.+)/i);
        const name=m?m[1].trim():raw.replace(/play|song|music|audio/gi,'').trim();
        return name?`.song ${name}`:'.song';
    }},
    { keywords: ['video','download video','youtube video','ytmp4'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:video|download video|youtube video|ytmp4)\s+(.+)/i);
        return m?`.ytmp4 ${m[1].trim()}`:'.ytmp4';
    }},
    { keywords: ['tiktok','tik tok','tt download'], priority:10, resolve:(b,r)=>{
        const u=r.match(/https?:\/\/[^\s]+tiktok[^\s]*/i);
        return u?`.tiktok ${u[0]}`:'.tiktok';
    }},
    { keywords: ['instagram','ig download','insta'], priority:10, resolve:(b,r)=>{
        const u=r.match(/https?:\/\/[^\s]*(instagram|instagr)[^\s]*/i);
        return u?`.ig ${u[0]}`:'.ig';
    }},
    { keywords: ['sticker','make sticker','create sticker','convert sticker'], priority:10, resolve:(b,r)=>{
        if(b.includes('steal')||b.includes('take')) return '.steal';
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:sticker)\s+(.+)/i);
        if(m&&!/^(this|it|the|a)$/i.test(m[1].trim())) return `.attp ${m[1].trim()}`;
        return '.s';
    }},
    { keywords: ['translate','translation','trt','convert language','to french','to english','to spanish','to arabic','to hausa','to yoruba','in french','in english'], priority:10, resolve:(b,r)=>{
        const langs=detectLanguages(b);
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:translate|trt)\s+(.+)/i);
        const txt=m?m[1].trim():'';
        if(langs.length>=1) return txt?`.trt ${langs[langs.length-1]}\n${txt}`:`.trt ${langs[langs.length-1]}`;
        return txt?`.trt en\n${txt}`:'.trt';
    }},
    { keywords: ['text to speech','tts','read this','say this','speak this','voice'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:text to speech|tts|read|say|speak)\s+(.+)/i);
        return m?`.tts ${m[1].trim()}`:'.tts';
    }},
    { keywords: ['weather','temperature','forecast','climate'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:weather|temperature|forecast|climate)\s+(?:in|at|for|of)?\s*(.+)/i);
        return m?`.weather ${m[1].trim()}`:'.weather';
    }},
    { keywords: ['profile picture','profile pic','dp','pfp','display picture','pp','set pp','get pp','change pp'], priority:10, resolve:(b)=>{
        const grp=b.includes('group')||b.includes('gpp');
        if(b.includes('get')||b.includes('show')||b.includes('see')||b.includes('view')) return grp?'.getgpp':'.getpp';
        return grp?'.setgpp':'.setpp';
    }},
    { keywords: ['kick','remove user','remove member','boot'], priority:10, resolve:(b,r)=>{ const m=r.match(/@\d+/); return m?`.kick ${m[0]}`:'.kick'; }},
    { keywords: ['promote','make admin','give admin'], priority:10, resolve:(b,r)=>{ const m=r.match(/@\d+/); return m?`.promote ${m[0]}`:'.promote'; }},
    { keywords: ['demote','remove admin','take admin'], priority:10, resolve:(b,r)=>{ const m=r.match(/@\d+/); return m?`.demote ${m[0]}`:'.demote'; }},
    { keywords: ['tag all','tagall','tag everyone','mention all','mention everyone','notify everyone'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:tag all|tagall|tag everyone|mention all|mention everyone|notify everyone)[,\s]*(.*)/i);
        return m&&m[1]?`.tagall ${m[1].trim()}`:'.tagall';
    }},
    { keywords: ['mute group','mute chat','silence group','lock group'], priority:10, resolve:()=>'.mute' },
    { keywords: ['unmute group','unmute chat','unlock group','open group'], priority:10, resolve:()=>'.unmute' },
    { keywords: ['group name','rename group','change group name','set group name'], priority:10, resolve:(b,r)=>{
        const m=r.match(/(?:rename group|group name|change group name|set group name)[,\s]*(to\s+)?(.+)/i);
        return m?`.setgname ${m[2].trim()}`:'.setgname';
    }},
    { keywords: ['group description','group desc','set description','change description'], priority:10, resolve:(b,r)=>{
        const m=r.match(/(?:group description|group desc|set description|change description)[,\s]*(to\s+)?(.+)/i);
        return m?`.setgdesc ${m[2].trim()}`:'.setgdesc';
    }},
    { keywords: ['group link','invite link','group invite'], priority:10, resolve:()=>'.grouplink' },
    { keywords: ['group info','group details'], priority:10, resolve:()=>'.groupinfo' },
    { keywords: ['auto status','autostatus','auto-status'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')||b.includes('stop')) return '.autostatus off';
        return '.autostatus on';
    }},
    { keywords: ['auto read','autoread','read messages'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')) return '.autoread off';
        return '.autoread on';
    }},
    { keywords: ['auto typing','autotyping','typing indicator'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')) return '.autotyping off';
        return '.autotyping on';
    }},
    { keywords: ['chatbot','chat bot','enable chatbot','disable chatbot'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')) return '.chatbot off';
        return '.chatbot on';
    }},
    { keywords: ['antilink','anti link','block links','no links'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')) return '.antilink off';
        return '.antilink on';
    }},
    { keywords: ['antibadword','anti bad word','bad word filter','profanity filter'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')) return '.antibadword off';
        return '.antibadword on';
    }},
    { keywords: ['settings','bot settings','configuration'], priority:10, resolve:()=>'.settings' },
    { keywords: ['private mode','public mode','custom mode','set mode','bot mode'], priority:10, resolve:(b)=>{
        if(b.includes('public')) return '.mode public';
        if(b.includes('private')) return '.mode private';
        if(b.includes('custom')) return '.mode c';
        return '.mode';
    }},
    { keywords: ['set prefix','change prefix','prefix'], priority:10, resolve:(b,r)=>{
        const m=r.match(/(?:set prefix|change prefix|prefix)[,\s]+(to\s+)?(\S+)/i);
        return m?`.setprefix ${m[2].trim()}`:'.setprefix';
    }},
    { keywords: ['screenshot','take screenshot','capture website'], priority:10, resolve:(b,r)=>{
        const u=r.match(/https?:\/\/[^\s]+/);
        return u?`.ss ${u[0]}`:'.ss';
    }},
    { keywords: ['lyrics','song lyrics','get lyrics'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:lyrics|song lyrics|get lyrics)\s+(?:of|for)?\s*(.+)/i);
        return m?`.lyrics ${m[1].trim()}`:'.lyrics';
    }},
    { keywords: ['spotify','spotify search'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:spotify|find on spotify)\s+(.+)/i);
        return m?`.spotify ${m[1].trim()}`:'.spotify';
    }},
    { keywords: ['joke','tell me a joke','funny'], priority:10, resolve:()=>'.joke' },
    { keywords: ['quote','give me a quote','motivational quote'], priority:10, resolve:()=>'.quote' },
    { keywords: ['fact','random fact','tell me a fact'], priority:10, resolve:()=>'.fact' },
    { keywords: ['meme','send meme','funny meme'], priority:10, resolve:()=>'.meme' },
    { keywords: ['gif','send gif'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:gif|send gif)\s+(.+)/i);
        return m?`.gif ${m[1].trim()}`:'.gif';
    }},
    { keywords: ['trivia','quiz','play trivia'], priority:10, resolve:()=>'.trivia' },
    { keywords: ['hangman','play hangman'], priority:10, resolve:()=>'.hangman' },
    { keywords: ['tictactoe','tic tac toe','play tictactoe'], priority:10, resolve:()=>'.tictactoe' },
    { keywords: ['color race','colorrace','colour race','play color race'], priority:11, resolve:()=>'.colorrace' },
    { keywords: ['treasure hunt','treasurehunt','play treasure hunt'], priority:11, resolve:()=>'.treasurehunt' },
    { keywords: ['reset scores','resetscores','clear scores','reset trivia scores'], priority:11, resolve:()=>'.resetscores' },
    { keywords: ['imagine','generate image','create image','ai image','draw'], priority:10, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:imagine|generate image|create image|ai image|draw)[,\s]+(.+)/i);
        return m?`.imagine ${m[1].trim()}`:'.imagine';
    }},
    { keywords: ['remove background','remove bg','removebg','no background'], priority:10, resolve:()=>'.removebg' },
    { keywords: ['url shorten','shorten url','shorten link'], priority:10, resolve:(b,r)=>{
        const u=r.match(/https?:\/\/[^\s]+/);
        return u?`.url ${u[0]}`:'.url';
    }},
    { keywords: ['sudo','add sudo','remove sudo'], priority:10, resolve:(b,r)=>{
        const m=r.match(/@\d+/);
        if(b.includes('remove')||b.includes('delete')) return m?`.sudo remove ${m[0]}`:'.sudo';
        return m?`.sudo add ${m[0]}`:'.sudo';
    }},
    { keywords: ['owner','who owns you','who made you'], priority:10, resolve:()=>'.owner' },
    { keywords: ['clear tmp','cleartmp','clear temp','clear cache'], priority:10, resolve:()=>'.cleartmp' },
    { keywords: ['antidelete','anti delete','recover deleted'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')) return '.antidelete off';
        return '.antidelete on';
    }},
    { keywords: ['anticall','anti call','block calls'], priority:10, resolve:(b)=>{
        if(b.includes('off')||b.includes('disable')) return '.anticall off';
        return '.anticall on';
    }},
    { keywords: ['viewonce','view once','see view once','open view once'], priority:10, resolve:()=>'.vv' },
    { keywords: ['save message','save this','forward to me'], priority:10, resolve:()=>'.save' },
    { keywords: ['news','latest news','today news'], priority:10, resolve:()=>'.news' },
    { keywords: ['get bot','getbot','download bot','bot file','bot link'], priority:11, resolve:()=>'.getbot' },
    { keywords: ['group status','groupstatus','post status to group','send group status'], priority:11, resolve:(b,r)=>{
        const raw=r.replace(/^major[,\s]*/i,'').trim();
        const m=raw.match(/(?:group status|groupstatus|post status|send group status)[,\s]*(.*)/i);
        return m&&m[1]?`.groupstatus ${m[1].trim()}`:'.groupstatus';
    }},
];

function isMajorTrigger(msg) {
    return /^major[\s,!?]*/i.test(msg.trimStart());
}

function resolveNaturalLanguage(userMessage, rawText) {
    if (!isMajorTrigger(userMessage)) return null;
    const body    = userMessage.replace(/^major[\s,!?]*/i, '').trim();
    const rawBody = (rawText || userMessage).replace(/^major[\s,!?]*/i, '').trim();
    if (!body) return null;

    let bestMatch = null, bestPriority = -1, bestScore = 0;
    for (const p of PROFILES) {
        let score = 0;
        for (const kw of p.keywords) { if (body.includes(kw.toLowerCase())) score++; }
        if (score > 0 && (score > bestScore || (score === bestScore && p.priority > bestPriority))) {
            bestMatch = p; bestPriority = p.priority; bestScore = score;
        }
    }
    if (!bestMatch) return null;
    try { return bestMatch.resolve(body, rawBody) || null; } catch { return null; }
}

module.exports = { resolveNaturalLanguage, isMajorTrigger };
