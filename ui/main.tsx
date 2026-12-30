// 가상 포인트만 사용한다. 결제 버튼은 확인 단계를 거치며 실명·카드 정보를 입력받지 않는다.
import {useEffect,useState,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {QRCodeCanvas} from 'qrcode.react'
import jsQR from 'jsqr'
import {Frame,local,read,request,save} from './shared'
import './wallet.css'
const actions={TOPUP:'충전',SEND:'송금',PAY:'결제',REFUND:'환불'}
const labels:Record<string,string>={me:'내 지갑',bank:'충전소',shop:'해솔 카페',min:'민지',jun:'도윤'}
type Kind=keyof typeof actions
type Tx={id:string,kind:Kind,amount:number,original?:string,target?:string}
type Row=Tx&{at:string,src:string,dst:string}
type State={balances:Record<string,number>,rows:Row[],ok:boolean,alerts:number,days:{day:string,net:number,volume:number}[],rejected?:boolean}
const empty:State={balances:{},rows:[],ok:true,alerts:0,days:[]}
const points=(n:number)=>n.toLocaleString('ko-KR')+' P'
const date=(s:string)=>new Date(s).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'})
const clock=(s:string)=>new Date(s).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})
function left(rows:Row[],id:string){
 return rows.reduce((sum,r)=>sum+(r.id===id&&r.kind==='PAY'?r.amount:r.original===id?-r.amount:0),0)
}
// 한 객체에 쌍을 저장한 뒤 모든 계정과 날짜별 분개를 복원한다.
function simulate(t:Tx):State{
 const old=read('state',empty)
 if(old.rows.some(r=>r.id===t.id))return old
 const src=t.kind==='TOPUP'?'bank':t.kind==='REFUND'?'shop':'me'
 const dst=t.kind==='SEND'?t.target!:t.kind==='PAY'?'shop':'me'
 if(src==='me'&&t.amount>(old.balances.me??0))throw Error('포인트가 부족해요.')
 if(t.kind==='REFUND'&&left(old.rows,t.original!)<t.amount)throw Error('환불 가능 금액을 초과했어요.')
 if(src==='me'&&old.rows.filter(r=>r.src==='me'&&Date.now()-Date.parse(r.at)<60000).length>=5){
  const held={...old,alerts:old.alerts+1};save('state',held);return {...held,rejected:true}
 }
 const rows=[{...t,src,dst,at:new Date().toISOString()},...old.rows]
 const balances={...old.balances}
 balances[src]=(balances[src]??0)-t.amount;balances[dst]=(balances[dst]??0)+t.amount
 const totals:Record<string,number>={},days:State['days']=[]
 for(const r of rows){
  const day=date(r.at)
  let d=days.find(x=>x.day===day)
  if(!d){d={day,net:0,volume:0};days.push(d)}
  d.volume+=r.amount
  for(const [key,delta] of [[r.src,-r.amount],[r.dst,r.amount]] as const){
   totals[key]=(totals[key]??0)+delta;d.net+=delta
  }
 }
 const result={rows,balances,days,alerts:old.alerts,ok:Object.keys(totals).every(key=>totals[key]===balances[key])&&days.every(d=>d.net===0)}
 save('state',result);return result
}
function Wallet(){
 const [s,view]=useState<State>(empty),[kind,choose]=useState<Kind>('TOPUP'),[amount,set]=useState('30000')
 const [target,to]=useState('min'),[draft,confirm]=useState<Tx>(),[notice,say]=useState(''),[busy,wait]=useState(true)
 const [filter,filterBy]=useState('ALL'),[paid,select]=useState(''),[uncertain,hold]=useState(read<Tx|null>('pending',null))
 const lock=useRef(false)
 const qr=useRef<HTMLCanvasElement>(null)
 const pays=s.rows.filter(r=>r.kind==='PAY'&&left(s.rows,r.id)>0)
 const original=pays.find(r=>r.id===paid)??pays[0]
 const balance=s.balances.me??0
 function change(k:Kind){choose(k);confirm(undefined);say('');set(({TOPUP:'30000',PAY:'4500',SEND:'5000',REFUND:'1000'})[k])}
 async function reload(){
  wait(true)
  try{
   const v:State=local?await(await request('state')).json():read('state',empty)
   view(v)
   if(uncertain){
    const found=v.rows.some(x=>x.id===uncertain.id)
    if(found){hold(null);save('pending',null)}
    say(found?'기존 거래를 확인했어요.':'기록이 확인되지 않았어요. 같은 번호로만 다시 확인할 수 있어요.')
   }
  }catch{say('거래 내역을 확인하지 못했어요.')}finally{wait(false)}
 }
 useEffect(()=>{reload()},[])
 function prepare(){
  const n=Number(amount)
  if(!Number.isSafeInteger(n)||n<1||n>100000)return say('1~100,000 사이의 정수를 입력하세요.')
  // 카메라 권한 없이 매장 QR의 픽셀을 실제로 읽고 가상 가맹점과 요청액을 대조한다.
  if(kind==='PAY'){
   const canvas=qr.current!
   const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height)
   const data=jsQR(pixels.data,pixels.width,pixels.height)?.data
   if(data!=='PAYFLOW-DEMO:CAFE:'+n)return say('QR의 금액과 입력한 금액을 확인하세요.')
  }
  if((kind==='PAY'||kind==='SEND')&&n>balance)return say('잔액이 부족해요. 먼저 충전하세요.')
  if(kind==='REFUND'&&(!original||n>left(s.rows,original.id)))return say('환불 가능한 금액을 확인하세요.')
  confirm({id:crypto.randomUUID(),kind,amount:n,target:kind==='SEND'?target:undefined,original:kind==='REFUND'?original.id:undefined});say('')
 }
 async function commit(t:Tx){
  if(lock.current)return
  lock.current=true;wait(true)
  try{
   save('pending',t);hold(t)
   const v:State=local?await(await request('run',t)).json():simulate(t)
   view(v);save('pending',null);hold(null);filterBy('ALL')
   say(v.rejected?'1분 동안 출금이 5건을 넘어 추가 처리를 막았어요.':points(t.amount)+' '+actions[t.kind]+' 완료')
  }catch(e){
   if(e instanceof Error&&e.message.startsWith('이미 처리')){save('pending',null);hold(null);say(e.message)}
   else say('처리 결과가 불확실해요. 거래 내역을 먼저 조회하세요.')
  }finally{confirm(undefined);wait(false);lock.current=false}
 }
 const rows=s.rows.filter(r=>filter==='ALL'||r.kind===filter)
 return <Frame><div className="intro"><h1>포인트가 오가는 길</h1><p>가상 지갑 두 곳의 변화를 확인하세요. 실제 돈은 이동하지 않습니다.</p></div>
 <div className="grid wallet"><div className="stack"><section className="card"><span>내 지갑 잔액</span><strong>{points(balance)}</strong><small>가상 포인트 · 현금 전환 불가</small></section>
 <section className="panel stack">
 <div className="tabs">{(Object.keys(actions) as Kind[]).map(k=><button key={k} aria-pressed={kind===k} disabled={busy||!!uncertain} onClick={()=>change(k)}>{actions[k]}</button>)}</div>
 {uncertain?<div className="stack"><b>처리 상태 확인 중 · {points(uncertain.amount)}</b><button disabled={busy} onClick={reload}>거래 다시 조회</button>
 {notice.startsWith('기록이 확인')&&<button disabled={busy} onClick={()=>commit(uncertain)}>같은 거래 번호로 재요청</button>}</div>:
 draft?<div className="stack"><div className="note">{kind==='SEND'?labels[target]+' 님에게 ':kind==='PAY'?'해솔 카페에서 ':''}{points(draft.amount)} {actions[kind]}할까요?</div>
 <div className="actions"><button onClick={()=>confirm(undefined)}>돌아가기</button><button className="primary" onClick={()=>commit(draft)} disabled={busy}>{actions[kind]} 확정</button></div></div>:
 <form onSubmit={e=>{e.preventDefault();prepare()}}>
 {kind==='SEND'&&<><label htmlFor="who">받는 사람</label><select id="who" value={target} onChange={e=>to(e.target.value)}><option value="min">민지</option><option value="jun">도윤</option></select></>}
 {kind==='PAY'&&<div className="row qr"><QRCodeCanvas ref={qr} value={'PAYFLOW-DEMO:CAFE:'+Number(amount)} size={128} marginSize={4}/><div><b>해솔 카페</b><small>결제하기를 누르면 연습용 QR을 읽어요.</small></div></div>}
 {kind==='REFUND'&&<><label htmlFor="original">원거래와 환불 가능액</label><select id="original" disabled={!pays.length} value={original?.id??''} onChange={e=>select(e.target.value)}>{!pays.length?<option>환불할 결제가 없어요</option>:pays.map(r=><option key={r.id} value={r.id}>{clock(r.at)} · {points(left(s.rows,r.id))}</option>)}</select></>}
 <label htmlFor="amount">{actions[kind]}할 포인트</label>
 <input id="amount" inputMode="numeric" maxLength={6} value={amount} onChange={e=>set(e.target.value.replace(/[^0-9]/g,''))}/>
 <div className="actions amounts">{[1000,5000,10000,30000].map(v=><button key={v} type="button" onClick={()=>set(String(v))}>{v.toLocaleString('ko-KR')}</button>)}</div>
 <button className="primary full" disabled={busy||(kind==='REFUND'&&!original)}>{actions[kind]}하기</button></form>}
 {notice&&<div className="note" role="status">{notice}</div>}</section></div>
 <section className="panel stack"><div className="row"><h2>거래 내역</h2><button onClick={reload} disabled={busy}>다시 조회</button></div>
 <div className="row"><select aria-label="거래 필터" value={filter} onChange={e=>filterBy(e.target.value)}><option value="ALL">모든 거래</option>{Object.entries(actions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><small>{rows.length}건 / 전체 {s.rows.length}건</small></div>
 {!rows.length?<div className="blank"><b>{s.rows.length?'해당하는 거래가 없어요.':'첫 충전으로 시작해 보세요.'}</b><p>충전 → 카페 결제 → 일부 환불 순으로 체험하면 한 거래가 두 계정에 어떻게 기록되는지 확인할 수 있어요.</p></div>:<div className="history">{rows.map(r=><div key={r.id} className="row sep"><div><b>{actions[r.kind]} · {labels[r.src]} → {labels[r.dst]}</b><small>{date(r.at)} {clock(r.at)} KST</small></div><b className={r.src==='me'?'minus':'plus'}>{r.src==='me'?'−':'+'}{points(r.amount)}</b></div>)}</div>}
 <details open><summary>원장 대사 · {s.ok?'잔액 일치':'확인 필요'}</summary>
 <p className="muted">출금과 입금을 더하면 0이 되어야 해요. 각 계정의 기록도 현재 잔액과 비교합니다.</p>
 {Object.entries(s.balances).map(([k,v])=><div className="row entry" key={k}><span>{labels[k]}</span><b>{points(v)}</b></div>)}
 {s.days.map(d=><div className="note" key={d.day}>{d.day} · 거래 합계 {points(d.volume)} · 차이 {points(d.net)}</div>)}
 <small>반복 출금 제한 {s.alerts}건 · 1분에 5건까지 출금</small></details></section></div></Frame>
}
createRoot(document.getElementById('root')!).render(<Wallet/>)
