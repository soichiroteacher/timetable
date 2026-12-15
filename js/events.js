'use strict';
// 行事予定アプリ(../school-events)のデータファイルを読み込み、日ごとの「登校日か」「①〜⑥」「行事」を控えておく。
//
// - 行事予定のファイルは読むだけで、書き換えない。
// - 読み込んだ内容は、このアプリのデータファイルの state.events に写しておく(ほかの先生は行事予定のファイルを開かなくても週の時間割を見られる)。
//   行事予定を直したときは、もう一度「行事予定を読み込む」を押して写し直す。
// - 祝日と登校日の判定は、行事予定アプリの computeNationalHolidays・getDayStatus・isSchoolDay と同じ結果になるように移したもの。
//   行事予定アプリの判定を変えたときは、ここも合わせて直すこと。

//////////////////////// 日付の道具 ////////////////////////
function dkey(y,m,d){ return y+'-'+pad2(m)+'-'+pad2(d); }
function daysInMonth(y,m){ return new Date(y, m, 0).getDate(); }
function dateToKey(d){ return dkey(d.getFullYear(), d.getMonth()+1, d.getDate()); }
function keyToDate(k){ const [y,m,d] = k.split('-').map(Number); return new Date(y, m-1, d); }
function addDays(k, n){ const d = keyToDate(k); d.setDate(d.getDate()+n); return dateToKey(d); }
// その日を含む週の月曜日
function mondayOf(k){ const d = keyToDate(k); const w = d.getDay(); return addDays(k, w===0 ? -6 : 1-w); }
function fiscalStart(fy){ return dkey(fy,4,1); }
function fiscalEnd(fy){ return dkey(fy+1,3,31); }
function mdLabel(k){ const d = keyToDate(k); return (d.getMonth()+1)+'/'+d.getDate()+'('+CONFIG.weekdays[d.getDay()]+')'; }

//////////////////////// 祝日(行事予定アプリと同じ計算) ////////////////////////
function nthWeekdayDate(year, month, weekday, n){
  const firstDow = new Date(year, month-1, 1).getDay();
  return 1 + (weekday - firstDow + 7) % 7 + (n-1)*7;
}
function vernalEquinoxDay(y){ return Math.floor(20.8431 + 0.242194*(y-1980) - Math.floor((y-1980)/4)); }
function autumnalEquinoxDay(y){ return Math.floor(23.2488 + 0.242194*(y-1980) - Math.floor((y-1980)/4)); }
// overrides: 行事予定アプリの holidayOverrides({ 'YYYY-MM-DD': { type:'add'|'remove', label } })
function computeNationalHolidays(year, overrides){
  const h = new Map();
  const add = (m,d,label)=>h.set(dkey(year,m,d), label);
  add(1,1,'元日'); add(1, nthWeekdayDate(year,1,1,2), '成人の日');
  add(2,11,'建国記念の日'); add(2,23,'天皇誕生日');
  add(3, vernalEquinoxDay(year), '春分の日');
  add(4,29,'昭和の日'); add(5,3,'憲法記念日'); add(5,4,'みどりの日'); add(5,5,'こどもの日');
  add(7, nthWeekdayDate(year,7,1,3), '海の日'); add(8,11,'山の日');
  add(9, nthWeekdayDate(year,9,1,3), '敬老の日'); add(9, autumnalEquinoxDay(year), '秋分の日');
  add(10, nthWeekdayDate(year,10,1,2), 'スポーツの日');
  add(11,3,'文化の日'); add(11,23,'勤労感謝の日');
  Object.keys(overrides||{}).forEach(key=>{
    if(!key.startsWith(year+'-')) return;
    const ov = overrides[key]; if(!ov) return;
    if(ov.type==='remove') h.delete(key);
    else if(ov.type==='add') h.set(key, ov.label || '祝日(手動追加)');
  });
  // 振替休日(日曜の祝日の次の、祝日でない日)
  Array.from(h.keys()).sort().forEach(k=>{
    const d = keyToDate(k);
    if(d.getDay()!==0) return;
    const next = new Date(d);
    do{ next.setDate(next.getDate()+1); }while(h.has(dateToKey(next)));
    h.set(dateToKey(next), '振替休日');
  });
  // 国民の休日(祝日にはさまれた平日)
  for(let m=1; m<=12; m++) for(let d=1; d<=daysInMonth(year,m); d++){
    const k = dkey(year,m,d);
    if(h.has(k)) continue;
    const dow = new Date(year,m-1,d).getDay();
    if(dow===0 || dow===6) continue;
    if(h.has(dateToKey(new Date(year,m-1,d-1))) && h.has(dateToKey(new Date(year,m-1,d+1)))) h.set(k, '国民の休日');
  }
  return h;
}

