'use strict';
// 「時間割を組む」タブ: 担当表と条件から、基本時間割(教員の時間割)の案を自動で作る(2026-12-10 ユーザーの希望「全部を組めるように」)。
//
// 手順(画面の上のボタンで切り替える):
//   ① 担当表   … どの先生が・どの学級の・何の教科を・週何時間受け持つか(state.build.lessons)。今の基本時間割から自動で作れる。
//   ② 入れない時間 … 先生ごとに、授業を入れない時間(会議・非常勤の勤務日の外など)。state.build.blocked。今の基本時間割の会議の印から作れる。
//   ③ 教室と決まり … 特別教室(同じ時間に使える数)と、教科の並べ方の決まり(state.build.rooms・state.build.rules)。
//   ④ 組む     … 自動で案を作り(state.build.proposal)、見比べてから「この案を基本時間割にする」で採用する。
//                  案のマスをクリックすると、そのコマを固定する(state.build.pinned)。固定したコマはそのままで、残りを組み直す。
//
// データの形(state.build。normalizeState で古いファイルにも足す):
//   lessons: [{ id, teachers:[teacherId…], classes:['1-1',…], subject:'数学', text:'1-12'|'道徳', perWeek:4, block:1|2, room:'', sync:false }]
//     text   … 採用したとき、先生の行のマスに書く文字(学級 '1-2'、2学級合同 '1-12'、担任の '道徳' '学活' '総合' '総/学')
//     block  … 2 のとき、2時間続きで置く(週の時数が奇数なら、1つは1時間で置く)
//     sync   … true のとき、同じ学年・同じ教科で sync の授業を、全部同じ時間に置く(道徳・学活・総合を学年でそろえるなど)
//     先生が2人以上 … 同じ時間に一緒に入る(体育の合同、技術と家庭など)。学級が2つ以上 … 合同授業
//   blocked: { [teacherId]: { '1-3':'企画', … } }  授業を入れない時間(マスに書いた文字は、採用したとき基本時間割にも残す)
//   rooms:   [{ name:'理科室', count:1 }]  特別教室と、同じ時間に使える学級の数
//   rules:   { oncePerDay:true, noLunchBlock:true, lunchAfter:4, maxTeacherPerDay:0 }
//   pinned:  { [lessonId]: [{ key:'1-3', len:1|2 }] }  固定したコマ(key は始まりのコマ、len は1時間か2時間続きか)
//   proposal: null | { createdAt, placements:{ [lessonId]: ['1-3', …] }, units:[{ lessons:[id…], key, len }], hard, soft }
//
// 組み方(buildSolve): 授業を「置く単位」(1時間か2時間続き。学年でそろえる授業はまとめて1つ)に分け、
//   置きにくい順に置いてから(はじめの案)、焼きなまし法で「先生・学級・教室の重なり」と「決まりに合わない数」を減らしていく。
//   外部のライブラリは使わない(インターネットにつながらなくても動くように)。ブラウザが固まらないよう、少しずつ計算して画面を更新する。

const BUILD_STEPS = [['lessons','① 担当表'],['blocked','② 入れない時間'],['rules','③ 教室と決まり'],['solve','④ 組む・案を見る']];
const BUILD_SECONDS = 20;   // 1回に組む時間の上限(秒)。重なりが0になれば、その前に終わる

function emptyBuild(){
  return { lessons:[], blocked:{}, rooms:[], rules:{ oncePerDay:true, noLunchBlock:true, lunchAfter:4, maxTeacherPerDay:0 }, pinned:{}, proposal:null };
}
// 古いファイル・壊れた値を直す(js/core.js の normalizeState から呼ぶ)
function normalizeBuild(b){
  const out = emptyBuild();
  if(!b || typeof b!=='object') return out;
  if(Array.isArray(b.lessons)) out.lessons = b.lessons.filter(x=>x && typeof x==='object').map(x=>({
    id: x.id || newId('L'), teachers: Array.isArray(x.teachers) ? x.teachers.map(String) : [],
    classes: Array.isArray(x.classes) ? x.classes.map(String) : [], subject: String(x.subject||''), text: String(x.text||''),
    perWeek: Math.max(0, Math.min(20, Number(x.perWeek)||0)), block: Number(x.block)===2 ? 2 : 1, room: String(x.room||''), sync: !!x.sync }));
  if(b.blocked && typeof b.blocked==='object') out.blocked = b.blocked;
  if(Array.isArray(b.rooms)) out.rooms = b.rooms.filter(x=>x && x.name).map(x=>({ name:String(x.name), count:Math.max(1, Number(x.count)||1) }));
  if(b.rules && typeof b.rules==='object') Object.assign(out.rules, b.rules);
  if(b.pinned && typeof b.pinned==='object') Object.keys(b.pinned).forEach(id=>{
    const a = (Array.isArray(b.pinned[id]) ? b.pinned[id] : []).filter(x=>x && x.key).map(x=>({ key:String(x.key), len:Number(x.len)===2 ? 2 : 1 }));
    if(a.length) out.pinned[id] = a;
  });
  if(b.proposal && typeof b.proposal==='object' && b.proposal.placements) out.proposal = b.proposal;
  return out;
}

