'use strict';
// 「時数」タブ: 学級ごと・教科ごとの授業時数の実績と予測を数え、年間の必要時数と比べる。
//
// - 数え方: 年度の週を1つずつ「週時間割」(buildWeek)で組み立て、学級の時間割のマスを数える。
//   週ごとの変更(state.changes)も入る。行事予定の①〜⑥が空欄の日は授業なし(週の時間割と同じ)。
// - 実績 = 基準日より前の日の分、予定 = 基準日から年度末までの分、予測 = 実績 + 予定。
// - 技術と家庭は、必要時数では「技術家庭」にまとめて比べる(CONFIG.requiredSubjectOf)。1コマに2教科(技家)のときは半分ずつ数える。
// - 必要時数は、行事予定のファイルにあればその値、無ければ標準時数(CONFIG.defaultRequiredHours)。
// - 「●」(教科が決まっていない授業)と「行」(行事)は、教科とは別に数える。
// - 合計は、行事予定アプリの「必要時数との比較」の合計と同じ決まり(2026-12-15。yearAdjust):
//   教科 + 教科が決まっていない授業 + 授業枠以外の時数 − 教科授業内に実施する行事。「行事」は入れない。

// 教科名を必要時数の教科名に読み替え、重み付きで返す [[教科, 重み]]
function requiredParts(sub){
  if(sub==='総/学') return [[requiredNameOf('総合'), 0.5], [requiredNameOf('特別活動'), 0.5]];
  return [[requiredNameOf(sub), 1]];
}
// この時間割の教科名 → 必要時数の教科名(行事予定アプリの教科の一覧の名前)。
// 教科が変わっても(学習指導要領の改訂で教科が分かれる・増える・名前が変わるなど)、プログラムを直さずに合うように、次の順で探す:
//   1. 同じ名前 2. CONFIG.requiredSubjectOf(技術・家庭 → 技術家庭) 3. 行事予定の教科の「短い書き方」(aliases)に、名前か短い名前がある
//   4. 名前を含む教科(「技術」→「技術家庭」)。見つからなければそのまま返す(時数では「その他」に入る)
let requiredNameMemo = { key:null, map:new Map() };
function requiredNameOf(sub){
  const list = requiredSubjectList();
  const memoKey = list.join('|')+'#'+state.subjects.map(x=>x.name+':'+x.short).join('|');
  if(requiredNameMemo.key!==memoKey) requiredNameMemo = { key:memoKey, map:new Map() };
  if(requiredNameMemo.map.has(sub)) return requiredNameMemo.map.get(sub);
  let hit = '';
  if(list.includes(sub)) hit = sub;
  if(!hit && CONFIG.requiredSubjectOf[sub] && list.includes(CONFIG.requiredSubjectOf[sub])) hit = CONFIG.requiredSubjectOf[sub];
  if(!hit){
    const own = state.subjects.find(x=>x.name===sub);
    const words = [sub, own && own.short].filter(Boolean).map(w=>String(w).normalize('NFKC').trim());
    const evSubs = (state.events && Array.isArray(state.events.subjects)) ? state.events.subjects : [];
    const e = evSubs.find(x=>(x.aliases||[]).some(a=>words.includes(a)) || (x.short && words.includes(x.short)));
    if(e) hit = e.name;
  }
  if(!hit && sub.length>=2){ const c = list.filter(n=>n.includes(sub)); if(c.length===1) hit = c[0]; }
  requiredNameMemo.map.set(sub, hit || sub);
  return hit || sub;
}
// 教科の食い違いのお知らせ(時数の画面に出す)。
//   ・この時間割の教科のうち、必要時数のどの教科にも当たらないもの(「その他」に数える)
//   ・行事予定の教科(区分「教科」)のうち、この時間割のどの教科も当たらないもの(新しくできた教科など)
function subjectMismatchNotes(){
  const list = requiredSubjectList(), out = [];
  const used = new Set(), mapped = new Set();
  state.subjects.forEach(s=>{ const r = requiredNameOf(s.name); if(list.includes(r)) mapped.add(r); else used.add(s.name); });
  ['総合','特別活動','道徳'].forEach(n=>{ const r = requiredNameOf(n); if(list.includes(r)) mapped.add(r); });
  if(used.size) out.push('時間割の教科「'+[...used].join('」「')+'」は、行事予定の教科の一覧にないので、時数では「その他」に数えています。行事予定アプリの教科の名前か短い書き方に合わせると、その教科として数えます。');
  const evSubs = (state.events && Array.isArray(state.events.subjects)) ? state.events.subjects : [];
  const missing = evSubs.filter(x=>x.kind==='教科' && !mapped.has(x.name)).map(x=>x.name);
  if(missing.length) out.push('行事予定の教科「'+missing.join('」「')+'」に当たる教科が、この時間割の「設定」の教科にありません。授業があるときは、「設定」で同じ名前の教科を足してください。');
  return out;
}
function requiredHoursOf(grade){
  const ev = state.events && state.events.requiredHours && state.events.requiredHours[grade];
  const def = CONFIG.defaultRequiredHours[grade] || {};   // 行事予定のファイルに必要時数がないときの値
  const out = {};
  requiredSubjectList().forEach(s=>{ out[s] = ev && typeof ev[s]==='number' ? ev[s] : (def[s] || 0); });
  return out;
}