//////////////////////// 行事予定アプリの「教科」と「授業の記号」 ////////////////////////
// 2026-12-10 から、行事予定アプリでは、教科の一覧(subjects)と、①〜⑥に入れる記号の数え方(periodCodes)を
// 設定タブで決められるようになった。時間割も、読み込んだ行事予定のファイルにあれば、その決まりで読む。
// (無い古いファイルのときは、下の EVENTS_DEFAULT_CODES と CONFIG の教科を使う。行事予定アプリの初期値と同じ)
//   kind: 'lesson'(授業。「1」〜「9」は基本時間割の何時間目か、ほかの記号は教科の決まっていない授業)
//         'subject'(subject の教科の授業。今の行事予定アプリのファイルでは 'lesson' に subject が付いた形。eventCodeInfo でそろえる) / 'event'(行事) / 'absent'(欠時) / 'none'・''(数えない)
const EVENTS_DEFAULT_CODES = [
  { code:'道', kind:'subject', subject:'道徳' }, { code:'総', kind:'subject', subject:'総合' },
  { code:'学', kind:'subject', subject:'特別活動' }, { code:'音', kind:'subject', subject:'音楽' },
  { code:'欠', kind:'absent' }, { code:'●', kind:'lesson', label:'特別時間割' }, { code:'○', kind:'lesson', label:'学年時間割' },
  { code:'行', kind:'event' }, { code:'弁', kind:'none' },
];
// 記号の決まりを返す { kind, subject, label }。表にない記号は、行事予定アプリと同じく「授業」として数える
function eventCodeInfo(code){
  const list = (state.events && Array.isArray(state.events.periodCodes)) ? state.events.periodCodes : EVENTS_DEFAULT_CODES;
  const p = list.find(x=>x.code===code);
  if(!p) return { kind:'lesson', subject:'', label:'' };
  // 行事予定アプリは 2026-12-10 の途中で、'subject' をやめて「'lesson' + 教科(subject)」の形にした。どちらの形のファイルも、同じに読む
  const kind = p.kind==='lesson' && p.subject ? 'subject' : (p.kind || 'none');
  return { kind, subject:p.subject || '', label:p.label || '' };
}
// 必要時数と比べる教科の名前(行事予定のファイルの教科の一覧。無ければ CONFIG.requiredSubjects)
function requiredSubjectList(){
  const s = state.events && state.events.subjects;
  return Array.isArray(s) && s.length ? s.map(x=>x.name) : CONFIG.requiredSubjects;
}
// 時数の表の見出しに使う短い名前
function requiredShortOf(name){
  if(CONFIG.requiredShort[name]) return CONFIG.requiredShort[name];
  const s = state.events && Array.isArray(state.events.subjects) && state.events.subjects.find(x=>x.name===name);
  return (s && s.short) || name;
}
// 担任の先生が受け持つ教科か(道徳・総合・特別活動など。行事予定アプリで区分を「その他」にした教科)
function isHomeroomSubject(name){
  const s = state.events && Array.isArray(state.events.subjects) && state.events.subjects.find(x=>x.name===name);
  if(s) return s.kind==='その他';
  return ['道徳','総合','特別活動'].includes(name);
}