//////////////////////// 今の基本時間割から担当表を作る ////////////////////////
// 学級の組(合同なら2学級)ごと・コマごとに、そこに入っている先生の組を調べ、(学級の組, 先生の組, 教科) が同じものを1つの授業にまとめる。
// 技術と家庭のように、2人の先生が同じコマに入っているものは、先生2人の1つの授業になる。
function lessonsFromBase(){
  const slots = new Set(slotList().map(s=>s.key));
  const at = {};   // 'cls|key' -> { teachers:[], text, subject, classes }
  state.teachers.forEach(t=>{
    const row = state.base[t.id] || {}, hr = homeroomOf(t);
    Object.keys(row).forEach(key=>{
      if(!slots.has(key)) return;
      const cell = parseCell(row[key]);
      let classes, subject, text;
      if(cell.kind==='class'){ classes = cell.classes; subject = t.subject || ''; text = normCell(row[key]); }
      else if(cell.kind==='homeroom' && hr){ classes = [hr]; subject = cell.subject; text = normCell(row[key]); }
      else return;
      const k = classes.join('+')+'|'+key+'|'+(cell.kind==='homeroom' ? 'hr:'+text : 'c');
      const x = at[k] = at[k] || { classes, key, teachers:[], subjects:[], text, hr:cell.kind==='homeroom' };
      x.teachers.push(t.id); if(!x.subjects.includes(subject)) x.subjects.push(subject);
    });
  });
  const groups = {};
  Object.values(at).forEach(x=>{
    const tk = x.teachers.slice().sort().join(',');
    const subject = x.subjects.length===2 && CONFIG.mergeSubjects[x.subjects.join('|')] ? x.subjects.join('|')
      : x.subjects.length===2 && CONFIG.mergeSubjects[x.subjects.slice().reverse().join('|')] ? x.subjects.slice().reverse().join('|') : x.subjects.join('/');
    const gk = x.classes.join('+')+'|'+tk+'|'+subject+'|'+x.text;
    const g = groups[gk] = groups[gk] || { teachers:x.teachers.slice(), classes:x.classes, subject, text:x.text, keys:[], hr:x.hr };
    g.keys.push(x.key);
  });
  const list = Object.values(groups).map(g=>({ id:newId('L'), teachers:g.teachers, classes:g.classes, subject:g.subject, text:g.text,
    perWeek:g.keys.length, block:hasPairs(g.keys) ? 2 : 1, room:'', sync:false, _keys:g.keys, _hr:g.hr }));
  // 学年でそろえる: 担任の道徳・学活・総合で、同じ学年の全学級が同じ時間に置かれているもの
  const byGs = {};
  list.filter(l=>l._hr).forEach(l=>{ const k = l.classes[0].split('-')[0]+'|'+l.subject; (byGs[k] = byGs[k] || []).push(l); });
  Object.keys(byGs).forEach(k=>{
    const ls = byGs[k], g = Number(k.split('|')[0]), n = (state.meta.grades.find(x=>x.grade===g)||{}).classes || 0;
    const same = ls.length===n && n>1 && ls.every(l=>l._keys.slice().sort().join()===ls[0]._keys.slice().sort().join());
    if(same) ls.forEach(l=>l.sync = true);
  });
  list.forEach(l=>{ delete l._keys; delete l._hr; });
  return sortLessons(list);
}
// 全部(奇数なら1つを除いて)が、同じ曜日の続いた2コマの組になっていれば「2時間続き」とみなす
// (たまたま1回だけ続いているものは、2時間続きにしない)
function hasPairs(keys){
  if(keys.length<2) return false;
  const set = new Set(keys), done = new Set();
  let pairs = 0;
  keys.slice().sort((a,b)=>{ const [aw,ap]=a.split('-').map(Number), [bw,bp]=b.split('-').map(Number); return aw-bw || ap-bp; }).forEach(k=>{
    if(done.has(k)) return;
    const [wd,p] = k.split('-').map(Number), nx = wd+'-'+(p+1);
    if(set.has(nx) && !done.has(nx)){ pairs++; done.add(k); done.add(nx); }
  });
  return pairs === Math.floor(keys.length/2);
}
function sortLessons(list){
  const cOrder = c=>classList().findIndex(x=>x.id===c);
  return list.sort((a,b)=> cOrder(a.classes[0]) - cOrder(b.classes[0]) || a.subject.localeCompare(b.subject, 'ja'));
}
// 会議などの印(学級の授業でない文字)を「入れない時間」にする
function blockedFromBase(){
  const out = {};
  state.teachers.forEach(t=>{
    const row = state.base[t.id] || {}, hr = homeroomOf(t);
    Object.keys(row).forEach(key=>{
      const c = parseCell(row[key]);
      if(c.kind==='duty' || (c.kind==='homeroom' && !hr)) (out[t.id] = out[t.id] || {})[key] = normCell(row[key]);
    });
  });
  return out;
}
// 授業の text(マスに書く文字)を、学級から作る(担任の道徳などは、そのまま)
function lessonText(l){
  if(l.text && !/^\d/.test(l.text)) return l.text;
  if(!l.classes.length) return '';
  const g = l.classes[0].split('-')[0];
  if(l.classes.length===1) return l.classes[0];
  if(l.classes.every(c=>c.split('-')[0]===g && Number(c.split('-')[1])<10)) return g+'-'+l.classes.map(c=>c.split('-')[1]).join('');
  return l.classes[0];
}

//////////////////////// 入力の確かめ ////////////////////////
// 組む前に、担当表と条件におかしなところがないか調べる。{ errs:[…], warns:[…] }
function buildCheck(){
  const b = state.build, errs = [], warns = [];
  const slots = slotList(), classes = classList();
  const tName = id=>{ const t = state.teachers.find(x=>x.id===id); return t ? teacherLabel(t) : '(いない先生)'; };
  b.lessons.forEach((l, i)=>{
    const where = (i+1)+'行目('+lessonLabel(l)+')';
    if(!l.teachers.length) warns.push(where+': 先生が入っていません(先生なしで置きます)。');
    l.teachers.forEach(id=>{ if(!state.teachers.some(t=>t.id===id)) errs.push(where+': 先生が、基本時間割の先生の一覧にいません。'); });
    if(!l.classes.length) errs.push(where+': 学級が入っていません。');
    l.classes.forEach(c=>{ if(!classes.some(x=>x.id===c)) errs.push(where+': 「'+c+'」は、設定の学級数にありません。'); });
    if(l.room && !b.rooms.some(r=>r.name===l.room)) warns.push(where+': 教室「'+l.room+'」が「③ 教室と決まり」にありません(教室の重なりは調べません)。');
  });
  // 学級ごとの週の時数と、置けるコマの数
  classes.forEach(c=>{
    const n = b.lessons.filter(l=>l.classes.includes(c.id)).reduce((a,l)=>a+l.perWeek, 0);
    const cap = slots.filter(s=>!isFlexSlot(c.grade, s.key)).length;
    if(n > cap) errs.push(c.label+': 担当表の時数の合計が '+n+' で、置けるコマ('+cap+')より多いです。');
    else if(n < cap) warns.push(c.label+': 担当表の時数の合計が '+n+' で、置けるコマ('+cap+')より少ないです(空きコマができます)。');
  });
  // 先生ごとの週の時数と、入れる時間の数
  state.teachers.forEach(t=>{
    const n = b.lessons.filter(l=>l.teachers.includes(t.id)).reduce((a,l)=>a+l.perWeek, 0);
    if(!n) return;
    const free = slots.filter(s=>!(b.blocked[t.id]||{})[s.key]).length;
    if(n > free) errs.push(teacherLabel(t)+': 授業が週 '+n+' 時間で、入れる時間('+free+')より多いです。');
  });
  // 特別教室: 使う時数の合計が、コマの数 × 同時に使える数 より多いと置けない(学年でそろえる授業は、同じ時間なので1つと数えない)
  b.rooms.forEach(r=>{
    const n = b.lessons.filter(l=>l.room===r.name).reduce((a,l)=>a+l.perWeek, 0);
    if(n > slots.length*r.count) errs.push(r.name+': 使う授業が週 '+n+' 時間で、使える数('+slots.length+'コマ × '+r.count+' = '+(slots.length*r.count)+')より多いです。「同時に使える数」を増やすか、使う授業を減らしてください。');
  });
  // 学年でそろえる授業は、時数と続き方が同じでなければならない
  syncGroups().forEach(g=>{
    const ls = g.lessons;
    if(ls.some(l=>l.perWeek!==ls[0].perWeek || l.block!==ls[0].block))
      errs.push(g.grade+'年の'+g.subject+'(学年でそろえる): 学級ごとの週の時数か「2時間続き」が違います。そろえてください。');
  });
  // 固定したコマ
  Object.keys(b.pinned).forEach(id=>{ if(!b.lessons.some(l=>l.id===id)) delete b.pinned[id]; });
  return { errs, warns, tName };
}
function lessonLabel(l){
  const cl = l.classes.map(c=>c.replace('-','年')+'組').join('・');
  const ts = l.teachers.map(id=>{ const t = state.teachers.find(x=>x.id===id); return t ? teacherLabel(t) : '?'; }).join('・');
  return cl+' '+(l.subject||'')+(ts ? ' '+ts : '');
}
function syncGroups(){
  const g = {};
  state.build.lessons.filter(l=>l.sync && l.classes.length).forEach(l=>{
    const grade = Number(l.classes[0].split('-')[0]), k = grade+'|'+l.subject;
    (g[k] = g[k] || { grade, subject:l.subject, lessons:[] }).lessons.push(l);
  });
  return Object.values(g);
}

