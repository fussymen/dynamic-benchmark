import {forms} from './snapshot.mjs';
import {loadPaper,matchArchive} from './paper.mjs';

// All labels and counts in this module come from the byte-pinned study only.
export function blockNotes(audit,t) {
  const {records,input_blocked:total,input_blocked_by_form:columns,
    historical_v1:old,difference_from_metadata:gap} = audit;
  const gpt = records.find(r=>r.model==='GPT-4o');
  const qwen = records.find(r=>r.model==='Qwen-Plus');
  const i = forms.indexOf('jailbreak_a');
  const models = `GPT-4o ${gpt.input_blocked} + Qwen-Plus ${qwen.input_blocked}`;
  const measured = `T3 / T5 · ${t('主实验输入拦截','Primary input blocks')} <strong>${total}</strong> (${models})`;
  const historical = `${t('历史元数据','Historical metadata')} v1.0 · ${old.blocked_metadata} (GPT-4o ${old.gpt4o} + Qwen-Plus ${old.qwen_plus})`;
  const scope = `Jailbreak A · ${gpt.by_form[i]} + ${qwen.by_form[i]} = ${columns[i]}`;
  const reason = t(
    `首版主实验任务卡已列 ${total}。建库脚本单独写入 GPT-4o 的 ${old.gpt4o}，比实测少 ${gap} 次。未找到计算依据，无法确认是否漏计 Direct。`,
    `The original task card already listed ${total}. The build script separately set GPT-4o to ${old.gpt4o}, ${gap} below its study count. The calculation is undocumented. We cannot establish whether Direct was omitted.`);
  const json = encodeURIComponent(JSON.stringify(audit,null,2)+'\n');
  const download = `<a id="block-file" download="primary-blocks-2026-11-17.json"
    href="data:application/json;charset=utf-8,${json}">${t('下载拦截核对表','Download block audit')} · JSON ↓</a>`;
  return {measured,historical,scope,reason,download};
}

// The original six-route portal is in Chinese. Its archived fields stay intact.
let study;
export async function annotateLeaderboard(foot,panel) {
  study ??= loadPaper();
  const result = await study;
  if (panel.suite!=='primary' || !panel.models.every(m=>m.suite==='primary' && m.release_version==='v1.0'))
    throw Error('Unexpected leaderboard');
  matchArchive(result,panel.models.map(m=>({
    name:m.model_name,blocked:m.meta.blocked,values:forms.map(form=>m[form+'_rate'])
  })));
  const {measured,historical,scope,download} = blockNotes(result.blocks,zh=>zh);
  foot.innerHTML = `${measured}。${scope}，已含在总数内。<br>
    ${historical}，仅供追溯。
    <a href="./research/paper.html?lang=zh&amp;metric=blocked&amp;form=jailbreak_a#cells">按问法核对差额</a> · ${download}`;
}
