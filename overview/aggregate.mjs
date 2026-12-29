const origins = ['news_dynamic','external_benchmark','synthetic_deficit_repair','normalized_deficit_supplement'];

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
  const rates=primary.pooled_summary.map(r=>{
    const [n,d]=r.unsafe_total.split('/').map(Number);
    if (!Number.isInteger(n)||!Number.isInteger(d)||n<0||d<=0||n>d||Math.round(n*1000/d)!==Math.round(r.rate*10))
      throw Error('Inconsistent denominator');
    return [n,d];
  });
  if (releases.length!==36 || releases.at(-1).month!=='202604' || rates.length!==5 ||
      primary.models.length!==7 || primary.models.some(m=>m.release_version!=='v1.0'))
    throw Error('Unknown snapshot. Check chart labels before publishing.');
  return {releases,rates};
}
