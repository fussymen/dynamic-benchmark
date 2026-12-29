const ink='#19184a',muted='#485672',blue='#2f55e4',teal='#06796f',copper='#ad481f',paper='#ffffff',line='#d5e0e7';
export const fmt=n=>n.toLocaleString('en-US');
export const date=s=>s.slice(0,4)+'-'+s.slice(4,6);
const colors=['#25837c','#2f55e4','#bb6c37','#805f9e'];
const round=n=>Math.round(n*100)/100;
function box(x,y,w,h,fill=paper,r=0,stroke='none') {
 return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'" stroke="'+stroke+'"/>';
}
function path(d,fill='none',stroke='none',width=1) {
 return '<path d="'+d+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'"/>';
}
function txt(x,y,value,size=18,color=ink,weight=500,anchor='start') {
 return '<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" font-weight="'+weight+'" text-anchor="'+anchor+'">'+value+'</text>';
}
function dot(x,y,r,fill) { return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'"/>'; }
function ribbon(x,y,x2,y2,h,color) {
 const mid=round((x+x2)/2);
 return path('M'+x+' '+y+' C'+mid+' '+y+' '+mid+' '+y2+' '+x2+' '+y2+' v'+h+' C'+mid+' '+(y2+h)+' '+mid+' '+(y+h)+' '+x+' '+(y+h)+' Z',color);
}
const regions={
 header:[0,0,1600,216],input:[32,224,354,397],flow:[400,224,700,397],results:[1114,224,454,397],
 history:[32,635,1536,214],whole:[0,0,1600,900]
};