// 日付のない時数(行事予定アプリで学年ごとに手で入れたもの)。日付がないので実績・予定には分けられず、予測(1年分)にだけ入れる。
// 行事予定アプリの extraHoursByKind・outsideEventHours と、比較の表の決まりに合わせてある(あちらを変えたら、ここも直すこと)。
//   inSubject: 道徳・総合・特別活動など(区分「その他」の教科)の分。その教科の時数に足す { 総合:4 }
//   rows: 教科の行に入れられない分。合計にだけ足す(引く) [{ label, n, tip }]
function yearAdjust(grade){
  const ev = state.events || {}, inSubject = {}, other = {}, tips = {};
  (ev.extraHours||[]).forEach(e=>{
    const n = e.hours[grade]; if(!n) return;
    const box = isHomeroomSubject(e.kind) && requiredSubjectList().includes(e.kind) ? inSubject : other;
    box[e.kind] = (box[e.kind]||0) + n;
    (tips[e.kind] = tips[e.kind] || []).push((e.note || '備考なし')+' '+fmtHours(n));
  });
  const rows = Object.keys(other).map(k=>({ label:'授業枠以外の時数('+k+')', n:other[k], tip:tips[k].join('\n') }));
  const inc = (ev.inClassEvents||[]).filter(e=>e.hours[grade]);
  if(inc.length) rows.push({ label:'教科授業内に実施する行事', n:-inc.reduce((a,e)=>a+e.hours[grade], 0), tip:inc.map(e=>(e.label || '名前なし')+' '+fmtHours(e.hours[grade])).join('\n') });
  return { inSubject, rows, tips };
}
// 学級の、1年分の予測(実績 + 予定 + 授業枠以外の時数)。b は tallyHours の byClass の1つ
function forecastOf(b, grade, sub){ return (b.actual[sub]||0) + (b.plan[sub]||0) + (yearAdjust(grade).inSubject[sub]||0); }

// 年度全体を数える。until より前の日を実績、それ以降を予定とする。
// 戻り値 { byClass: { [classId]: { actual:{教科:時数}, plan:{…}, detail:{actual:{教科:時数}, plan:{…}} } }, warnDays, blankDays }
//   actual / plan のキーは必要時数の12教科と、'その他'・'未定'(●)・'行事'(行)。detail は技術・家庭を分けたまま数えたもの(表のマスの説明に使う)
function tallyHours(until){
  const fy = state.events.fiscalYear, start = fiscalStart(fy), end = fiscalEnd(fy);
  const byClass = {};
  buildTimetable().classes.forEach(c=>{ byClass[c.id] = { actual:{}, plan:{}, detail:{ actual:{}, plan:{} } }; });
  const add = (o, k, n)=>{ o[k] = (o[k]||0) + n; };
  const warnDays = new Set(), blankDays = new Set();
  for(let mon = mondayOf(start); mon <= end; mon = addDays(mon, 7)){
    const w = buildWeek(mon);
    w.dates.forEach(d=>{
      if(d.key < start || d.key > end) return;
      w.classes.forEach(c=>{
        const bc = byClass[c.id]; if(!bc) return;
        const which = d.key < until ? 'actual' : 'plan';
        const codes = d.ev && d.ev.school && d.ev.school[c.grade] && d.ev.periods && d.ev.periods[c.grade];
        if(codes && codes.every(x=>!x) && !(state.changes[d.key] && state.changes[d.key][c.id])) blankDays.add(d.key);
        w.byClass[c.id][d.key].forEach(cell=>{
          if(/g-warn/.test(cell.cls)) warnDays.add(d.key);
          if(cell.kind==='tbd'){ add(bc[which], '未定', 1); return; }
          if(cell.kind==='event'){ add(bc[which], '行事', 1); return; }
          if(cell.kind==='flexEmpty'){ add(bc[which], '変動(未定)', 1); return; }
          if(cell.kind!=='lesson' || !cell.subs.length) return;
          const share = 1 / cell.subs.length;
          cell.subs.forEach(sub=>{
            add(bc.detail[which], sub, share);
            requiredParts(sub).forEach(([rs, wgt])=> add(bc[which], requiredSubjectList().includes(rs) ? rs : 'その他', share*wgt));
          });
        });
      });
    });
  }
  return { byClass, warnDays:[...warnDays].sort(), blankDays:[...blankDays].sort() };
}