//////////////////////// 組む(計算) ////////////////////////
// 戻り値は Promise<{ placements, hard, soft, notes }>。onProgress(割合 0〜1, 今のいちばんよい hard, soft) を時々呼ぶ。
function buildSolve(onProgress, stopFlag){
  const b = state.build, rules = b.rules;
  const slots = slotList(), S = slots.length;
  const sIdx = {}; slots.forEach((s,i)=>sIdx[s.key] = i);
  const days = [...new Set(slots.map(s=>s.wd))], dayOf = slots.map(s=>days.indexOf(s.wd)), D = days.length;
  const teachers = state.teachers.map(t=>t.id), tIdx = {}; teachers.forEach((id,i)=>tIdx[id] = i);
  const classes = classList(), cIdx = {}; classes.forEach((c,i)=>cIdx[c.id] = i);
  const rooms = b.rooms, rIdx = {}; rooms.forEach((r,i)=>rIdx[r.name] = i);
  const subjList = [...new Set(b.lessons.map(l=>l.subject))], subIdx = {}; subjList.forEach((s,i)=>subIdx[s] = i);
  const SUB = subjList.length || 1;

  // 置く単位: { lessons:[授業の番号], len, ts:[先生], cs:[学級], rs:[教室], subs:[[学級, 教科, 1日に何回まで]], dom:[置ける始まりのコマ], fixed:始まりのコマ|-1 }
  const units = [];
  const groupsOf = [];   // 学年でそろえる授業は、まとめて1つの単位に
  const used = new Set();
  syncGroups().forEach(g=>{ groupsOf.push(g.lessons); g.lessons.forEach(l=>used.add(l.id)); });
  b.lessons.forEach(l=>{ if(!used.has(l.id)) groupsOf.push([l]); });
  groupsOf.forEach(ls=>{
    const l0 = ls[0];
    if(!l0.perWeek) return;
    const doubles = l0.block===2 ? Math.floor(l0.perWeek/2) : 0, singles = l0.perWeek - doubles*2;
    const ts = [...new Set(ls.flatMap(l=>l.teachers).filter(id=>tIdx[id]!=null).map(id=>tIdx[id]))];
    const cs = [...new Set(ls.flatMap(l=>l.classes).filter(c=>cIdx[c]!=null).map(c=>cIdx[c]))];
    const rs = ls.filter(l=>l.room && rIdx[l.room]!=null).map(l=>rIdx[l.room]);
    const maxDay = Math.ceil(l0.perWeek / D) || 1;   // 週の時数が曜日の数より多い教科は、1日2回になってもよい
    const subs = []; ls.forEach(l=>l.classes.forEach(c=>{ if(cIdx[c]!=null) subs.push([cIdx[c], subIdx[l.subject], maxDay]); }));
    const pins = (b.pinned[l0.id] || []).filter(x=>sIdx[x.key]!=null);
    const mk = len=>{
      const dom = [];
      for(let s=0; s<S; s++){
        if(len===2){
          if(s+1>=S || dayOf[s+1]!==dayOf[s]) continue;
          if(rules.noLunchBlock && slots[s].p===Number(rules.lunchAfter)) continue;
        }
        let ok = true;
        for(let k=0; k<len && ok; k++){
          const key = slots[s+k].key;
          if(ls.some(l=>l.teachers.some(id=>(b.blocked[id]||{})[key]))) ok = false;
          if(ls.some(l=>l.classes.some(c=>isFlexSlot(Number(c.split('-')[0]), key)))) ok = false;
        }
        if(ok) dom.push(s);
      }
      return dom;
    };
    const dom1 = mk(1), dom2 = doubles ? mk(2) : [];
    for(let i=0; i<doubles; i++) units.push({ lessons:ls.map(l=>l.id), len:2, ts, cs, rs, subs, dom:dom2.length ? dom2 : mk(1).filter(s=>s+1<S && dayOf[s+1]===dayOf[s]), fixed:-1 });
    for(let i=0; i<singles; i++) units.push({ lessons:ls.map(l=>l.id), len:1, ts, cs, rs, subs, dom:dom1.length ? dom1 : slots.map((_,i)=>i), fixed:-1 });
    // 固定したコマ: 同じ長さ(1時間か2時間続き)の単位に割り当てる
    const mine = units.filter(u=>u.lessons[0]===l0.id);
    pins.forEach(p=>{ const u = mine.find(x=>x.fixed<0 && x.len===p.len); if(u) u.fixed = sIdx[p.key]; });
  });
  units.forEach(u=>{ if(!u.dom.length) u.dom = slots.map((_,i)=>i); });

  // 重なりの表
  const T = teachers.length, C = classes.length, R = rooms.length;
  const tOcc = new Int16Array(T*S), cOcc = new Int16Array(C*S), rOcc = new Int16Array(Math.max(1,R)*S);
  const daySub = new Int16Array(C*SUB*D);        // 学級・教科・曜日ごとの回数
  const tDay = new Int16Array(T*D);              // 先生・曜日ごとの授業の数
  const rCap = rooms.map(r=>r.count);
  const W_HARD = 1000, W_DAY = 30, W_TDAY = 5;
  const maxT = Number(rules.maxTeacherPerDay)||0;
  const pos = new Int32Array(units.length).fill(-1);

  // 単位 u を始まり s に置いたときに増える「悪さ」(置く前の表で数える)
  function costAt(u, s){
    let c = 0;
    for(let k=0; k<u.len; k++){
      const x = s+k;
      for(const t of u.ts) c += W_HARD * tOcc[t*S+x];
      for(const cl of u.cs) c += W_HARD * cOcc[cl*S+x];
      for(const r of u.rs){ const n = rOcc[r*S+x]; if(n >= rCap[r]) c += W_HARD; }
    }
    const d = dayOf[s];
    if(rules.oncePerDay) for(const [cl, sb, mx] of u.subs){ const n = daySub[(cl*SUB+sb)*D+d]; if(n >= mx) c += W_DAY * (n - mx + 1); }
    if(maxT) for(const t of u.ts){ const n = tDay[t*D+d] + u.len; if(n > maxT) c += W_TDAY * Math.min(u.len, n - maxT); }
    return c;
  }
  function place(u, s, sign){
    for(let k=0; k<u.len; k++){
      const x = s+k;
      for(const t of u.ts) tOcc[t*S+x] += sign;
      for(const cl of u.cs) cOcc[cl*S+x] += sign;
      for(const r of u.rs) rOcc[r*S+x] += sign;
    }
    const d = dayOf[s];
    for(const [cl, sb] of u.subs) daySub[(cl*SUB+sb)*D+d] += sign;
    for(const t of u.ts) tDay[t*D+d] += sign*u.len;
  }
  function totalCost(){
    // 全体の悪さ(重なりの数 hard と、決まりに合わない数 soft)を数え直す
    let hard = 0, soft = 0;
    for(let i=0; i<T*S; i++) if(tOcc[i]>1) hard += tOcc[i]-1;
    for(let i=0; i<C*S; i++) if(cOcc[i]>1) hard += cOcc[i]-1;
    for(let r=0; r<R; r++) for(let x=0; x<S; x++) if(rOcc[r*S+x] > rCap[r]) hard += rOcc[r*S+x]-rCap[r];
    if(rules.oncePerDay){
      const seen = new Set();
      units.forEach(u=>u.subs.forEach(([cl, sb, mx])=>{
        for(let d=0; d<D; d++){ const k = (cl*SUB+sb)*D+d; if(seen.has(k)) continue; seen.add(k); const n = daySub[k]; if(n > mx) soft += n - mx; }
      }));
    }
    if(maxT) for(let i=0; i<T*D; i++) if(tDay[i] > maxT) soft += tDay[i]-maxT;
    return { hard, soft };
  }
  const rnd = Math.random;
  // はじめの案: 固定したものを置き、残りは置ける時間の少ないものから、悪さのいちばん少ない時間に置く
  units.forEach((u,i)=>{ if(u.fixed>=0){ pos[i] = u.fixed; place(u, u.fixed, 1); } });
  const order = units.map((u,i)=>i).filter(i=>units[i].fixed<0).sort((a,b)=>(units[a].dom.length/units[a].len - units[b].dom.length/units[b].len) || (units[b].cs.length+units[b].ts.length - units[a].cs.length-units[a].ts.length));
  order.forEach(i=>{
    const u = units[i];
    let best = [], bc = Infinity;
    for(const s of u.dom){ const c = costAt(u, s); if(c < bc){ bc = c; best = [s]; } else if(c===bc) best.push(s); }
    const s = best[Math.floor(rnd()*best.length)];
    pos[i] = s; place(u, s, 1);
  });
  const movable = order;
  // 同じ学級を持つ単位どうし(入れ替えの相手を探すため)
  const byClass = classes.map(()=>[]);
  movable.forEach(i=>units[i].cs.forEach(c=>byClass[c].push(i)));

  let cur = totalCost(), curScore = cur.hard*W_HARD + cur.soft;
  let bestPos = pos.slice(), bestCost = cur;
  const start = Date.now(), limit = BUILD_SECONDS*1000;
  let temp = 60;
  return new Promise(resolve=>{
    function step(){
      const t0 = Date.now();
      while(Date.now()-t0 < 60){
        for(let it=0; it<2000; it++){
          if(!movable.length) break;
          const i = movable[Math.floor(rnd()*movable.length)], u = units[i], a = pos[i];
          if(rnd() < 0.5 && u.cs.length){
            // 入れ替え: 同じ学級の別の単位と、時間を取り替える(学級の空きを作らずに動かせる)
            const list = byClass[u.cs[Math.floor(rnd()*u.cs.length)]];
            const j = list[Math.floor(rnd()*list.length)], v = units[j], bpos = pos[j];
            if(j===i || v.len!==u.len || !u.dom.includes(bpos) || !v.dom.includes(a)) continue;
            place(u, a, -1); place(v, bpos, -1);
            const before = costAt(u, a) + (place(u, a, 1), costAt(v, bpos)); place(u, a, -1);
            const after = costAt(u, bpos) + (place(u, bpos, 1), costAt(v, a)); place(u, bpos, -1);
            const delta = after - before;
            if(delta <= 0 || rnd() < Math.exp(-delta/temp)){ place(u, bpos, 1); place(v, a, 1); pos[i] = bpos; pos[j] = a; curScore += delta; }
            else { place(u, a, 1); place(v, bpos, 1); }
          } else {
            // 動かす: 置ける時間のどこかへ
            const s = u.dom[Math.floor(rnd()*u.dom.length)];
            if(s===a) continue;
            place(u, a, -1);
            const delta = costAt(u, s) - costAt(u, a);
            if(delta <= 0 || rnd() < Math.exp(-delta/temp)){ place(u, s, 1); pos[i] = s; curScore += delta; }
            else place(u, a, 1);
          }
        }
        temp = Math.max(0.5, temp*0.995);
      }
      const now = totalCost();
      curScore = now.hard*W_HARD + now.soft;
      if(now.hard < bestCost.hard || (now.hard===bestCost.hard && now.soft < bestCost.soft)){ bestCost = now; bestPos = pos.slice(); }
      // 行き詰まったら少し温め直す
      if(temp <= 0.6 && (bestCost.hard>0 || bestCost.soft>0)) temp = 20;
      const elapsed = Date.now()-start;
      onProgress && onProgress(Math.min(1, elapsed/limit), bestCost.hard, bestCost.soft);
      if((bestCost.hard===0 && bestCost.soft===0) || elapsed >= limit || (stopFlag && stopFlag.stop)){ finish(); return; }
      setTimeout(step, 0);
    }
    function finish(){
      const placements = {}, outUnits = [];
      units.forEach((u,i)=>{
        const s = bestPos[i];
        outUnits.push({ lessons:u.lessons, key:slots[s].key, len:u.len });
        for(let k=0; k<u.len; k++) u.lessons.forEach(id=>(placements[id] = placements[id] || []).push(slots[s+k].key));
      });
      resolve({ createdAt:new Date().toISOString(), placements, units:outUnits, hard:bestCost.hard, soft:bestCost.soft });
    }
    setTimeout(step, 0);
  });
}