//////////////////////// 行事予定のファイルを写す ////////////////////////
// 戻り値は state.events に入れる形:
// { fileName, importedAt, fiscalYear, schoolName, classCounts:{1:3,...}, requiredHours:{1:{国語:140,...}}(ファイルにあれば),
//   extraHours:[{kind,note,hours:{1:4}}], inClassEvents:[{label,hours:{1:1}}], offPeriodDays:[休みなのに①〜⑥が残っている日](日付のない時数。2026-12-15 より前に読み込んだデータには無い),
//   days: { 'YYYY-MM-DD': { hol:'祝日名'(祝日のときだけ), school:{1:true,2:true,3:false}, periods:{1:['1','2',…6つ],…}, text:'行事' } } }
// 年度の中で「どれかの学年が登校日」か「行事の文字がある」日だけを入れる(入っていない日は休み)。
function convertEventsFile(o, fileName, grades){
  if(!o || typeof o!=='object' || !o.days || typeof o.days!=='object' || !o.meta)
    throw new Error('行事予定アプリのデータファイルではないようです。');
  const fy = Number(o.meta.fiscalYear);
  if(!(fy>=2000 && fy<=2100)) throw new Error('行事予定のファイルに年度が入っていません。');
  const overrides = o.holidayOverrides || {};
  const hol = { [fy]: computeNationalHolidays(fy, overrides), [fy+1]: computeNationalHolidays(fy+1, overrides) };
  // 古い形の行事予定ファイル(manualDayFlags: その日を登校日・休業日にする指定)は、行事予定アプリと同じく全学年の登校日の指定として読む
  const manual = o.manualDayFlags || {};
  const out = { fileName, importedAt:new Date().toISOString(), fiscalYear:fy, schoolName:String(o.meta.schoolName||''), classCounts:{}, days:{} };
  if(o.classCounts) Object.keys(o.classCounts).forEach(k=>{ const g = Number(k.replace('g','')); if(g) out.classCounts[g] = Number(o.classCounts[k])||0; });
  // 教科の一覧と授業の記号の表(2026-12-10 からの行事予定のファイルにある)。無ければ入れない(古い決まりで読む)
  if(Array.isArray(o.subjects) && o.subjects.some(x=>x && typeof x.name==='string' && x.name.trim())){
    out.subjects = o.subjects.filter(x=>x && typeof x.name==='string' && x.name.trim()).map(x=>({
      name:x.name.trim(), kind: x.kind==='その他' ? 'その他' : '教科',
      short: Array.isArray(x.aliases) && x.aliases.length ? String(x.aliases[0]) : '',
      aliases: Array.isArray(x.aliases) ? x.aliases.map(a=>String(a).normalize('NFKC').trim()).filter(Boolean) : [] }));
  }
  if(Array.isArray(o.periodCodes)){
    out.periodCodes = o.periodCodes.filter(p=>p && String(p.code||'').trim()).map(p=>({
      code:String(p.code).trim(), kind: typeof p.kind==='string' ? p.kind : 'lesson',
      subject: typeof p.subject==='string' ? p.subject : '', label: typeof p.label==='string' ? p.label : '' }));
  }
  const reqSubs = out.subjects ? out.subjects.map(x=>x.name) : CONFIG.requiredSubjects;
  // 必要時数(行事予定アプリの設定タブの値)。無ければ、時数のタブで標準時数(CONFIG.defaultRequiredHours)を使う
  if(o.requiredHours && typeof o.requiredHours==='object'){
    out.requiredHours = {};
    Object.keys(o.requiredHours).forEach(k=>{
      const g = Number(k.replace('g','')), src = o.requiredHours[k];
      if(!g || !src) return;
      out.requiredHours[g] = {};
      reqSubs.forEach(sub=>{ if(typeof src[sub]==='number') out.requiredHours[g][sub] = src[sub]; });
    });
  }
  // 日付のない時数(行事予定アプリの教育課程編成タブで、学年ごとに手で入れるもの)。無いファイルのときは空の一覧にする
  //   extraHours = 授業枠以外の時数(夏休みの活動など。年間の時数に足す)、inClassEvents = 教科授業内に実施する行事(身体計測など。年間の時数から引く)
  const perGrade = e => { const h = {}; grades.forEach(g=>{ const n = Number(e['g'+g]!==undefined ? e['g'+g] : e.hours); if(n>0 && Number.isFinite(n)) h[g] = n; }); return h; };   // hours: 学年を分ける前の古い形
  const listOf = a => (Array.isArray(a) ? a : []).filter(e=>e && typeof e==='object');
  out.extraHours = listOf(o.extraHourEntries).map(e=>({ kind: typeof e.kind==='string' && e.kind ? e.kind : '教科時数', note:String(e.note||''), hours:perGrade(e) }));
  out.inClassEvents = listOf(o.eventHourEntries).map(e=>({ label:String(e.label||''), hours:perGrade(e) }));
  const codeList = out.periodCodes || EVENTS_DEFAULT_CODES, kindOf = c => { const p = codeList.find(x=>x.code===c); return p ? p.kind || 'none' : 'lesson'; };
  out.offPeriodDays = [];
  for(let k = fiscalStart(fy); k <= fiscalEnd(fy); k = addDays(k, 1)){
    const d = keyToDate(k), dow = d.getDay();
    const holName = hol[d.getFullYear()].get(k) || '';
    const rec = o.days[k] || {};
    const school = {}, periods = {};
    grades.forEach(g=>{
      let ex = rec.schoolDay ? rec.schoolDay['g'+g] : null;
      if(typeof ex!=='boolean' && manual[k]) ex = manual[k].mode==='schoolday';
      school[g] = typeof ex==='boolean' ? ex : (!holName && dow!==0 && dow!==6);
      const p = (rec.periods && Array.isArray(rec.periods['g'+g])) ? rec.periods['g'+g] : [];
      periods[g] = Array.from({length:6}, (_, i)=>String(p[i]==null ? '' : p[i]).normalize('NFKC').trim());
    });
    const text = [rec.eventsAnnual, rec.eventsMonthly, rec.eventsTeacherOnlyAnnual, rec.eventsTeacherOnly, manual[k] && manual[k].label]
      .filter(Boolean).map(String).join('　');
    const anySchool = grades.some(g=>school[g]);
    // 休みの日に①〜⑥が残っていると、行事予定アプリは時数に数えるが、こちらは数えない。数が合わない原因になるので、時数の画面で知らせる
    if(grades.some(g=>!school[g] && periods[g].some(c=>c && !['none','absent','event'].includes(kindOf(c))))) out.offPeriodDays.push(k);
    if(!anySchool && !text && !holName) continue;
    const day = { school, periods };
    if(holName) day.hol = holName;
    if(text) day.text = text;
    if(!anySchool){ delete day.periods; }
    out.days[k] = day;
  }
  return out;
}