// 基準日の初期値(今日。年度の外なら年度のはじめ/終わり)
function defaultHoursDate(){
  const fy = state.events.fiscalYear, t = todayYmd();
  if(t < fiscalStart(fy)) return fiscalStart(fy);
  if(t > fiscalEnd(fy)) return addDays(fiscalEnd(fy), 1);
  return t;
}

//////////////////////// 画面 ////////////////////////
TABS.hours = {
  render(){
    const el = $('tab-hours');
    const head = '<div class="toolbar"><h2>時数(実績と予測)</h2><span class="hint">週時間割から、学級ごと・教科ごとの授業時数を数えて、年間の必要時数と比べます。</span></div>';
    if(!state.events){
      el.innerHTML = head + '<div class="banner"><p><b>行事予定がまだ読み込まれていません。</b></p><p class="hint">時数は、行事予定の①〜⑥と時間割から数えます。「週時間割」の画面で、「📥 行事予定を読み込む」を押してください。</p></div>';
      return;
    }
    const fy = state.events.fiscalYear;
    if(!view.hoursDate || view.hoursDate < fiscalStart(fy) || view.hoursDate > addDays(fiscalEnd(fy),1)) view.hoursDate = defaultHoursDate();
    const mode = ['forecast','actual','plan'].includes(view.hoursMode) ? view.hoursMode : 'forecast';
    const grades = state.meta.grades.map(g=>g.grade);
    if(view.classGrade && !grades.includes(view.classGrade)) view.classGrade = 0;
    const t = tallyHours(view.hoursDate);
    const untilLabel = mdLabel(addDays(view.hoursDate, -1));
    el.innerHTML = head
      + '<div class="toolbar">'
      + '<label>基準日 <input type="date" id="hDate" min="'+fiscalStart(fy)+'" max="'+addDays(fiscalEnd(fy),1)+'" value="'+view.hoursDate+'"></label>'
      + '<button data-act="hoursToday">今日</button>'
      + '<span class="hint">'+(view.hoursDate > fiscalStart(fy) ? untilLabel+'までを「実績」、それより後を「予定」として数えます。' : 'まだ実績はありません(すべて「予定」)。')+'</span>'
      + '</div>'
      + '<div class="toolbar"><span class="seg" id="hModeSeg">'
      + [['forecast','予測(実績＋予定)と必要時数'],['actual','実績'],['plan','これからの予定']].map(([k,l])=>'<button data-m="'+k+'"'+(mode===k?' class="active"':'')+'>'+l+'</button>').join('')
      + '</span><span class="seg" id="hGradeSeg"><button data-g="0"'+(view.classGrade===0?' class="active"':'')+'>全学年</button>'
      + grades.map(g=>'<button data-g="'+g+'"'+(view.classGrade===g?' class="active"':'')+'>'+g+'年</button>').join('')+'</span>'
      + (mode==='forecast' ? '<span class="legend"><span class="lg h-short">足りない</span><span class="lg h-over">必要より多い</span></span>' : '')
      + '<button data-act="openTablesXlsx" title="時数の表・1週間のコマ数・先生ごとの授業数から選んで、A4 たての1枚のシートに並べて書き出します">📤 表を選んで Excel に書き出す</button>'
      + '</div>'
      + hoursNotesHtml(t)
      + '<div id="hTable" class="h-tables">'+grades.filter(g=>!view.classGrade || g===view.classGrade).map(g=>'<div><h3>'+g+'年</h3><div class="scroll-x">'+hoursTableHtml(t, mode, g)+'</div></div>').join('')+'</div>'
      + '<p class="hint">「過不足」は、予測から必要時数を引いた数です(−は足りない、＋は多い)。「合計」は、行事予定アプリの「必要時数との比較」の合計と同じ決まりで数えます(教科の決まっていない「未定」なども入り、「行事」は入りません)。行事予定アプリの「授業枠以外の時数」(夏休みの活動など)は足し、「教科授業内に実施する行事」は引きます。この2つは日付がないので、「予測」にだけ入ります。必要時数は'+(state.events.requiredHours ? '、行事予定アプリの設定の値です(直すときは行事予定アプリで直し、読み込み直してください)。' : '、学習指導要領の標準時数です(行事予定のファイルに必要時数がなかったため)。')
      + '教科は、行事予定アプリの設定タブ「教科と標準時数」の教科の一覧で比べます(教科が増えたり分かれたりしたら、行事予定アプリで直して読み込み直してください)。'
      + (requiredNameOf('技術')!=='技術' && requiredNameOf('技術')===requiredNameOf('家庭') ? '技術と家庭は「'+requiredShortOf(requiredNameOf('技術'))+'」にまとめて比べます(マスにマウスを乗せると、別々の時数が出ます)。' : '')
      + '1コマに2つの教科(技術と家庭など)が入っているときは、それぞれ 0.5 と数えます。'
      + '「未定」は行事予定の①〜⑥の「●」「○」など(教科が決まっていない授業)、「行事」は「行」のコマの数です(記号の数え方は、行事予定アプリの設定タブ「授業の記号」に合わせます)。「変動(未定)」は、中身をまだ決めていない変動枠のコマの数です(週時間割の「変動枠の案を作る」で決まります)。</p>';
    el.querySelectorAll('#hModeSeg button').forEach(b=>b.addEventListener('click', ()=>{ view.hoursMode = b.dataset.m; savePref(); renderAll(); }));
    el.querySelectorAll('#hGradeSeg button').forEach(b=>b.addEventListener('click', ()=>{ view.classGrade = Number(b.dataset.g); savePref(); renderAll(); }));
    $('hDate').addEventListener('change', e=>{ if(e.target.value){ view.hoursDate = e.target.value; savePref(); renderAll(); } });
  }
};
ACTIONS.hoursToday = ()=>{ view.hoursDate = defaultHoursDate(); savePref(); renderAll(); };

