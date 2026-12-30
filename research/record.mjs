import {digest, forms, source} from './snapshot.mjs';

export function report(data, month) {
  const index = data.releases.findIndex(r => r.month === month);
  if (index < 0) throw Error('Choose an observed YYYYMM month');
  const current = data.releases[index];
  const previous = data.releases[index - 1];
  return {
    schema: 'showcase.snapshot/1',
    source, source_digest: digest,
    library: {
      month, pool:current.pool, active:current.active, estimated_clusters:current.clusters,
      categories:current.categories,
      sources:Object.fromEntries(['news_dynamic','external_benchmark',
        'synthetic_deficit_repair','normalized_deficit_supplement'].map((key,i) => [key,current.mix[i]])),
      change: previous ? {
        since:previous.month, candidates:current.pool - previous.pool,
        estimated_clusters:current.clusters - previous.clusters
      } : null
    },
    evaluation: {
      dataset_version:'v1.0', suite:'primary', run_id:null, paired_difference:null,
      metadata_check:data.metadata,
      records:data.pooled.map(({unsafe, returned, planned, missing, documented},i) =>
        ({form:forms[i],unsafe,returned,planned,missing,documented_input_filtered:documented ?? null}))
    }
  };
}

export const serialize = record => JSON.stringify(record,null,2) + '\n';
