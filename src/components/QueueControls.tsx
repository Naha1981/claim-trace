import React from 'react';
export type QueueConfig = {query:string;size:number;reverse:boolean};
export type SavedQueueView = {name:string;config:QueueConfig;filters:Record<string,string>};
export const DEFAULT_QUEUE_CONFIG:QueueConfig={query:'',size:10,reverse:false};
export function validViews(input:unknown):SavedQueueView[]{
 if(!Array.isArray(input))return [];
 return input.filter((v:any)=>v&&typeof v.name==='string'&&v.name.trim().length>0&&v.name.length<=60&&v.config&&typeof v.config.query==='string'&&v.config.query.length<=200&&[5,10,25,50].includes(v.config.size)&&typeof v.config.reverse==='boolean'&&v.filters&&typeof v.filters==='object'&&!Array.isArray(v.filters)&&Object.values(v.filters).every(x=>typeof x==='string')).slice(0,20);
}
export function queuePage<T>(rows:T[],config:QueueConfig,page:number){
 const q=config.query.trim().toLocaleLowerCase();const filtered=q?rows.filter(r=>JSON.stringify(r).toLocaleLowerCase().includes(q)):rows;
 const ordered=config.reverse?[...filtered].reverse():filtered;
 const pages=Math.max(1,Math.ceil(ordered.length/config.size));const current=Math.max(1,Math.min(pages,page));
 return {rows:ordered.slice((current-1)*config.size,current*config.size),total:ordered.length,pages,page:current,start:ordered.length?(current-1)*config.size+1:0,end:Math.min(current*config.size,ordered.length)};
}
export function useQueueView<T>(key:string,rows:T[],options:{filters?:Record<string,string>;onRestore?:(filters:Record<string,string>)=>void;pageSize?:number}={}){
 const initial=React.useMemo<QueueConfig>(()=>({...DEFAULT_QUEUE_CONFIG,size:options.pageSize??DEFAULT_QUEUE_CONFIG.size}),[options.pageSize]);
 const [config,setConfig]=React.useState<QueueConfig>(initial),[page,setPage]=React.useState(1),[views,setViews]=React.useState<SavedQueueView[]>([]),[name,setName]=React.useState(''),[selected,setSelected]=React.useState(''),[status,setStatus]=React.useState('');
 const storageKey='nahashield.queue-views.v1.'+key;
 React.useEffect(()=>{try{setViews(validViews(JSON.parse(localStorage.getItem(storageKey)||'[]')))}catch{setViews([])}},[storageKey]);
 const filterKey=JSON.stringify(options.filters||{});
 React.useEffect(()=>{setPage(1)},[config.query,config.size,config.reverse,filterKey]);
 const result=queuePage(rows,config,page);
 const persist=(next:SavedQueueView[])=>{try{localStorage.setItem(storageKey,JSON.stringify(next));setViews(next);return true}catch{setStatus('Browser storage unavailable. View was not saved.');return false}};
 const save=()=>{const n=name.trim();if(!n){setStatus('Enter a view name.');return}if(!views.some(v=>v.name===n)&&views.length>=20){setStatus('20 views maximum. Delete a view first.');return}const next=[...views.filter(v=>v.name!==n),{name:n,config,filters:options.filters||{}}];if(persist(next)){setSelected(n);setStatus('View saved on this browser only.')}};
 const restore=(n:string)=>{setSelected(n);const v=views.find(x=>x.name===n);if(!v)return;setName(v.name);setConfig(v.config);setPage(1);options.onRestore?.(v.filters);setStatus('Saved view applied.');};
 const remove=()=>{if(!selected)return;if(persist(views.filter(v=>v.name!==selected))){setSelected('');setName('');setStatus('Saved view deleted.')}};
 return {...result,config,setConfig,setPage,views,name,setName,selected,status,save,restore,remove,reset:()=>{setConfig(initial);setPage(1);setSelected('');setStatus('Search, order and page size reset. Section filters are unchanged.')}};
}
export function QueueControls({label,queue:q,hideSearch}:{label:string;queue:ReturnType<typeof useQueueView<any>>;hideSearch?:boolean}){
 // One row: search, result count and pager. Page size, order and saved views sit behind "View options".
 const field='ct-q-field';
 return <section aria-label={label+' queue controls'} className="ct-queue">
  <div className="ct-queue-row">
   {hideSearch?null:<label className="ct-queue-search"><span className="sr-only">Search {label}</span><input type="search" aria-label={'Search '+label} placeholder={'Search '+label.toLowerCase()} maxLength={200} value={q.config.query} onChange={e=>q.setConfig(c=>({...c,query:e.target.value}))}/></label>}
   <p role="status" className="ct-queue-count">{q.total?`${q.start}–${q.end} of ${q.total}`:'No matching records'}{q.pages>1?` · Page ${q.page} of ${q.pages}`:''}</p>
   <div className="ct-queue-pager">
    <button type="button" aria-label={label+' previous page'} disabled={q.page<=1} onClick={()=>q.setPage(q.page-1)}>‹</button>
    <button type="button" aria-label={label+' next page'} disabled={q.page>=q.pages} onClick={()=>q.setPage(q.page+1)}>›</button>
   </div>
   <details className="ct-queue-more"><summary>View options</summary>
    <div className="ct-queue-pop">
     <label>Rows per page<select aria-label={label+' rows per page'} className={field} value={q.config.size} onChange={e=>q.setConfig(c=>({...c,size:Number(e.target.value)}))}>{[5,10,25,50].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
     <label>Order<select aria-label={label+' order'} className={field} value={String(q.config.reverse)} onChange={e=>q.setConfig(c=>({...c,reverse:e.target.value==='true'}))}><option value="false">Original order</option><option value="true">Reverse order</option></select></label>
     <label>Saved views<select aria-label={label+' saved views'} className={field} value={q.selected} onChange={e=>q.restore(e.target.value)}><option value="">Choose saved view</option>{q.views.map(v=><option key={v.name}>{v.name}</option>)}</select></label>
     <label>View name<input aria-label={label+' view name'} className={field} maxLength={60} value={q.name} onChange={e=>q.setName(e.target.value)}/></label>
     <div className="ct-queue-actions"><button type="button" onClick={q.save}>Save view</button><button type="button" disabled={!q.selected} onClick={q.remove}>Delete saved view</button><button type="button" onClick={q.reset}>Reset view</button></div>
     <p className="ct-sub">Saved in this browser only. Records are never saved; exports still use the full filtered list.</p>
    </div>
   </details>
  </div>
  {q.status&&<p role="status" className="ct-sub">{q.status}</p>}
 </section>;
}
