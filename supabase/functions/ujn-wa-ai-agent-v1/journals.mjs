export const sites = {
  REMUNOM: 'https://remunom.ojsbr.com/multidisciplinar',
  RJNM: 'https://jrnm.ojsbr.com/juridica',
  RSV: 'https://rsv.ojsbr.com/rsv',
  JIRRS: 'https://jirrs.org.uk/jirrs',
  NEXUS: 'https://nexussr.org.uk/nexussr',
};
const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const topics = [
  [/taxa|custeio|quanto custa|quanto (?:fica|cobram)|valor|preco|gratuit|\bapc\b/, /fees|costs|taxas|custeio|\bapc\b/],
  [/norma|format|margem|margens|espacamento|tamanho da fonte|word|docx|abnt|template|modelo|referencia|pagina|palavra|diretriz|limite de autores/, /guidelines|standards|normas|diretrizes|submissions|submissoes/],
  [/prazo|tempo|demora|avaliacao|avaliadores|pares|peer review/, /peer review|avaliacao por pares|indicadores|performance indicators/],
  [/escopo|aceitam|aceita|areas|tipos de (?:artigo|manuscrito)/, /scope|escopo|types of manuscripts|tipos de manuscritos/],
  [/indexa|qualis|impacto|issn/, /indexa|indexing|qualis|impact|issn/],
  [/frequencia|periodicidade|edicoes/, /frequency|frequencia|periodicidade/],
  [/plagio|similaridade|inteligencia artificial/, /plagiarism|plagio|generative|artificial/],
  [/etica|licenca|direitos autorais|acesso aberto|copyright/, /ethics|etica|licen|copyright|open access|acesso aberto/],
];
export function policyTopic(question) {
  const q = normalize(question);
  if (/\b(meu|minha|paguei|reembolso|estorno|pix|boleto|comprovante|fatura|recibo)\b|nota fiscal|fui cobrad|cobraram|cobranca|#\d|(?:artigo|manuscrito|protocolo)\s+\d|publicar (?:um |meu )?livro/.test(q)) return null;
  return topics.find(([match]) => match.test(q))?.[1] || null;
}
const cache = new Map();
function safe(url, base) {
  return url.origin === new URL(base).origin && (url.pathname === new URL(base).pathname || url.pathname.startsWith(new URL(base).pathname + '/')) && !url.search && !url.username && !url.password;
}
async function page(url, base, signal) {
  const hit = cache.get(url);
  if (hit && hit.until > Date.now()) return hit;
  let target = new URL(url);
  for (let i = 0; i < 4 && safe(target, base); i++) {
    const res = await fetch(target, { redirect: 'manual', signal });
    if ([301,302,303,307,308].includes(res.status)) {
      const next = res.headers.get('location');
      await res.body?.cancel();
      if (!next) break;
      target = new URL(next, target);
      continue;
    }
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) { await res.body?.cancel(); break; }
    const reader = res.body.getReader(), decoder = new TextDecoder();
    let html = '', size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 500000) { await reader.cancel(); break; }
      html += decoder.decode(value,{stream:true});
    }
    const result = {html, url:target.href, until:Date.now()+900000};
    if (cache.size >= 32) cache.delete(cache.keys().next().value);
    cache.set(url,result);
    return result;
  }
  throw Error('public_page_unavailable');
}
const plain = html => html.replace(/<(script|style|nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
export async function journalSources(journal, topic, question) {
  const base = sites[journal], signal = AbortSignal.timeout(5000);
  if (!base) return [];
  const home = await page(base,base,signal);
  const words = normalize(question).match(/[a-z]{4,}/g)?.filter(w=>!['qual','revista','como','para','quais','gostaria','sobre'].includes(w)) || [];
  const links = new Map();
  for (const m of home.html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u; try { u = new URL(m[1],home.url); } catch { continue; }
    const label = normalize(plain(m[2]));
    if (!safe(u,base) || /\/(?:article|issue|user|login|search)\b/i.test(u.pathname) || u.hash || !label) continue;
    const score = (topic?.test(label) ? 5 : 0) + (!topic ? words.filter(w=>label.includes(w)).length : 0);
    if (score && u.href !== home.url && u.href !== base) links.set(u.href,Math.max(score,links.get(u.href)||0));
  }
  const urls = [...links].sort((a,b)=>b[1]-a[1]).slice(0,2).map(([url])=>url);
  const pages = await Promise.allSettled(urls.map(async url=>{
    if (journal==="REMUNOM" && url.includes("/en/")) {
      try { return await page(url.replace("/en/","/pt_BR/"),base,signal); } catch {}
    }
    return page(url,base,signal);
  }));
  return pages.flatMap(p=>{
    if (p.status!=='fulfilled') return [];
    const {html,url}=p.value;
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || html.split(/class=["']pkp_structure_main["']/i)[1];
    const excerpt=main && plain(main).slice(0,10500);
    const blocks = main ? [...main.matchAll(/<(p|li|h[2-4])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m=>plain(m[2])).filter(s=>s.length>12&&s.length<900) : [];
    return excerpt?.length>80 ? [{url,excerpt,blocks}] : [];
  });
}