// 「行事予定を読み込む」ボタン: 行事予定アプリのフォルダ(このアプリと同じ並びの ../school-events/)の本体
// 「行事予定_YYYY年度.js」を <script src> で読む(フォルダを選ばなくてよい。共通ルール「データファイルの置き方」)。
// この時間割と同じ年度のファイルがあればそれを、なければ来年度・今年度・前年度の順で読めたものを読む。
// 読めないとき(置き場所が違う・古い .json のまま など)は、今までどおりファイルを選んでもらう。
// 行事予定のファイルは読むだけで、書き換えない。
const EVENTS_BASE = '../school-events/';
ACTIONS.importEvents = async ()=>{
  const fy = state.meta.fiscalYear;
  let name = CONFIG.eventsAppName+'_'+fy+'年度.js';
  let obj = await loadDataScript(EVENTS_BASE+name);
  if(!obj){ const r = await loadLatestByScript(CONFIG.eventsAppName, EVENTS_BASE); if(r){ obj = r.obj; name = r.name; } }
  if(obj){ importEventsObj(obj, name); return; }
  alert('行事予定アプリのフォルダから「'+CONFIG.eventsAppName+'_'+fy+'年度.js」を読めませんでした。\n'
    + '(行事予定アプリが、このアプリのフォルダと同じ並びに「school-events」のフォルダ名で置かれていないようです)\n\n'
    + '次の画面で、行事予定アプリのデータファイル(.js または以前の .json)を選んでください。');
  ACTIONS.pickEventsFile();
};
// 「ファイルを選んで読み込む」ボタン: 置き場所が違うときなどに、行事予定のデータファイルを選んでもらう
ACTIONS.pickEventsFile = ()=> pickFileText(importEventsText, '.js,.json');
function importEventsText(text, name){
  let obj;
  try{ obj = parseDataText(text); }
  catch(e){ alert('読み込めませんでした。\n'+e.message+'\n\n行事予定アプリのデータファイル(.js または以前の .json)を選んでください。'); return; }
  importEventsObj(obj, name);
}
function importEventsObj(obj, name){
  {   // (以前はファイルを選ぶ画面の中で動かしていたので、1段深い)
    let conv;
    try{ conv = convertEventsFile(obj, name, state.meta.grades.map(g=>g.grade)); }
    catch(e){ alert('読み込めませんでした。\n'+e.message+'\n\n行事予定アプリのデータファイルか確かめてください。'); return; }
    const msgs = [];
    if(conv.fiscalYear !== state.meta.fiscalYear) msgs.push('・行事予定は '+conv.fiscalYear+'年度、この時間割は '+state.meta.fiscalYear+'年度です。');
    const diff = state.meta.grades.filter(g=>conv.classCounts[g.grade]!=null && conv.classCounts[g.grade]!==g.classes);
    if(diff.length) msgs.push('・学級の数が違います(行事予定の実績タブの設定: '+diff.map(g=>g.grade+'年 '+conv.classCounts[g.grade]+'学級').join('、')+')。週の時間割はこちらの設定の学級で作ります。');
    if(msgs.length && !confirm('次の点を確かめてください。\n\n'+msgs.join('\n')+'\n\nこのまま読み込みますか？')) return;
    if(state.events && !confirm('前に読み込んだ行事予定(「'+state.events.fileName+'」)を、「'+name+'」の内容に置き換えます。よろしいですか？\n(行事予定のファイルは書き換えません)')) return;
    state.events = conv;
    // 週の時間割の表示を、読み込んだ年度の中に入れる
    if(!view.week || view.week < mondayOf(fiscalStart(conv.fiscalYear)) || view.week > fiscalEnd(conv.fiscalYear)){ view.week = defaultWeek(); savePref(); }
    markDirty(); renderAll();
    setStatus('行事予定を読み込みました(「'+name+'」)', 'saved');
  }
}