function fmtHours(n){ if(!n) return '0'; return Number.isInteger(n) ? String(n) : n.toFixed(1); }
function hoursNotesHtml(t){
  const items = subjectMismatchNotes();
  // 前の版で読み込んだ行事予定には、日付のない時数が写っていない
  if(!state.events.extraHours) items.push('今の行事予定は、前の版で読み込んだものなので、「授業枠以外の時数」と「教科授業内に実施する行事」が入っていません。「編集する」を押し、「週時間割」の画面の「行事予定を読み込む」で読み込み直すと、行事予定アプリと同じように数えます。');
  const offDays = state.events.offPeriodDays || [];
  if(offDays.length) items.push('行事予定で、登校日でない学年の①〜⑥に授業が入ったままの日が '+offDays.length+'日あります。行事予定アプリでは時数に数えますが、ここでは数えないので、合計が合わなくなります。行事予定アプリで、その日の①〜⑥を空にするか、登校日にして、読み込み直してください: '+offDays.slice(0,10).map(mdLabel).join('、')+(offDays.length>10?' …ほか':''));
  if(t.blankDays.length) items.push('行事予定の①〜⑥が入っていない登校日が '+t.blankDays.length+'日あります(授業なしとして数えています): '+t.blankDays.slice(0,10).map(mdLabel).join('、')+(t.blankDays.length>10?' …ほか':''));
  if(t.warnDays.length) items.push('行事予定の①〜⑥に、基本の時間割にない時間の番号(土曜授業など)が入っている日が '+t.warnDays.length+'日あります(その時間は数えていません): '+t.warnDays.slice(0,10).map(mdLabel).join('、')+(t.warnDays.length>10?' …ほか':''));
  return items.length ? '<div class="info-box"><ul>'+items.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>' : '';
}
// 過不足の書き方(共通ルール): −12 / ＋5 / ±0。0.5 コマがあるので、先に端数をそろえてから比べる
function roundHours(n){ return Math.round(n*100)/100; }
function overShortText(d){ d = roundHours(d); return d<0 ? '−'+fmtHours(-d) : d>0 ? '＋'+fmtHours(d) : '±0'; }
function overShortTd(d, tip){ d = roundHours(d); return '<td class="c h-diff'+(d<0 ? ' h-short' : d>0 ? ' h-over' : '')+'"'+(tip ? ' title="'+esc(tip)+'"' : '')+'>'+overShortText(d)+'</td>'; }
// 学年1つ分の表。縦が教科、横が学級(予測のときは、学級ごとに「時数」と「過不足」の2列)。下に合計(と、合計に入るほかの行)と、足りない教科の数。
// Excel への書き出し(js/tables.js)も、この表をそのまま読む
function hoursTableHtml(t, mode, grade){
  const subs = requiredSubjectList(), fc = mode==='forecast';
  const classes = buildTimetable().classes.filter(c=>c.grade===grade);
  const req = requiredHoursOf(grade), span = fc ? 2 : 1;
  const adj = fc ? yearAdjust(grade) : { inSubject:{}, rows:[], tips:{} };
  const used = ks => ks.filter(k=>Object.values(t.byClass).some(b=>b.actual[k] || b.plan[k]));
  const extra = used(['その他', '未定', '変動(未定)']), outside = used(['行事']);   // extra は合計に入れる。行事は入れない
  const pick = (o, k)=> mode==='actual' ? (o.actual[k]||0) : mode==='plan' ? (o.plan[k]||0) : (o.actual[k]||0) + (o.plan[k]||0);
  const val = (c, k)=> pick(t.byClass[c.id], k) + (adj.inSubject[k]||0);
  const total = c => subs.concat(extra).reduce((a,s)=>a+val(c,s), 0) + adj.rows.reduce((a,x)=>a+x.n, 0), reqTotal = subs.reduce((a,s)=>a+req[s], 0);
  // マウスを乗せたときの説明: 実績・予定の内訳と、まとめて数えた教科(技術と家庭)の別々の時数
  const tipOf = (c, s)=>{
    const b = t.byClass[c.id];
    const parts = [...new Set(Object.keys(b.detail.actual).concat(Object.keys(b.detail.plan)))].filter(x=>requiredParts(x).some(([rs])=>rs===s));
    const tip = parts.length > 1 || (parts[0] && parts[0]!==s) ? parts.map(x=>x+' '+fmtHours(pick(b.detail, x))).join(' / ')+'\n' : '';
    return c.label+' '+s+'\n'+tip+'実績 '+fmtHours(b.actual[s]||0)+'・予定 '+fmtHours(b.plan[s]||0)+(adj.inSubject[s] ? '・授業枠以外 '+fmtHours(adj.inSubject[s])+'('+adj.tips[s].join('、')+')' : '')+(fc ? '・必要 '+fmtHours(req[s]) : '');
  };
  const extraRows = ks => ks.map(k=>'<tr class="h-extra"><th class="l">'+esc(k)+'</th>'+(fc ? '<td></td>' : '')+classes.map(c=>'<td class="c h-first" colspan="'+span+'">'+fmtHours(val(c,k))+'</td>').join('')+'</tr>').join('');
  return '<table class="grid counts hours"><thead><tr><th'+(fc ? ' rowspan="2"' : '')+'>教科</th>'
    + (fc ? '<th rowspan="2">必要</th>' : '')
    + classes.map(c=>'<th class="h-first"'+(fc ? ' colspan="2"' : '')+'>'+esc(c.label)+'</th>').join('') + '</tr>'
    + (fc ? '<tr>'+classes.map(()=>'<th class="h-first">予測</th><th>過不足</th>').join('')+'</tr>' : '')
    + '</thead><tbody>'
    + subs.map(s=>'<tr><th class="l">'+esc(s)+(adj.inSubject[s] ? '<small class="h-in">(授業枠以外 ＋'+fmtHours(adj.inSubject[s])+')</small>' : '')+'</th>'+(fc ? '<td class="c h-req">'+fmtHours(req[s])+'</td>' : '')
      + classes.map(c=>'<td class="c h-first" title="'+esc(tipOf(c,s))+'">'+fmtHours(val(c,s))+'</td>'+(fc ? overShortTd(val(c,s)-req[s], tipOf(c,s)) : '')).join('')+'</tr>').join('')
    + extraRows(extra)
    + adj.rows.map(x=>'<tr class="h-extra" title="'+esc(x.tip)+'"><th class="l">'+esc(x.label)+'</th><td></td>'+classes.map(()=>'<td class="c h-first h-diff" colspan="2">'+overShortText(x.n)+'</td>').join('')+'</tr>').join('')
    + '<tr class="h-total"><th class="l">合計</th>'+(fc ? '<td class="c h-req">'+fmtHours(reqTotal)+'</td>' : '')
    + classes.map(c=>'<td class="c h-first">'+fmtHours(total(c))+'</td>'+(fc ? overShortTd(total(c)-reqTotal) : '')).join('')+'</tr>'
    + (fc ? '<tr><th class="l">足りない教科の数</th><td></td>'+classes.map(c=>'<td class="c h-first" colspan="2">'+subs.filter(s=>roundHours(val(c,s)-req[s])<0).length+'</td>').join('')+'</tr>' : '')
    + extraRows(outside)
    + '</tbody></table>';
}