//////////////////////// 案を調べる ////////////////////////
// 案(placements)から、学級・先生ごとのマスと、重なり・決まりに合わないところを作る
function proposalView(pr){
  const b = state.build, slots = slotList();
  const byClass = {}, byTeacher = {}, issues = [];
  classList().forEach(c=>{ byClass[c.id] = {}; });
  state.teachers.forEach(t=>{ byTeacher[t.id] = {}; });
  b.lessons.forEach(l=>{
    (pr.placements[l.id] || []).forEach(key=>{
      l.classes.forEach(c=>{ if(byClass[c]) (byClass[c][key] = byClass[c][key] || []).push(l); });
      l.teachers.forEach(t=>{ if(byTeacher[t]) (byTeacher[t][key] = byTeacher[t][key] || []).push(l); });
    });
  });
  const clash = { c:{}, t:{} };
  Object.keys(byClass).forEach(c=>Object.keys(byClass[c]).forEach(k=>{ if(byClass[c][k].length>1){ clash.c[c+'|'+k] = true; issues.push(c.replace('-','年')+'組の'+slotLabel(k)+'に、授業が '+byClass[c][k].length+' つ重なっています。'); } }));
  Object.keys(byTeacher).forEach(t=>Object.keys(byTeacher[t]).forEach(k=>{
    const n = byTeacher[t][k].length + ((b.blocked[t]||{})[k] ? 1 : 0);
    if(n>1){ clash.t[t+'|'+k] = true; const tt = state.teachers.find(x=>x.id===t); issues.push(teacherLabel(tt)+'の'+slotLabel(k)+'に、授業や予定が重なっています。'); }
  }));
  b.rooms.forEach(r=>slots.forEach(s=>{
    const n = b.lessons.filter(l=>l.room===r.name && (pr.placements[l.id]||[]).includes(s.key)).length;
    if(n > r.count) issues.push(r.name+'を、'+slotLabel(s.key)+'に '+n+' 学級が使います(使えるのは '+r.count+')。');
  }));
  const dayIssues = [];
  if(b.rules.oncePerDay){
    const D = dayList().length;
    Object.keys(byClass).forEach(c=>{
      const cnt = {};
      Object.keys(byClass[c]).forEach(k=>byClass[c][k].forEach(l=>{ const wd = k.split('-')[0]; const kk = l.subject+'|'+wd; (cnt[kk] = cnt[kk] || new Set()).add(l.id+':'+(l.block===2 ? 'b' : k)); }));
      Object.keys(cnt).forEach(kk=>{
        const [sub, wd] = kk.split('|');
        const l = b.lessons.find(x=>x.subject===sub && x.classes.includes(c));
        const mx = Math.ceil(((l && l.perWeek)||1)/D);
        // 2時間続きは1回と数える
        const keys = Object.keys(byClass[c]).filter(k=>k.split('-')[0]===wd && byClass[c][k].some(x=>x.subject===sub));
        let n = 0; keys.sort((a,b)=>Number(a.split('-')[1])-Number(b.split('-')[1])).forEach((k,i)=>{ if(i===0 || Number(k.split('-')[1]) !== Number(keys[i-1].split('-')[1])+1) n++; });
        if(n > mx) dayIssues.push(c.replace('-','年')+'組の'+CONFIG.weekdays[wd]+'曜に、'+sub+'が '+n+' 回あります。');
      });
    });
  }
  return { byClass, byTeacher, clash, issues, dayIssues };
}