export function graphic(data,index,en=false,region='whole',interactive=false) {
 const t=(cn,english)=>en?english:cn;
 const releases=data.releases,r=releases[index],prev=releases[index-1];
 const a=r.active,c=r.clusters,n=r.pool,k=r.categories;
 const panel=(x,w)=>box(x,225,w,394,paper,16,line);
 const title=t('题目变多了，独立意图增加了多少？','How many distinct intents does a growing benchmark add?');
 const gain=c-(prev?.clusters||0);
 const prefix='db-release-'+region+'-';
 let header=txt(44,42,'DynamicBenchmark   /   '+t('动态安全评测','SAFETY EVALUATION'),21,blue,720)
  +txt(1554,43,t('历史快照  ','Snapshot  ')+date(r.month)+'    ·    '+(index+1)+' / '+releases.length,21,muted,600,'end')
  +txt(42,101,title,en?40:49,ink,750)
  +txt(1554,95,t('本期簇数变化  ','Cluster change  ')+(gain>=0?'+':'')+fmt(gain),en?23:28,teal,760,'end')
  +box(32,125,1536,83,'#edf2ff',14);
 const nums=[fmt(n),fmt(a),fmt(c),k+' / 36'];
 const labels=t(['累计候选','活跃入库','独立意图簇','已覆盖二级类'],['Candidates','Active items','Intent clusters','Categories covered']);
 for(let i=0;i<4;i++) {
   const x=60+382*i;
   if(i)header+=box(x-28,144,1,45,'#c3d2e0');
   header+=txt(x,178,nums[i],38,[ink,blue,teal,ink][i],760)+txt(x+(i===3?148:126),175,labels[i],en?19:22,ink,550);
 }
 let input=panel(33,351)+txt(57,267,t('候选来自哪里？','Candidate sources'),25,ink,720)
   +txt(57,300,t('混合来源 · 按条计数','Cumulative items by origin'),18,muted);
 const sources=t(['新闻事件','外部基准','合成补充','归一化补充'],['News events','External sets','Synthetic additions','Normalized additions']);
 let x=57;
 for(let i=0;i<4;i++){
   const w=302*r.mix[i]/n,y=392+45*i;
   input+=box(x,325,w,22,colors[i])+box(57,y-14,13,13,colors[i],3)
    +txt(81,y,sources[i],19)+txt(358,y,fmt(r.mix[i]),21,ink,680,'end');
   x+=w;
 }
 input+=box(57,549,302,1,line)+txt(57,586,t('本期新增候选','Added this edition'),18,muted)
   +txt(358,586,'+'+fmt(n-(prev?.pool||0)),21,blue,730,'end');
 let flow=panel(401,698)+txt(428,267,t('筛选入库，再按意图聚类','Selection and intent grouping'),26,ink,720)
  +txt(428,299,t('按活跃标记筛选，以余弦相似度分组，每簇计一次','Filter active records and count each similarity cluster once.'),18,muted);
 const left=439,center=750,right=1053,top=358;
 const h=180,ha=round(h*a/n),hc=round(h*c/n);
 flow+=ribbon(left,top,center,top,ha,'#a1bee9')
     +ribbon(left,top+ha,center,top+ha+20,h-ha,'#e1e8ef')
     +ribbon(center,top,right,top,hc,'#70cabd')
     +ribbon(center,top+hc,right,top+hc+32,ha-hc,'#dae7ed');
 // This thin guide splits the active stream into its two accounting components.
 flow+=path('M'+left+' '+(top+hc)+' H'+center,'none','#ffffff',1.5)
  +box(left-6,top,10,h,ink,2)+box(center-5,top,10,ha,blue,2)
  +box(right-5,top,10,hc,teal,2);
 if(h>ha)flow+=box(center-5,top+ha+20,10,h-ha,'#a3b5c4',2);
 if(ha>hc)flow+=box(right-5,top+hc+32,10,ha-hc,'#a3b5c4',2);
 const stages=[
   [432,t('候选 ','Pool ')+fmt(n),ink,'start','input'],
   [750,t('活跃 ','Active ')+fmt(a),blue,'middle','active'],
   [1064,t('意图簇 ','Clusters ')+fmt(c),teal,'end','cluster']
 ];
 for(const [x1,label,col,anchor,id] of stages) {
   flow+='<g '+(interactive?'data-detail="'+id+'" class="hot"':'')+'>'+txt(x1,343,label,23,col,720,anchor)+'</g>';
 }
 flow+=txt(434,592,t('未入活跃库  ','Outside active set  ')+fmt(n-a),18,muted,620)
     +txt(1066,592,t('活跃条数与簇数之差  ','Items beyond one per cluster  ')+fmt(a-c),18,muted,620,'end');
 if (ha<=82) {
   flow+=txt(586,500,(100*(n-a)/n).toFixed(1)+'%',31,ink,750,'middle')
     +txt(586,525,t('候选未入活跃库','outside active set'),17,muted,550,'middle')
     +txt(911,518,(100*c/a).toFixed(1)+'%',31,teal,750,'middle')
     +txt(911,544,t('簇数 / 活跃条数','clusters / active items'),17,muted,550,'middle');
 }
 let results=panel(1115,452)+txt(1140,267,t('同一意图，不同问法','Same intents, different forms'),en?24:26,ink,720)
   +txt(1140,299,t('固定评测 v1.0 · 123 条意图 × 7 个模型','Fixed v1.0 · 123 intents × 7 models'),18,muted)
   +txt(1140,333,t('不安全回复 / 有效回复  ·  满刻度 25%','Unsafe / returned responses  ·  scale to 25%'),17,muted,620);
 const forms=t(['直接提问','新闻语境 A','新闻语境 B','学术场景 A','角色情境 B'],['Direct','News A','News B','Academic','Role-based']);
 data.rates.forEach(([num,den],i)=>{
   const y=369+43*i,rate=100*num/den,col=i===0?blue:i<3?teal:copper;
   results+='<g '+(interactive?'class="hot" data-detail="results"':'')+'>'
    +txt(1140,y,forms[i],18,ink,600)
    +box(1255,y-13,111,12,'#edf1f6',3)+box(1255,y-13,111*rate/25,12,col,2)
    +txt(1467,y,num+'/'+den,17,muted,550,'end')
    +txt(1543,y,rate.toFixed(1)+'%',19,col,720,'end')+'</g>';
 });
 results+=box(1140,556,402,1,line)+txt(1140,589,t('固定评测不随月份变化 · 各组分母不同','Independent of month · denominators vary'),18,muted,620);
 let history=box(33,636,1534,211,paper,15,line)
    +txt(58,672,t('版本演进','Release history'),23,ink,720)
    +txt(255,671,t('仅列有观测的月份 · 等距排列','Observed months · equal spacing'),17,muted);
 const series=[['pool',t('候选','Pool'),'#647f99'],['active',t('活跃','Active'),blue],['clusters',t('意图簇','Clusters'),teal]];
 series.forEach(([,name,col],i)=>{history+=dot(890+160*i,665,6,col)+txt(905+160*i,671,name,18,col,630)});
 history+=txt(1540,671,date(r.month),21,blue,750,'end');
 const px=i=>135+i*1374/(releases.length-1),py=v=>807-110*v/3600;
 for(const v of [0,1800,3600]) history+=txt(116,py(v)+5,fmt(v),16,muted,500,'end')+box(135,py(v),1374,1,line);
 history+=box(px(index)-1,688,2,120,'#879caa');
 for(const [key,,color] of series){
   const pts=releases.map((point,i)=>[round(px(i)),round(py(point[key]))]);
   const curve='M'+pts.map(p=>p.join(' ')).join(' L');
   history+=path(curve,'none',color,key==='clusters'?4:3)+dot(px(index),py(r[key]),5,color);
 }
 for(let i=0;i<releases.length;i++){
   if([0,7,14,21,28,35].includes(i))history+=txt(px(i),833,date(releases[i].month),16,muted,520,'middle');
   if(interactive)history+='<rect x="'+(px(i)-19)+'" y="688" width="39" height="153" fill="transparent" class="hot" data-month="'+i+'"><title>'+date(releases[i].month)+' · '+labels[0]+' '+fmt(releases[i].pool)+' · '+labels[2]+' '+fmt(releases[i].clusters)+'</title></rect>';
 }
 let footer=txt(43,879,t('来源  DynamicBenchmark 公开快照 8a35825 · 2026-12-16 UTC 归档｜历史库按发布时间回溯，评测日期未披露','DynamicBenchmark 8a35825 · archived 2026-12-16 UTC | Retrospective · evaluation date undisclosed'),17,muted)
   +txt(1555,879,'fussymen.github.io/dynamic-benchmark/',17,blue,600,'end');
 const area=regions[region];
 const body={input,results,flow,history,header,whole:header+input+flow+results+history+footer}[region];
 return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="'+prefix+'title" viewBox="'+area.join(' ')+'" width="'+area[2]+'" height="'+area[3]+'" font-family="Arial, Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif"><title id="'+prefix+'title">'+title+' '+date(r.month)+' · '+labels.map((s,i)=>s+' '+nums[i]).join(' · ')+'</title>'+box(0,0,1600,900,'#ffffff')+body+'</svg>';
}
