/**
 * Agent H: resilient keyless translation. Races several free providers with short timeouts and
 * falls back to a tiny built-in phrase dictionary so a short common phrase never comes back empty.
 */

const UA = { 'User-Agent': 'PramanDesk/2.0 (+https://praman-desk-live.vercel.app)' };
const PROVIDER_MS = 2600;
const BAD_MYMEMORY = /QUERY LENGTH LIMIT|INVALID LANGUAGE PAIR|SELECT TWO DISTINCT LANGUAGES|MYMEMORY WARNING|PLEASE SELECT/i;

async function viaGoogle(text, sl, tl) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(PROVIDER_MS) });
  if (!r.ok) throw new Error(`google ${r.status}`);
  const j = await r.json();
  const out = Array.isArray(j?.[0]) ? j[0].map(seg => (Array.isArray(seg) ? seg[0] || '' : '')).join('').trim() : '';
  if (!out) throw new Error('google empty');
  return { text: out, source: 'Google Translate (gtx)' };
}

async function viaMyMemory(text, sl, tl) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(sl)}|${encodeURIComponent(tl)}`;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(PROVIDER_MS) });
  if (!r.ok) throw new Error(`mymemory ${r.status}`);
  const j = await r.json();
  let out = String(j?.responseData?.translatedText || '').trim();
  if (!text.includes('/') && /^[^/]+\/[^/]+$/.test(out)) out = out.split('/')[0].trim();
  if (!out || BAD_MYMEMORY.test(out)) throw new Error('mymemory empty');
  return { text: out, source: 'MyMemory Translation API' };
}

function lingva(host) {
  return async (text, sl, tl) => {
    const r = await fetch(`https://${host}/api/v1/${encodeURIComponent(sl)}/${encodeURIComponent(tl)}/${encodeURIComponent(text)}`, { headers: UA, signal: AbortSignal.timeout(PROVIDER_MS) });
    if (!r.ok) throw new Error(`${host} ${r.status}`);
    const j = await r.json();
    const out = String(j?.translation || '').trim();
    if (!out) throw new Error(`${host} empty`);
    return { text: out, source: `Lingva (${host})` };
  };
}

const PROVIDERS = [
  { name: 'google', rank: 0, fn: viaGoogle },
  { name: 'mymemory', rank: 1, fn: viaMyMemory },
  { name: 'lingva.ml', rank: 2, fn: lingva('lingva.ml') },
  { name: 'lingva.lunar.icu', rank: 3, fn: lingva('lingva.lunar.icu') }
];