//////////////////////// 画面 ////////////////////////
let buildRunning = null;   // 組んでいる最中 { stop:false }
TABS.build = {
  render(){
    if(!state.build) state.build = emptyBuild();
    const step = BUILD_STEPS.some(s=>s[0]===view.buildStep) ? view.buildStep : 'lessons';
    const el = $('tab-build');
    el.innerHTML = '<div class="toolbar"><h2>時間割を組む</h2><span class="hint">担当表と条件から、基本時間割の案を自動で作ります。できた案を見比べて、よければ基本時間割にします。</span></div>'
      + '<div class="toolbar"><span class="seg" id="bStepSeg">'
      + BUILD_STEPS.map(([k,l])=>'<button data-step="'+k+'"'+(k===step?' class="active"':'')+'>'+l+'</button>').join('')
      + '</span></div><div id="bBody"></div>';
    el.querySelectorAll('#bStepSeg button').forEach(bt=>bt.addEventListener('click', ()=>{ view.buildStep = bt.dataset.step; savePref(); renderAll(); }));
    ({ lessons:renderLessons, blocked:renderBlocked, rules:renderRules, solve:renderSolve })[step]();
  }
};

// ① 担当表
function renderLessons(){
  const b = state.build, d = dis();
  const tOpts = sel => '<option value=""></option>'+state.teachers.map(t=>'<option value="'+esc(t.id)+'"'+(t.id===sel?' selected':'')+'>'+esc(teacherLabel(t))+'</option>').join('');
  const subjOpts = [...new Set([...state.subjects.map(s=>s.name), ...Object.keys(CONFIG.mergeSubjects), ...Object.values(CONFIG.homeroomSubjects), ...b.lessons.map(l=>l.subject)])].filter(Boolean);
  const total = b.lessons.reduce((a,l)=>a+l.perWeek, 0);
  $('bBody').innerHTML = '<div class="toolbar">'
    + '<button class="edit-act" data-act="buildFromBase">今の基本時間割から担当表を作る</button>'
    + '<button class="edit-act" data-act="buildAddLesson">＋ 行を足す</button>'
    + '<span class="hint">全部で '+b.lessons.length+' 行、週 '+total+' 時間</span></div>'
    + '<details class="howto"><summary>担当表の書き方</summary><ul>'
    + '<li>1行が1つの授業です。どの先生が、どの学級に、何の教科を、週何時間するかを書きます。</li>'
    + '<li><b>学級</b>: 「1-2」のように書きます。2学級の合同は「1-1,1-2」とカンマで区切ります。</li>'
    + '<li><b>先生</b>: 2人で一緒に入る授業(体育の合同、技術と家庭など)は、「2人目」にも入れます。</li>'
    + '<li><b>2時間続き</b>: チェックすると、2時間続けて置きます(週の時数が奇数なら、1つは1時間で置きます)。</li>'
    + '<li><b>学年でそろえる</b>: チェックした授業は、同じ学年・同じ教科のものを全部同じ時間に置きます(道徳・学活・総合など)。</li>'
    + '<li><b>担任の道徳・学活・総合</b>: 「マスの文字」が「道徳」「学活」「総合」「総/学」のものは、基本時間割の担任の先生の行にその文字で入ります。</li>'
    + '</ul></details>'
    + (b.lessons.length ? '' : '<div class="info-box">まだ担当表がありません。「今の基本時間割から担当表を作る」を押すと、今の基本時間割の授業から作ります(あとで直せます)。</div>')
    + '<div class="scroll-x"><table class="grid lessons"><thead><tr><th>#</th><th>学級</th><th>教科</th><th>先生</th><th>2人目</th><th>週の時数</th><th>2時間続き</th><th>教室</th><th>学年でそろえる</th><th>マスの文字</th><th></th></tr></thead><tbody>'
    + b.lessons.map((l,i)=>'<tr data-i="'+i+'"><td class="c">'+(i+1)+'</td>'
      + '<td><input type="text" data-f="classes" value="'+esc(l.classes.join(','))+'" style="width:7em"'+d+'></td>'
      + '<td><input type="text" data-f="subject" list="bSubjList" value="'+esc(l.subject)+'" style="width:7em"'+d+'></td>'
      + '<td><select data-f="t0"'+d+'>'+tOpts(l.teachers[0])+'</select></td>'
      + '<td><select data-f="t1"'+d+'>'+tOpts(l.teachers[1])+'</select></td>'
      + '<td><input type="number" min="0" max="20" data-f="perWeek" value="'+l.perWeek+'" style="width:4em"'+d+'></td>'
      + '<td class="c"><input type="checkbox" data-f="block"'+(l.block===2?' checked':'')+d+'></td>'
      + '<td><select data-f="room"'+d+'><option value=""></option>'+b.rooms.map(r=>'<option'+(r.name===l.room?' selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select></td>'
      + '<td class="c"><input type="checkbox" data-f="sync"'+(l.sync?' checked':'')+d+'></td>'
      + '<td class="c">'+esc(lessonText(l))+'</td>'
      + '<td><button class="small danger edit-act" data-act="buildDelLesson" data-i="'+i+'"'+d+'>削除</button></td></tr>').join('')
    + '</tbody></table></div><datalist id="bSubjList">'+subjOpts.map(s=>'<option value="'+esc(s)+'">').join('')+'</datalist>'
    + checkHtml();
  $('bBody').querySelectorAll('tr[data-i] [data-f]').forEach(inp=>inp.addEventListener('change', ()=>{
    if(!editing){ renderAll(); return; }
    const l = b.lessons[Number(inp.closest('tr').dataset.i)], f = inp.dataset.f;
    if(f==='classes') l.classes = String(inp.value).normalize('NFKC').split(/[,、\s]+/).map(x=>normCell(x)).filter(Boolean);
    else if(f==='subject') l.subject = String(inp.value).trim();
    else if(f==='t0' || f==='t1'){ const ts = [l.teachers[0]||'', l.teachers[1]||'']; ts[f==='t0'?0:1] = inp.value; l.teachers = ts.filter(Boolean); }
    else if(f==='perWeek') l.perWeek = Math.max(0, Math.min(20, Number(inp.value)||0));
    else if(f==='block') l.block = inp.checked ? 2 : 1;
    else if(f==='room') l.room = inp.value;
    else if(f==='sync') l.sync = inp.checked;
    if(f==='classes' && /^\d/.test(l.text||'')) l.text = '';
    markDirty(); renderAll();
  }));
}
function checkHtml(){
  const c = buildCheck();
  if(!c.errs.length && !c.warns.length) return state.build.lessons.length ? '<div class="ok-box">✓ 担当表と条件に、おかしなところは見つかりませんでした。</div>' : '';
  return (c.errs.length ? '<div class="warn-box"><b>直さないと組めないところ('+c.errs.length+'件)</b><ul>'+c.errs.map(x=>'<li class="err">'+esc(x)+'</li>').join('')+'</ul></div>' : '')
    + (c.warns.length ? '<div class="info-box"><b>確かめてください('+c.warns.length+'件)</b><ul>'+c.warns.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>' : '');
}
ACTIONS.buildFromBase = ()=>{
  const b = state.build;
  const n = state.teachers.reduce((a,t)=>a+teacherLoad(t), 0);
  if(!n){ alert('基本時間割に授業が入っていません。担当表は「＋ 行を足す」で書いてください。'); return; }
  if(b.lessons.length && !confirm('今の担当表('+b.lessons.length+'行)を消して、今の基本時間割から作り直します。\n固定したコマと、作った案も消えます。よろしいですか？')) return;
  b.lessons = lessonsFromBase();
  b.pinned = {}; b.proposal = null;
  if(!Object.keys(b.blocked).length) b.blocked = blockedFromBase();
  markDirty(); renderAll();
  setStatus('担当表を作りました('+b.lessons.length+'行)', 'saved');
};
ACTIONS.buildAddLesson = ()=>{ state.build.lessons.push({ id:newId('L'), teachers:[], classes:[], subject:'', text:'', perWeek:1, block:1, room:'', sync:false }); markDirty(); renderAll(); };
ACTIONS.buildDelLesson = el=>{
  const i = Number(el.dataset.i), l = state.build.lessons[i];
  if(!confirm((i+1)+'行目('+lessonLabel(l)+')を削除します。よろしいですか？')) return;
  state.build.lessons.splice(i, 1); delete state.build.pinned[l.id];
  markDirty(); renderAll();
};

// ② 入れない時間(先生ごと。基本時間割の「教員」の表と同じ形)
let blockedGrid = null;
function renderBlocked(){
  const b = state.build;
  $('bBody').innerHTML = '<div class="toolbar"><button class="edit-act" data-act="buildBlockedFromBase">今の基本時間割の会議の印から作る</button>'
    + '<span class="hint">授業を入れない時間のマスに、「企画」「×」などの文字を入れます。文字は、採用したとき基本時間割にもそのまま残ります。</span></div>'
    + '<div id="bGrid"></div>';
  const cols = [{ label:'教員', width:'7em', sticky:true }, ...slotCols(), { label:'授業', group:'計', first:true, width:'3em' }];
  blockedGrid = createGrid({
    wrap:$('bGrid'), cols, rows:state.teachers.length,
    cell(r, c){
      const t = state.teachers[r];
      if(c===0) return { text:teacherLabel(t), cls:'g-ro' };
      if(c===cols.length-1) return { text:String(b.lessons.filter(l=>l.teachers.includes(t.id)).reduce((a,l)=>a+l.perWeek,0)), cls:'g-ro', title:'担当表の週の時数' };
      const v = (b.blocked[t.id]||{})[cols[c].slot] || '';
      return { text:v, cls:v ? 'k-duty' : '' };
    },
    commit(list){
      list.forEach(({ r, c, val })=>{
        if(c===0 || c===cols.length-1) return;
        const t = state.teachers[r]; if(!t) return;
        const row = b.blocked[t.id] = b.blocked[t.id] || {}, v = normCell(val);
        if(v) row[cols[c].slot] = v; else delete row[cols[c].slot];
      });
      markDirty(); blockedGrid.refresh();
    },
    editable: ()=>editing,
    listFor: c => (c>0 && c<cols.length-1) ? 'cellList' : '',
  });
  $('cellList').innerHTML = [...CONFIG.dutyMarks, '出張', '勤務外'].map(v=>'<option value="'+esc(v)+'">').join('');
}
ACTIONS.buildBlockedFromBase = ()=>{
  if(Object.keys(state.build.blocked).length && !confirm('今の「入れない時間」を消して、今の基本時間割の会議の印から作り直します。よろしいですか？')) return;
  state.build.blocked = blockedFromBase(); markDirty(); renderAll();
};

// ③ 教室と決まり
function renderRules(){
  const b = state.build, r = b.rules, d = dis();
  $('bBody').innerHTML = '<div class="settings">'
    + '<section><h2>特別教室</h2><p class="hint">同じ時間に使える学級の数を決めます(体育館を2学級で使えるなら 2)。担当表の「教室」で、授業ごとに選びます。</p>'
    + '<table class="grid"><thead><tr><th>教室の名前</th><th>同時に使える数</th><th>使う授業</th><th></th></tr></thead><tbody>'
    + b.rooms.map((x,i)=>'<tr><td><input type="text" data-room="'+i+'" data-rf="name" value="'+esc(x.name)+'" style="width:10em"'+d+'></td>'
      + '<td><input type="number" min="1" max="9" data-room="'+i+'" data-rf="count" value="'+x.count+'" style="width:4em"'+d+'></td>'
      + '<td class="c">'+b.lessons.filter(l=>l.room===x.name).length+' 行</td>'
      + '<td><button class="small danger edit-act" data-act="buildDelRoom" data-i="'+i+'"'+d+'>削除</button></td></tr>').join('')
    + '</tbody></table><div class="line"><button class="edit-act" data-act="buildAddRoom"'+d+'>＋ 教室を足す</button>'
    + '<button class="edit-act" data-act="buildRoomBySubject"'+d+'>教科で教室をまとめて決める</button></div></section>'
    + '<section><h2>教科の並べ方</h2>'
    + '<div class="row"><label><input type="checkbox" data-rule="oncePerDay"'+(r.oncePerDay?' checked':'')+d+'> 同じ学級の同じ教科は、1日1回まで(2時間続きは1回と数えます。週の時数が曜日の数より多い教科は、2回の日があってもよい)</label></div>'
    + '<div class="row"><label><input type="checkbox" data-rule="noLunchBlock"'+(r.noLunchBlock?' checked':'')+d+'> 2時間続きは、昼休みをはさまない(</label><input type="number" min="1" max="8" data-rule="lunchAfter" value="'+(Number(r.lunchAfter)||4)+'" style="width:3.5em"'+d+'> 時間目のあとが昼休み)</div>'
    + '<div class="row"><label>先生の1日の授業は <input type="number" min="0" max="8" data-rule="maxTeacherPerDay" value="'+(Number(r.maxTeacherPerDay)||0)+'" style="width:3.5em"'+d+'> コマまで(0 は決めない。できるだけ守ります)</label></div>'
    + '<p class="hint">先生・学級・特別教室が重ならないことは、必ず守ります。並べ方の決まりは、どうしても守れないときは守れないまま案を出し、案の画面にお知らせを出します。</p></section>'
    + '</div>';
  $('bBody').querySelectorAll('[data-room]').forEach(inp=>inp.addEventListener('change', ()=>{
    if(!editing){ renderAll(); return; }
    const x = b.rooms[Number(inp.dataset.room)];
    if(inp.dataset.rf==='name'){ const old = x.name; x.name = inp.value.trim(); b.lessons.forEach(l=>{ if(l.room===old) l.room = x.name; }); }
    else x.count = Math.max(1, Number(inp.value)||1);
    markDirty(); renderAll();
  }));
  $('bBody').querySelectorAll('[data-rule]').forEach(inp=>inp.addEventListener('change', ()=>{
    if(!editing){ renderAll(); return; }
    r[inp.dataset.rule] = inp.type==='checkbox' ? inp.checked : Number(inp.value)||0;
    markDirty(); renderAll();
  }));
}
ACTIONS.buildAddRoom = ()=>{ state.build.rooms.push({ name:'教室'+(state.build.rooms.length+1), count:1 }); markDirty(); renderAll(); };
ACTIONS.buildDelRoom = el=>{
  const x = state.build.rooms[Number(el.dataset.i)];
  if(!confirm('教室「'+x.name+'」を削除します(担当表の「教室」も空になります)。よろしいですか？')) return;
  state.build.lessons.forEach(l=>{ if(l.room===x.name) l.room = ''; });
  state.build.rooms.splice(Number(el.dataset.i), 1); markDirty(); renderAll();
};
ACTIONS.buildRoomBySubject = ()=>{
  const b = state.build;
  if(!b.rooms.length){ alert('先に「＋ 教室を足す」で教室を作ってください。'); return; }
  const sub = prompt('どの教科の授業に教室を決めますか？(教科の名前。例: 理科)'); if(!sub) return;
  const room = prompt('使う教室の名前は？('+b.rooms.map(r=>r.name).join('・')+')'); if(!room) return;
  if(!b.rooms.some(r=>r.name===room.trim())){ alert('「'+room+'」という教室はありません。'); return; }
  let n = 0; b.lessons.forEach(l=>{ if(l.subject===sub.trim() || subjectShort(l.subject)===sub.trim()){ l.room = room.trim(); n++; } });
  alert(n ? n+' 行の授業の教室を「'+room.trim()+'」にしました。' : '「'+sub+'」の授業が担当表にありません。');
  if(n){ markDirty(); renderAll(); }
};

// ④ 組む・案を見る
function renderSolve(){
  const b = state.build, pr = b.proposal;
  const c = buildCheck();
  const mode = ['class','teacher'].includes(view.buildView) ? view.buildView : 'class';
  let html = '<div class="toolbar">'
    + '<button class="edit-act primary" data-act="buildRun"'+(buildRunning?' disabled':'')+'>▶ 自動で組む</button>'
    + (buildRunning ? '<button data-act="buildStop">止める</button><span id="bProg" class="hint">組んでいます…</span>' : '')
    + (pr && !buildRunning ? '<button class="edit-act" data-act="buildAdopt">✔ この案を基本時間割にする</button><button class="edit-act" data-act="buildClearPins">固定をすべて外す</button>' : '')
    + '</div>';
  if(c.errs.length) html += checkHtml();
  html += '<p class="hint">組むのに最大 '+BUILD_SECONDS+' 秒ほどかかります。押すたびに違う案ができます。案のマスをクリックすると、そのコマを<b>固定</b>します(太い枠)。固定したコマはそのままで、もう一度「自動で組む」と残りだけを組み直します。</p>';
  if(pr){
    const v = proposalView(pr);
    const nPin = Object.values(b.pinned).reduce((a,x)=>a+x.length, 0);
    html += '<div class="toolbar"><span class="seg" id="bViewSeg"><button data-v="class"'+(mode==='class'?' class="active"':'')+'>生徒(学級)</button><button data-v="teacher"'+(mode==='teacher'?' class="active"':'')+'>教員</button></span>'
      + '<span class="hint">案を作った日時: '+esc(new Date(pr.createdAt).toLocaleString('ja-JP'))+'　固定したコマ: '+nPin+'</span></div>';
    html += v.issues.length ? '<div class="warn-box"><b>重なり('+v.issues.length+'件)</b>: 条件を全部は満たせませんでした。もう一度組むか、担当表・入れない時間を見直してください。<ul>'+v.issues.slice(0,30).map(x=>'<li class="err">'+esc(x)+'</li>').join('')+'</ul></div>'
      : '<div class="ok-box">✓ 先生・学級・特別教室の重なりはありません。</div>';
    if(v.dayIssues.length) html += '<div class="info-box"><b>並べ方の決まりに合わないところ('+v.dayIssues.length+'件)</b><ul>'+v.dayIssues.slice(0,30).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>';
    html += '<div class="scroll-x" id="bProposal">'+(mode==='class' ? proposalClassTable(v) : proposalTeacherTable(v))+'</div>';
  } else if(!c.errs.length){
    html += '<div class="info-box">まだ案がありません。「▶ 自動で組む」を押してください。</div>';
  }
  $('bBody').innerHTML = html;
  $('bBody').querySelectorAll('#bViewSeg button').forEach(bt=>bt.addEventListener('click', ()=>{ view.buildView = bt.dataset.v; savePref(); renderAll(); }));
  $('bBody').querySelectorAll('td[data-pin]').forEach(td=>td.addEventListener('click', ()=>{
    if(!editing){ alert('固定するときは、上の「✏ 編集する」を押してください。'); return; }
    togglePin(td.dataset.pin, td.dataset.key); markDirty(); renderAll();
  }));
  attachTopScrolls && attachTopScrolls();
}
// 案の中で、その授業の、そのコマを含む単位(1時間か2時間続き)
function unitAt(lid, key){
  const pr = state.build.proposal; if(!pr || !pr.units) return null;
  const [wd, p] = key.split('-').map(Number);
  return pr.units.find(u=>u.lessons.includes(lid) && u.key.split('-')[0]===String(wd) && p>=Number(u.key.split('-')[1]) && p<Number(u.key.split('-')[1])+u.len) || null;
}
function isPinned(lid, key){
  const u = unitAt(lid, key); if(!u) return false;
  return (state.build.pinned[u.lessons[0]] || []).some(x=>x.key===u.key && x.len===u.len);
}
// マスをクリックしたとき: その単位を固定する/外す。学年でそろえる授業は、まとめて1つの単位なので、代表(lessons[0])に記録する
function togglePin(lid, key){
  const b = state.build, u = unitAt(lid, key); if(!u) return;
  const id = u.lessons[0], list = b.pinned[id] = b.pinned[id] || [];
  const i = list.findIndex(x=>x.key===u.key && x.len===u.len);
  if(i>=0) list.splice(i, 1); else list.push({ key:u.key, len:u.len });
  if(!list.length) delete b.pinned[id];
}
function proposalClassTable(v){
  const slots = slotList(), cls = classList();
  const head = '<thead><tr><th rowspan="2">学級</th>'+dayList().map(d=>'<th colspan="'+d.periods+'">'+CONFIG.weekdays[d.wd]+'</th>').join('')+'</tr><tr>'+slots.map(s=>'<th>'+s.p+'</th>').join('')+'</tr></thead>';
  return '<table class="grid counts proposal">'+head+'<tbody>'+cls.map(c=>'<tr><th class="l">'+esc(c.label)+'</th>'+slots.map(s=>{
    const ls = v.byClass[c.id][s.key] || [];
    if(isFlexSlot(c.grade, s.key)) return '<td class="c w-flex">変</td>';
    if(!ls.length) return '<td class="c"></td>';
    const l = ls[0], pin = ls.some(x=>isPinned(x.id, s.key));
    const txt = ls.map(x=>x.subject.includes('|') ? (CONFIG.mergeSubjects[x.subject]||x.subject) : subjectShort(x.subject)).join('/');
    return '<td class="c'+(v.clash.c[c.id+'|'+s.key]?' g-err':'')+(pin?' pinned':'')+'" data-pin="'+esc(l.id)+'" data-key="'+s.key+'" title="'+esc(ls.map(lessonLabel).join('\n'))+(pin?'\n(固定)':'')+'">'+esc(txt)+'</td>';
  }).join('')+'</tr>').join('')+'</tbody></table>';
}
function proposalTeacherTable(v){
  const slots = slotList(), b = state.build;
  const head = '<thead><tr><th rowspan="2">教員</th>'+dayList().map(d=>'<th colspan="'+d.periods+'">'+CONFIG.weekdays[d.wd]+'</th>').join('')+'</tr><tr>'+slots.map(s=>'<th>'+s.p+'</th>').join('')+'</tr></thead>';
  return '<table class="grid counts proposal">'+head+'<tbody>'+state.teachers.map(t=>'<tr><th class="l">'+esc(teacherLabel(t))+'</th>'+slots.map(s=>{
    const ls = v.byTeacher[t.id][s.key] || [], bl = (b.blocked[t.id]||{})[s.key];
    if(!ls.length) return '<td class="c'+(bl?' k-duty':'')+'">'+esc(bl||'')+'</td>';
    const l = ls[0], pin = ls.some(x=>isPinned(x.id, s.key));
    return '<td class="c'+(v.clash.t[t.id+'|'+s.key]?' g-err':'')+(pin?' pinned':'')+'" data-pin="'+esc(l.id)+'" data-key="'+s.key+'" title="'+esc(ls.map(lessonLabel).join('\n'))+(pin?'\n(固定)':'')+'">'+esc(ls.map(lessonText).join('/'))+'</td>';
  }).join('')+'</tr>').join('')+'</tbody></table>';
}
ACTIONS.buildRun = async ()=>{
  const c = buildCheck();
  if(c.errs.length){ alert('担当表か条件に、直さないと組めないところがあります('+c.errs.length+'件)。画面のお知らせを見て直してください。'); renderAll(); return; }
  if(!state.build.lessons.length){ alert('先に「① 担当表」を作ってください。'); return; }
  buildRunning = { stop:false };
  renderAll();
  const pr = await buildSolve((p, hard, soft)=>{
    const el = $('bProg'); if(el) el.textContent = '組んでいます… '+Math.round(p*100)+'%(今のいちばんよい案: 重なり '+hard+'、決まりに合わない '+soft+')';
  }, buildRunning);
  buildRunning = null;
  state.build.proposal = pr;
  markDirty(); renderAll();
  setStatus(pr.hard ? '案を作りました(重なりが '+pr.hard+' 残っています)' : '案を作りました(重なりなし)', pr.hard ? '' : 'saved');
};
ACTIONS.buildStop = ()=>{ if(buildRunning) buildRunning.stop = true; };
ACTIONS.buildClearPins = ()=>{
  if(!Object.keys(state.build.pinned).length) return;
  if(!confirm('固定したコマを、すべて外します。よろしいですか？')) return;
  state.build.pinned = {}; markDirty(); renderAll();
};
// 採用: 先生ごとの基本時間割を、案のとおりに書き直す(入れない時間の文字は残す)。先に今のファイルをバックアップに控える
ACTIONS.buildAdopt = async ()=>{
  const b = state.build, pr = b.proposal; if(!pr) return;
  const v = proposalView(pr);
  if(!confirm('この案を、基本時間割(教員の時間割)にします。'+(v.issues.length ? '\n\n※ 重なりが '+v.issues.length+' 件残っています。' : '')
    + '\n\n今の基本時間割の授業は、案のとおりに置き換わります(会議などの印は「入れない時間」のものになります)。'
    + (isSample ? '' : '\n先に、今のデータファイルを「'+BACKUP_DIR+'」フォルダに控えます。')+'\nよろしいですか？')) return;
  if(!isSample && mainHandle && dataDir){
    try{ await doSave(); await takeBackup(mainHandle, mainFy, false); }
    catch(e){ alert('バックアップを取れなかったので、やめました。\n'+e.message); return; }
  }
  pushUndo();
  const base = {};
  state.teachers.forEach(t=>{ base[t.id] = Object.assign({}, b.blocked[t.id] || {}); });
  b.lessons.forEach(l=>(pr.placements[l.id]||[]).forEach(key=>l.teachers.forEach(t=>{ if(base[t]) base[t][key] = base[t][key] && base[t][key]!==lessonText(l) ? base[t][key]+'/'+lessonText(l) : lessonText(l); })));
  state.base = base;
  markDirty();
  view.tab = 'base'; view.baseMode = 'teacher'; savePref(); renderAll();
  setStatus('案を基本時間割にしました(「↶ 元に戻す」で戻せます)', 'saved');
};
