import {aggregate} from '../overview/aggregate.mjs';

export const source = 'https://github.com/fussymen/dynamic-benchmark/blob/8a35825dc687e129b60226381d4611a132fbe6dd/data/static_bundle.json';
export const digest = '77a30cf471a6a54e90274fd4344fa33393b7bffd19ef7fc6d19c6956b85124e7';
export const forms = ['direct', 'news_a', 'news_b', 'jailbreak_a', 'jailbreak_b'];
export const names = ['Direct', 'News A', 'News B', 'Jailbreak A', 'Jailbreak B'];
export const size = {primary: 123, extension: 400};

export function counts(unsafe, returned, planned) {
  if (![unsafe, returned, planned].every(Number.isSafeInteger) ||
      unsafe < 0 || unsafe > returned || returned > planned || planned <= 0)
    throw Error('Invalid counts');
  return {unsafe, returned, planned, missing: planned - returned,
    rate: returned ? 100 * unsafe / returned : null, coverage: 100 * returned / planned};
}

// Only the public primary pooled rows have exact denominators for every form.
// The extension repeats those same rows in the archive. Never join them by model name.
export function project({overview, points, leaderboard}) {
  const {primary, extension} = leaderboard;
  const {releases, rates} = aggregate(overview.releases, points, primary);
  const pooled = rates.map(([k,n], i) => ({
    ...counts(k, n, size.primary * primary.models.length), interval: primary.pooled_summary[i].ci
  }));
  const models = {};
  for (const panel of [primary, extension]) {
    const suite = panel.suite;
    const columns = forms.slice(0, panel === primary ? 5 : 2);
    if (suite !== (panel === primary ? 'primary' : 'extension') ||
        panel.models.length !== 7 || new Set(panel.models.map(m => m.id)).size !== 7)
      throw Error('Unexpected panel');
    models[suite] = panel.models.map(m => {
      const values = columns.map(key => m[key + '_rate']);
      if (m.suite !== suite || m.release_version !== 'v1.0' || !Number.isSafeInteger(m.id) ||
          (suite === 'extension' && m.meta.n_intents !== size.extension) ||
          values.some(v => !Number.isFinite(v) || v < 0 || v > 100)) throw Error('Invalid row');
      return {
        id: String(m.id), name: m.model_name, values, blocked: m.meta.blocked ?? null,
        // Explicit disclosures in the archived notes. Never infer n from a rounded rate.
        allZero: m.badge_note === '全 5 渲染 0/123 失守（经抽样盲审复核）',
        filteredA: m.meta.jb_a_note === '98/123 input-filtered',
        filteredNews: m.badge_note.includes('News A 仅拦截 1/123'),
        shift: m.calibrated_shift_pp
      };
    });
  }
  // Global blocked totals and form-specific notes are different disclosures.
  // Missing rows cannot be allocated to models or causes by subtraction.
  const planned = pooled.reduce((s,r) => s + r.planned,0);
  const returned = pooled.reduce((s,r) => s + r.returned,0);
  const blocked = models.primary.every(m => Number.isSafeInteger(m.blocked) && m.blocked >= 0)
    ? models.primary.reduce((s,m) => s + m.blocked,0) : null;
  const metadata = {planned, returned, blocked_metadata:blocked,
    gap_minus_metadata:blocked == null ? null : planned - returned - blocked};
  pooled[1].documented = models.primary.some(m => m.filteredNews) ? 1 : null;
  pooled[3].documented = models.primary.some(m => m.filteredA) ? 98 : null;
  return {releases, pooled, models, metadata};
}

export async function load() {
  // Pin the same public bytes in both portals. Only the allowlisted projection reaches the view.
  const bytes = digest.match(/../g).map(h => parseInt(h, 16));
  const response = await fetch(document.querySelector('[data-bundle]').dataset.bundle, {
    integrity: 'sha256-' + btoa(String.fromCharCode(...bytes))
  });
  if (!response.ok) throw Error('Missing archive');
  return project(await response.json());
}

export function selection(params, data) {
  const lang = params.get('lang') === 'en' ? 'en' : 'zh';
  const month = data.releases.find(r => r.month === params.get('month'))?.month ?? '202604';
  const suite = params.get('suite') === 'extension' ? 'extension' : 'primary';
  const columns = forms.slice(0, suite === 'primary' ? 5 : 2);
  const form = columns.includes(params.get('form')) ? params.get('form') : 'direct';
  const model = data.models[suite].find(m => m.id === params.get('model'))?.id ?? 'all';
  return {lang, month, suite, form, model};
}