// Very common short phrases (English source) used only when every provider fails.
const PHRASES = {
  "i'm hungry": { fr: "J'ai faim", es: 'Tengo hambre', de: 'Ich habe Hunger', it: 'Ho fame', pt: 'Estou com fome', nl: 'Ik heb honger' },
  'i am hungry': { fr: "J'ai faim", es: 'Tengo hambre', de: 'Ich habe Hunger', it: 'Ho fame', pt: 'Estou com fome', nl: 'Ik heb honger' },
  'hello': { fr: 'Bonjour', es: 'Hola', de: 'Hallo', it: 'Ciao', pt: 'Olá', nl: 'Hallo', ru: 'Привет', ja: 'こんにちは', zh: '你好', ko: '안녕하세요', ar: 'مرحبا', hi: 'नमस्ते' },
  'good morning': { fr: 'Bonjour', es: 'Buenos días', de: 'Guten Morgen', it: 'Buongiorno', pt: 'Bom dia', nl: 'Goedemorgen', ru: 'Доброе утро', ja: 'おはようございます', zh: '早上好', ko: '좋은 아침', ar: 'صباح الخير', hi: 'सुप्रभात' },
  'good night': { fr: 'Bonne nuit', es: 'Buenas noches', de: 'Gute Nacht', it: 'Buonanotte', pt: 'Boa noite', nl: 'Welterusten', ru: 'Спокойной ночи', ja: 'おやすみなさい', zh: '晚安', ko: '안녕히 주무세요', ar: 'تصبح على خير', hi: 'शुभ रात्रि' },
  'thank you': { fr: 'Merci', es: 'Gracias', de: 'Danke', it: 'Grazie', pt: 'Obrigado', nl: 'Dank je', ru: 'Спасибо', ja: 'ありがとう', zh: '谢谢', ko: '감사합니다', ar: 'شكرا', hi: 'धन्यवाद' },
  'thanks': { fr: 'Merci', es: 'Gracias', de: 'Danke', it: 'Grazie', pt: 'Obrigado', nl: 'Bedankt' },
  'please': { fr: "S'il vous plaît", es: 'Por favor', de: 'Bitte', it: 'Per favore', pt: 'Por favor', nl: 'Alsjeblieft' },
  'goodbye': { fr: 'Au revoir', es: 'Adiós', de: 'Auf Wiedersehen', it: 'Arrivederci', pt: 'Adeus', nl: 'Tot ziens', ru: 'До свидания', ja: 'さようなら', zh: '再见', ko: '안녕히 가세요', ar: 'مع السلامة', hi: 'अलविदा' },
  'yes': { fr: 'Oui', es: 'Sí', de: 'Ja', it: 'Sì', pt: 'Sim', nl: 'Ja' },
  'no': { fr: 'Non', es: 'No', de: 'Nein', it: 'No', pt: 'Não', nl: 'Nee' },
  'how are you': { fr: 'Comment allez-vous ?', es: '¿Cómo estás?', de: 'Wie geht es dir?', it: 'Come stai?', pt: 'Como você está?', nl: 'Hoe gaat het met je?' },
  'how are you?': { fr: 'Comment allez-vous ?', es: '¿Cómo estás?', de: 'Wie geht es dir?', it: 'Come stai?', pt: 'Como você está?', nl: 'Hoe gaat het met je?' },
  'i love you': { fr: "Je t'aime", es: 'Te quiero', de: 'Ich liebe dich', it: 'Ti amo', pt: 'Eu te amo', nl: 'Ik hou van je' },
  "i'm thirsty": { fr: "J'ai soif", es: 'Tengo sed', de: 'Ich habe Durst', it: 'Ho sete', pt: 'Estou com sede', nl: 'Ik heb dorst' },
  "i'm tired": { fr: 'Je suis fatigué', es: 'Estoy cansado', de: 'Ich bin müde', it: 'Sono stanco', pt: 'Estou cansado', nl: 'Ik ben moe' },
  "i don't know": { fr: 'Je ne sais pas', es: 'No lo sé', de: 'Ich weiß nicht', it: 'Non lo so', pt: 'Eu não sei', nl: 'Ik weet het niet' },
  'where is the bathroom': { fr: 'Où sont les toilettes ?', es: '¿Dónde está el baño?', de: 'Wo ist die Toilette?', it: "Dov'è il bagno?", pt: 'Onde fica o banheiro?', nl: 'Waar is het toilet?' },
  'where is the bathroom?': { fr: 'Où sont les toilettes ?', es: '¿Dónde está el baño?', de: 'Wo ist die Toilette?', it: "Dov'è il bagno?", pt: 'Onde fica o banheiro?', nl: 'Waar is het toilet?' },
  'excuse me': { fr: 'Excusez-moi', es: 'Disculpe', de: 'Entschuldigung', it: 'Mi scusi', pt: 'Com licença', nl: 'Pardon' },
  'sorry': { fr: 'Désolé', es: 'Lo siento', de: 'Entschuldigung', it: 'Scusa', pt: 'Desculpe', nl: 'Sorry' },
  'welcome': { fr: 'Bienvenue', es: 'Bienvenido', de: 'Willkommen', it: 'Benvenuto', pt: 'Bem-vindo', nl: 'Welkom' },
  'good evening': { fr: 'Bonsoir', es: 'Buenas tardes', de: 'Guten Abend', it: 'Buonasera', pt: 'Boa noite', nl: 'Goedenavond' },
  'i need help': { fr: "J'ai besoin d'aide", es: 'Necesito ayuda', de: 'Ich brauche Hilfe', it: 'Ho bisogno di aiuto', pt: 'Preciso de ajuda', nl: 'Ik heb hulp nodig' },
  'help': { fr: 'Aide', es: 'Ayuda', de: 'Hilfe', it: 'Aiuto', pt: 'Ajuda', nl: 'Hulp' }
};

export function lookupPhrase(text, sl, tl) {
  if (sl !== 'en') return null;
  const key = String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/[.!]+$/, '').replace(/\s+/g, ' ').trim();
  return PHRASES[key]?.[tl] || null;
}

function raceProviders(clipped, sl, tl) {
  return new Promise(resolve => {
    let pending = PROVIDERS.length;
    let best = null;
    let graceTimer = null;
    let done = false;
    const finish = () => { if (done) return; done = true; if (graceTimer) clearTimeout(graceTimer); resolve(best); };
    for (const p of PROVIDERS) {
      p.fn(clipped, sl, tl).then(out => {
        if (!best || p.rank < best.rank) best = { ...out, rank: p.rank };
        if (best.rank === 0) return finish();
        if (!graceTimer) graceTimer = setTimeout(finish, 600);
      }).catch(() => {}).finally(() => { if (--pending === 0) finish(); });
    }
    setTimeout(finish, PROVIDER_MS + 300);
  });
}

/**
 * Race providers; prefer Google, then MyMemory, then Lingva. Returns {text, source} or null.
 */
export async function translateWithFallbacks(text, sl, tl) {
  const clipped = String(text || '').slice(0, 500);
  if (!clipped) return null;
  let result = await raceProviders(clipped, sl, tl);
  // one retry for cold DNS / transient failures, unless the phrase dictionary can already answer
  if (!result && !lookupPhrase(clipped, sl, tl)) result = await raceProviders(clipped, sl, tl);
  if (result) {
    let out = result.text;
    if (/^[A-Z]/.test(clipped) && /^\p{Ll}/u.test(out)) out = out[0].toLocaleUpperCase() + out.slice(1);
    return { text: out, source: result.source };
  }
  const dict = lookupPhrase(clipped, sl, tl);
  return dict ? { text: dict, source: 'Praman built-in phrase dictionary' } : null;
}
