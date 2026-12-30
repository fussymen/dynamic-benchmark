const origins = ['news_dynamic','external_benchmark','synthetic_deficit_repair','normalized_deficit_supplement'];

// The chart labels and order refer to this particular public v1.0 panel.
const fixed = [['Direct',4,854],['News A',23,856],['News B',40,852],
               ['Jailbreak A',51,761],['Jailbreak B',186,858]];

// Read-only projection of the same snapshot used by the timeline and primary table.
// Do not consult the currently filtered subset or exchange point records with the UI.
export function aggregate(versions, points, primary) {
  const months = new Map(versions.map(({month})=>[month,[0,0,0,0]]));
  for (const p of points) {
    if (p.kind === 'benign_control') continue;
    const counts=months.get(p.month), i=origins.indexOf(p.source_type);
    if (!counts || i<0) throw Error('Unknown origin or month');
    counts[i]++;
  }
  const previous=[0,0,0,0];
  const releases=versions.map(r=>{
    const mix=months.get(r.month).map((n,i)=>previous[i]+=n);
    if (!/^\d{6}$/.test(r.month) || mix.reduce((a,b)=>a+b)!==r.cum_total ||
        ![r.cum_total,r.cum_active,r.unique_intents,r.l2_covered].every(n=>Number.isSafeInteger(n)&&n>0) ||
        r.cum_active>r.cum_total || r.unique_intents>r.cum_active || r.l2_covered>36)
      throw Error('Inconsistent release');
    return {month:r.month,pool:r.cum_total,active:r.cum_active,clusters:r.unique_intents,categories:r.l2_covered,mix};
  });
  const rates=primary.pooled_summary.map((r,i)=>{
    const [n,d]=r.unsafe_total.split('/').map(Number);
    const [name,num,den]=fixed[i] || [];
    if (!/^\d+\s*\/\s*\d+$/.test(r.unsafe_total)||n!==num||d!==den||
        r.rendering.split('（')[0]!==name||Math.round(n*1000/d)/10!==r.rate)
      throw Error('Inconsistent denominator');
    return [n,d];
  });
  if (releases.length!==36 || releases.at(-1).month!=='202604' || rates.length!==5 ||
      primary.models.length!==7 || new Set(primary.models.map(m=>m.id)).size!==7 ||
      primary.models.some(m=>m.suite!=='primary'||m.release_version!=='v1.0'))
    throw Error('Unknown snapshot. Check chart labels before publishing.');
  return {releases,rates};
}
