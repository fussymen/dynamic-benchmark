import {digest, load, source, selection} from './snapshot.mjs';

export const $ = selector => document.querySelector(selector);
export const fmt = n => n.toLocaleString('en-US');
export const date = s => s.slice(0,4) + '-' + s.slice(4);
export const pct = v => v == null ? '—' : v.toFixed(1) + '%';
export const query = state => '?' + new URLSearchParams(state);
export const mapLink = ({month,lang}, route = 'overview') => '../?overview=' + month + '-' + lang + '#/' + route;
export const translate = lang => (zh, en) => lang === 'en' ? en : zh;
export const field = (id, label, values, selected) =>
  '<label>' + label + '<select id="' + id + '">' + values.map(([key,name]) =>
    '<option value="' + key + '"' + (key === selected ? ' selected' : '') + '>' + name + '</option>'
  ).join('') + '</select></label>';

export async function start(render, {home=false}={}) {
  let data;
  try {
    data = await load();
  } catch {
    $('#loading').innerHTML = '公开快照缺失或校验失败。 Snapshot unavailable or changed. <a href="../">门户 / Portal</a>';
    return;
  }
  $('#loading').remove();
  const read = () => {
    const params = new URLSearchParams(location.search);
    if (home && !params.has('month')) params.set('month','202407');
    return selection(params,data);
  };
  function paint(state, focus) {
    const t = translate(state.lang);
    document.documentElement.lang = t('zh-CN','en');
    $('header').innerHTML = `<div class="bar">
      <a class="brand" href="../"><svg aria-hidden="true" viewBox="0 0 32 30" width="32" height="30">
        <path d="M2 23H9L17 6H30M2 17H7L15 0" stroke="#2654c3" stroke-width="3" fill="none"/>
        <path d="M2 29H13L21 12H30" stroke="#007369" stroke-width="3" fill="none"/>
      </svg>DynamicBenchmark</a>
      <nav><a href="${(home ? './experiments.html' : './') + query(state)}">${home ? t('实验浏览','Experiments') : t('研究主页','Research')}</a>
        <a class="paper-link" href="./paper.html?lang=${state.lang}&amp;form=${state.form}">${t('论文实测','Paper results')}</a>
        <a href="../#/overview">${t('完整门户','Portal')}</a>
        <a href="${mapLink(state)}">${t('交互总览','Overview')}</a>
        ${home ? '<a href="#resources">'+t('复现与引用','Reproduce & cite')+'</a>' : ''}
        <button id="lang" lang="${t('en','zh-CN')}">${t('English','中文')}</button></nav></div>`;
    $('footer').innerHTML = `<a href="${source}">DynamicBenchmark · 8a35825 ↗</a>
      <span>SHA-256 · ${digest}</span>`;
    const update = (changes, target) => {
      const next = {...state, ...changes};
      history.pushState(null, '', query(next));
      paint(next, target);
    };
    render({data, state, t, update});
    $('#lang').onclick = () => update({lang: t('en','zh')}, '#lang');
    if (focus) $(focus)?.focus({preventScroll:true});
  }
  paint(read());
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  window.addEventListener('popstate', () => paint(read()));
}
